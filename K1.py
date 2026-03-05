import cv2
import numpy as np
import pytesseract
import re
import pandas as pd
from datetime import datetime
from pushbullet import Pushbullet
import sys
import json
import os
from dotenv import load_dotenv

try:
    from ultralytics import YOLO
except:
    YOLO = None

# Load environment variables
load_dotenv()
env_server = os.path.join(os.path.dirname(__file__), 'smart-meter-web', 'server', '.env')
if os.path.exists(env_server): load_dotenv(env_server)

# Configure Tesseract
TESSERACT_PATH = r'C:\Program Files\Tesseract-OCR\tesseract.exe'
if not os.path.exists(TESSERACT_PATH):
    TESSERACT_PATH = r'C:\Users\Dell\AppData\Local\Programs\Tesseract-OCR\tesseract.exe'
pytesseract.pytesseract.tesseract_cmd = TESSERACT_PATH

model = None
if YOLO:
    try:
        model_path = os.path.join(os.path.dirname(__file__), 'yolov8n.pt')
        if os.path.exists(model_path): model = YOLO(model_path)
    except: pass

def get_pb_token():
    return os.getenv("PB_TOKEN") or "o.Fp8LkEdf3xicS9M02Ss2qFCy5jigjs6A"

def get_status(value, dtype):
    if dtype == 'pH':
        if value <= 6.5: return "Acidic"
        if 6.5 < value <= 7.5: return "Neutral"
        if 7.5 < value <= 9: return "Basic"
        return "Out of Range"
    if dtype == 'Multimeter':
        if value > 240: return "High Voltage"
        if value < 200: return "Low Voltage"
        return "Normal"
    return "Detected"

def deskew(img):
    """Corrects tilt for better character alignment"""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    gray = cv2.bitwise_not(gray)
    thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)[1]
    coords = np.column_stack(np.where(thresh > 0))
    angle = cv2.minAreaRect(coords)[-1]
    if angle < -45: angle = -(90 + angle)
    else: angle = -angle
    (h, w) = img.shape[:2]
    center = (w // 2, h // 2)
    M = cv2.getRotationMatrix2D(center, angle, 1.0)
    return cv2.warpAffine(img, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

def segment_reassembly(gray):
    """Specific for 7-segment displays to connect broken digit lines"""
    # X-Ray Contrast
    clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8,8))
    gray = clahe.apply(gray)
    
    # Gaussian + Bilateral Stack
    gray = cv2.GaussianBlur(gray, (3,3), 0)
    gray = cv2.bilateralFilter(gray, 7, 50, 50)
    
    results = []
    # 1. Standard Global Threshold
    _, r1 = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    results.append(r1)
    
    # 2. Adaptive for glares
    r2 = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 21, 5)
    results.append(r2)
    
    # 3. Morphological Sweep (Closing segments)
    kernel_v = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 3))
    kernel_h = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 1))
    
    m1 = cv2.morphologyEx(r2, cv2.MORPH_CLOSE, kernel_v)
    m1 = cv2.morphologyEx(m1, cv2.MORPH_CLOSE, kernel_h)
    results.append(m1)
    
    # 4. Inversions
    results.extend([cv2.bitwise_not(r) for r in results])
    
    return results

def clean_ocr_text(text, is_ph):
    """Industrial cleanup and heuristic extraction"""
    # Fix common 7-segment OCR misreads
    text = text.replace('I', '1').replace('l', '1').replace('O', '0').replace('S', '5').replace('B', '8').replace('G', '6')
    digits = re.findall(r'(\d+\.\d+|\d+)', text)
    candidates = []
    
    # Calibration Knowledge (Standard pH Buffers)
    buffers = [4.01, 6.86, 7.00, 9.18, 10.01]
    
    for m in digits:
        try:
            val = float(m)
            if is_ph:
                # 1. Check for exact matches first
                score = 100 if '.' in m else 30
                
                # 2. Dot missing recovery
                if len(m) == 2 and '.' not in m: # "70" -> 7.0
                    val = val/10.0
                    score = 85
                elif len(m) == 3 and '.' not in m: # "686" -> 6.86
                    val = val/100.0
                    score = 95
                
                # 3. Calibration Boost (Bone Knowledge)
                # If the value is within 0.05 of a known buffer, it's highly likely correct
                for b in buffers:
                    if abs(val - b) < 0.05:
                        val = b # Snap to exact buffer value
                        score += 50
                
                if 0 <= val <= 14.5:
                    candidates.append({"val": val, "score": min(score, 180)})
            else:
                if 0 <= val <= 3000:
                    candidates.append({"val": val, "score": 100 if '.' in m else 40})
        except: pass
    return candidates

def extract_meter_data(img_path):
    img = cv2.imread(img_path)
    if img is None: return None, None, "", "Error"
    
    # Perspective & Tilt Correction
    img = deskew(img)
    
    # Knowledge Scan
    full_text = pytesseract.image_to_string(img).lower()
    clues = {
        'pH': len(re.findall(r'(ph|temp|c|acid|alk)', full_text)),
        'Multi': len(re.findall(r'(v|volt|multimeter|ac|dc)', full_text))
    }
    
    # YOLO ROI
    crop = img
    if model:
        res = model(img, verbose=False)
        if len(res[0].boxes) > 0:
            box = res[0].boxes[0]
            x1, y1, x2, y2 = box.xyxy[0].tolist()
            h_o, w_o = img.shape[:2]
            # Generous margin for "DONT ZOOM" context
            y1, y2 = max(0, y1-25), min(h_o, y2+25)
            x1, x2 = max(0, x1-25), min(w_o, x2+25)
            crop = img[int(y1):int(y2), int(x1):int(x2)]

    # Multi-Threshold Sweep
    h, w = crop.shape[:2]
    crop = cv2.resize(crop, (1200, int(h * (1200/w))), interpolation=cv2.INTER_LANCZOS4)
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    
    forms = segment_reassembly(gray)
    all_candidates = []
    
    for f_img in forms:
        # High-contrast background (Ensure Black on White)
        if np.mean(f_img) < 127: f_img = cv2.bitwise_not(f_img)
        
        for psm in [6, 7, 3]:
            config = f"--psm {psm} -c tessedit_char_whitelist=0123456789.VvPHph"
            text = pytesseract.image_to_string(f_img, config=config)
            
            # Context refinement
            if 'v' in text.lower(): clues['Multi'] += 1
            if 'ph' in text.lower(): clues['pH'] += 1
            
            is_ph = clues['pH'] >= clues['Multi']
            all_candidates.extend(clean_ocr_text(text, is_ph))

    if not all_candidates:
        return None, None, full_text.strip(), "Unknown"

    votes = {}
    for c in all_candidates:
        key = round(c['val'], 2)
        votes[key] = votes.get(key, 0) + c['score']
    
    best_val = sorted(votes.items(), key=lambda x: x[1], reverse=True)[0][0]
    
    # Logic Correction
    dtype = 'pH' if (clues['pH'] >= clues['Multi'] and best_val <= 14.5) else 'Multimeter'
    if dtype == 'pH' and best_val > 14.5:
        if best_val < 145: best_val /= 10.0
        elif best_val < 1450: best_val /= 100.0
        else: dtype = 'Multimeter'

    return best_val, dtype, full_text.strip(), get_status(best_val, dtype)

def save_log(val, dtype):
    file = "ph_log.xlsx"
    df = pd.DataFrame([{"Timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "pH Value": val, "Type": dtype, "Status": get_status(val, dtype)}])
    try:
        if not os.path.exists(file): df.to_excel(file, index=False)
        else:
            with pd.ExcelWriter(file, engine='openpyxl', mode='a', if_sheet_exists='overlay') as w:
                try:
                    old = pd.read_excel(file)
                    pd.concat([old, df], ignore_index=True).to_excel(w, index=False)
                except: df.to_excel(w, index=False)
    except: df.to_csv("ph_readings_backup.csv", mode='a', index=False)

def process_image_file(path):
    v, t, r, s = extract_meter_data(path)
    if v is not None:
        save_log(v, t)
        tk = get_pb_token()
        if tk:
            try: Pushbullet(tk).push_note("Smart Meter Alert", f"{t}: {v:.2f}\nStatus: {s}")
            except: pass
        return {"success": True, "value": v, "type": t, "status": s, "raw_text": r}
    return {"success": False, "error": "Detection Failed"}

if __name__ == "__main__":
    if len(sys.argv) >= 2:
        res = process_image_file(sys.argv[1])
        print(json.dumps(res))


