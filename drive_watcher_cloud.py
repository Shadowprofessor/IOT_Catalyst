import os
import io
import time
import requests
import json
import K1
from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload

from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# ================= CONFIGURATION =================
SERVICE_ACCOUNT_FILE = os.getenv('GOOGLE_SERVICE_ACCOUNT_FILE', 'service_account.json')
FOLDER_ID = os.getenv('GOOGLE_DRIVE_FOLDER_ID', '19ZkAN1ytFzQjXRf9lWiGpL9xnRSnTPjL')
SERVER_URL = os.getenv('SERVER_URL', "http://127.0.0.1:5000/api/upload-reading")
DEVICE_ID = os.getenv('DEVICE_ID', "ph-meter-01")
TEMP_DIR = "temp_processing"
# =================================================

os.makedirs(TEMP_DIR, exist_ok=True)

def get_drive_service():
    if not os.path.exists(SERVICE_ACCOUNT_FILE):
        print(f"❌ Error: {SERVICE_ACCOUNT_FILE} not found!")
        print("Please create a Service Account in Google Cloud Console, download the JSON key, and rename it to 'service_account.json' in this folder.")
        return None
    
    scopes = ['https://www.googleapis.com/auth/drive']
    creds = service_account.Credentials.from_service_account_file(SERVICE_ACCOUNT_FILE, scopes=scopes)
    return build('drive', 'v3', credentials=creds)

def download_file(service, file_id, file_name):
    request = service.files().get_media(fileId=file_id)
    file_path = os.path.join(TEMP_DIR, file_name)
    
    fh = io.FileIO(file_path, 'wb')
    downloader = MediaIoBaseDownload(fh, request)
    done = False
    while done is False:
        status, done = downloader.next_chunk()
    return file_path

def process_images():
    service = get_drive_service()
    if not service: return

    print(f"🔍 Checking Google Drive folder {FOLDER_ID} for new images...")
    
    # Store processed file IDs to avoid duplicates
    processed_ids = set()

    while True:
        try:
            # Query files in the specific folder
            query = f"'{FOLDER_ID}' in parents and (mimeType = 'image/jpeg' or mimeType = 'image/png') and trashed = false"
            results = service.files().list(q=query, fields="files(id, name, createdTime)").execute()
            items = results.get('files', [])

            if not items:
                time.sleep(10)
                continue

            for item in items:
                file_id = item['id']
                file_name = item['name']

                if file_id not in processed_ids:
                    print(f"\n📸 New Cloud Image: {file_name}")
                    
                    # 1. Download
                    local_path = download_file(service, file_id, file_name)
                    
                    # 2. AI Analysis (K1.py)
                    print("🧠 Running AI detection...")
                    result = K1.process_image_file(local_path)
                    
                    # 3. Push to Web Dashboard (ALWAYS do this so website updates)
                    print(f"🚀 Pushing to Dashboard: {SERVER_URL}...")
                    try:
                        with open(local_path, 'rb') as f:
                            files = {'image': (file_name, f, 'image/jpeg')}
                            
                            if result.get("success"):
                                # Route to correct dashboard based on AI detected type
                                target_id = "ph-meter-01" if result.get("type") == "pH" else "multi-meter-01"
                                
                                print(f"✅ AI Result: {result['value']} ({result['type']}) → {result['status']}")
                                payload = {
                                    'deviceId': target_id,
                                    'value': result['value'],
                                    'status': result['status']
                                }
                            else:
                                print(f"⚠️ AI detected no value. Pushing to ph-meter (default).")
                                payload = {
                                    'deviceId': "ph-meter-01",
                                    'value': 0,
                                    'status': 'No Value Detected'
                                }
                            
                            # Using a 15s timeout to prevent hanging
                            response = requests.post(SERVER_URL, files=files, data=payload, timeout=15)
                            
                        if response.status_code == 200:
                            print(f"✨ Dashboard updated successfully for {file_name}")
                        else:
                            print(f"⚠️ Dashboard responded with code {response.status_code}")
                    except Exception as e:
                        print(f"⚠️ Dashboard update failed: {e}")
                    
                    processed_ids.add(file_id)
                    # Cleanup local temp file
                    try: os.remove(local_path) 
                    except: pass

            time.sleep(10) # Check every 10 seconds

        except Exception as e:
            print(f"❌ Error in loop: {e}")
            time.sleep(30)

if __name__ == "__main__":
    print("\n" + "="*50)
    print("🚀 GOOGLE DRIVE CLOUD WATCHER ACTIVE")
    print("="*50)
    process_images()
