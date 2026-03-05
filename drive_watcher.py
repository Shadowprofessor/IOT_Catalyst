import os
import time
import requests
from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler
import K1
import json

# CONFIGURATION
# Update this path to your actual Google Drive sync folder
MONITOR_DIR = r"C:\Users\Dell\Google Drive\My Drive\ESP32CAM"
SERVER_URL = "http://localhost:5000/api/upload-reading"
DEVICE_ID = "ph-meter-01"

class DriveHandler(FileSystemEventHandler):
    def on_created(self, event):
        if not event.is_directory and event.src_path.lower().endswith(('.jpg', '.jpeg', '.png')):
            print(f"\n📸 New image detected: {os.path.basename(event.src_path)}")
            # Short delay to ensure file is completely written/synced
            time.sleep(2) 
            self.process_file(event.src_path)

    def process_file(self, file_path):
        try:
            # 1. Run the AI Model (K1.py)
            print("🧠 Running AI detection...")
            result = K1.process_image_file(file_path)
            
            if result.get("success"):
                print(f"✅ AI Result: {result['value']} → {result['status']}")
                
                # 2. Send image and data to the Web Server
                # This updates the website and triggers Email/SMS alerts
                try:
                    with open(file_path, 'rb') as f:
                        files = {'image': (os.path.basename(file_path), f, 'image/jpeg')}
                        data = {'deviceId': DEVICE_ID}
                        response = requests.post(SERVER_URL, files=files, data=data)
                        
                    if response.status_code == 200:
                        print("🚀 Data pushed to Web Dashboard successfully.")
                    else:
                        print(f"❌ Web Server error: {response.status_code} - {response.text}")
                except Exception as e:
                    print(f"⚠️ Could not reach Web Server: {e}")
            else:
                print(f"⚠️ AI detection failed: {result.get('error')}")
                
        except Exception as e:
            print(f"❌ System error during processing: {e}")

if __name__ == "__main__":
    # Ensure directory exists
    if not os.path.exists(MONITOR_DIR):
        print(f"📁 Path not found, creating placeholder: {MONITOR_DIR}")
        try:
            os.makedirs(MONITOR_DIR, exist_ok=True)
        except:
            print("❌ Could not create folder. Please update MONITOR_DIR in drive_watcher.py")

    event_handler = DriveHandler()
    observer = Observer()
    observer.schedule(event_handler, MONITOR_DIR, recursive=False)
    observer.start()
    
    print("\n" + "="*50)
    print("🚀 DRIVE SURVEILLANCE SYSTEM ACTIVE")
    print(f"📂 Watching: {MONITOR_DIR}")
    print(f"🔗 Server: {SERVER_URL}")
    print("="*50)
    print("Waiting for images from ESP32-CAM... (Ctrl+C to stop)")
    
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nStopping surveillance...")
        observer.stop()
    observer.join()
