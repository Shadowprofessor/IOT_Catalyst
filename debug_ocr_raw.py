import cv2
import pytesseract
import os
import re

pytesseract.pytesseract.tesseract_cmd = r'C:\Users\Dell\AppData\Local\Programs\Tesseract-OCR\tesseract.exe'

def debug_image(path):
    print(f"--- Debugging {path} ---")
    img = cv2.imread(path)
    if img is None:
        print("Failed to load")
        return
    
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    for scale in [2, 3]:
        work = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        _, t_inv = cv2.threshold(work, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        
        for psm in [6, 7, 11]:
            text = pytesseract.image_to_string(t_inv, config=f"--psm {psm}").strip()
            print(f"Scale {scale}, PSM {psm}: [{text}]")

debug_image('testk8.jpg')
debug_image('testk6.jpg')
