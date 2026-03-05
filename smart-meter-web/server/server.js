const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const db = require('./database');
const { checkAlerts } = require('./services/alertService');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use((req, res, next) => {
    console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
    next();
});
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Configure Multer for image uploads
const upload = multer({ dest: 'uploads/' });

// Routes
app.get('/', (req, res) => {
    res.send(`
        <div style="font-family: sans-serif; text-align: center; padding: 50px; background: #0f172a; color: white; min-h: 100vh;">
            <h1 style="color: #3b82f6;">🚀 Smart Meter Backend</h1>
            <p>Status: <span style="color: #22c55e;">Running</span></p>
            <p>Endpoint: <code>/api/upload-reading</code> (POST only)</p>
            <hr style="border: 0.5px solid #1e293b; max-width: 400px; margin: 20px auto;">
            <div style="font-size: 0.8rem; color: #64748b;">
                System Time: ${new Date().toLocaleString()}
            </div>
        </div>
    `);
});

app.get('/api/status', (req, res) => {
    res.json({ status: 'online', timestamp: new Date(), message: 'Smart Meter Backend is active' });
});

// Get all devices
app.get('/api/devices', (req, res) => {
    db.all("SELECT * FROM devices", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Get specific device with config
app.get('/api/devices/:id', (req, res) => {
    const deviceId = req.params.id;
    db.get("SELECT * FROM devices WHERE id = ?", [deviceId], (err, device) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!device) return res.status(404).json({ error: 'Device not found' });

        db.get("SELECT * FROM alert_configs WHERE deviceId = ?", [deviceId], (err, config) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ ...device, config: config || {} });
        });
    });
});

// Update Alert Config
app.post('/api/alerts/config', (req, res) => {
    const { deviceId, min, max, email, phone } = req.body;
    if (!deviceId) return res.status(400).json({ error: 'DeviceId required' });

    const sql = `INSERT INTO alert_configs (deviceId, min, max, email, phone) 
                 VALUES (?, ?, ?, ?, ?) 
                 ON CONFLICT(deviceId) DO UPDATE SET 
                 min=excluded.min, max=excluded.max, email=excluded.email, phone=excluded.phone`;

    db.run(sql, [deviceId, min, max, email, phone], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        console.log(`Updated alert config for ${deviceId}`);
        res.json({ success: true });
    });
});

// Helper function to process readings (database update + alerts)
function handleReading(deviceId, rawValue, res, isCamera = false, injectedStatus = null) {
    const value = Math.round(parseFloat(rawValue) * 100) / 100;
    db.get("SELECT * FROM devices WHERE id = ?", [deviceId], (err, device) => {
        if (err || !device) {
            if (res && !res.headersSent) return res.status(404).json({ error: 'Device not found' });
            return;
        }

        let status = injectedStatus;
        if (!status) {
            if (device.type === 'pH') {
                if (value < 6.5) status = 'Acidic';
                else if (value > 7.5) status = 'Basic';
                else status = 'Neutral';
            } else if (device.type === 'TDS') {
                if (value < 300) status = 'Excellent';
                else if (value < 600) status = 'Good';
                else if (value < 900) status = 'Bad';
                else status = 'Contaminated';
            } else {
                status = 'Normal';
            }
        }

        const timestamp = new Date().toISOString();

        // Update Device - include isCamera to trace origin
        db.run("UPDATE devices SET value = ?, status = ?, lastUpdated = ? WHERE id = ?",
            [value, status, timestamp, deviceId]);

        db.run("INSERT INTO readings (deviceId, value, timestamp) VALUES (?, ?, ?)",
            [deviceId, value, timestamp]);

        db.get("SELECT * FROM alert_configs WHERE deviceId = ?", [deviceId], (err, config) => {
            const alert = checkAlerts(device.type, value, config);
            if (res && !res.headersSent) {
                res.json({
                    success: true,
                    device: { ...device, value, status, lastUpdated: timestamp },
                    alert,
                    origin: isCamera ? 'camera' : 'simulation'
                });
            }
        });
    });
}

// Receive Reading (Simulated or Manual)
app.post('/api/readings', (req, res) => {
    const { deviceId, value } = req.body;
    handleReading(deviceId, value, res, false);
});

// Get History Logs
app.get('/api/devices/:id/history', (req, res) => {
    const deviceId = req.params.id;
    db.all("SELECT * FROM readings WHERE deviceId = ? ORDER BY timestamp DESC LIMIT 50", [deviceId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// OCR Upload Endpoint
app.get('/api/upload-reading', (req, res) => {
    res.status(405).json({
        error: 'Method Not Allowed',
        message: 'This endpoint requires a POST request with an image file.'
    });
});

app.post('/api/upload-reading', upload.single('image'), (req, res) => {
    console.log(`\n📥 [${new Date().toLocaleTimeString()}] New upload request received`);

    if (!req.file) {
        console.error("❌ No image file in request");
        return res.status(400).json({ error: 'No image uploaded' });
    }

    const { deviceId, value, status } = req.body;
    const imagePath = req.file.path;

    console.log(`📋 Fields: deviceId=${deviceId}, value=${value}, status=${status}`);
    console.log(`🖼️ Image saved to: ${imagePath}`);

    // Use latest.jpg for dashboard display
    const latestPath = path.join(__dirname, 'uploads', 'latest.jpg');
    try {
        fs.copyFileSync(imagePath, latestPath);
        console.log("✅ Latest image updated for dashboard");
    } catch (err) {
        console.error("⚠️ Failed to save latest image:", err);
    }

    // If result is already provided (e.g. from cloud watcher), use it directly
    // Note: value might be string "0" from multipart form
    if (value !== undefined && value !== null) {
        console.log(`✨ Using provided AI result: ${value} (${status || 'No status'})`);
        fs.unlink(imagePath, (err) => { if (err) try { console.error(err); } catch (e) { } });
        return handleReading(deviceId, parseFloat(value), res, true, status);
    }

    console.log("🧠 No value provided in request. Spawning local OCR engine...");

    // Otherwise, spawn Python process to analyze locally
    const k1Path = path.join(__dirname, '../../K1.py');
    const pythonProcess = spawn('python', [k1Path, imagePath]);

    let dataString = '';

    pythonProcess.on('error', (err) => {
        console.error(`Failed to start OCR process: ${err.message}`);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to start OCR engine' });
        }
    });

    pythonProcess.stdout.on('data', (data) => {
        dataString += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
        const msg = data.toString();
        // Suppress YOLO download progress bars - only log real errors
        if (!msg.includes('%|') && !msg.includes('iB/s') && !msg.includes('B/s]') && msg.trim().length > 0) {
            console.error(`OCR: ${msg.trim()}`);
        }
    });

    pythonProcess.on('close', (code) => {
        if (code === 0) {
            // Success! Save this as the "latest" image for the website
            const latestPath = path.join(__dirname, 'uploads', 'latest.jpg');
            try {
                fs.copyFileSync(imagePath, latestPath);
            } catch (err) {
                console.error("Failed to save latest image:", err);
            }
        }

        // Cleanup uploaded file
        fs.unlink(imagePath, (err) => { try { if (err) console.error(err); } catch (e) { } });

        if (code !== 0) {
            if (!res.headersSent) {
                return res.status(500).json({ error: 'OCR processing failed' });
            }
            return;
        }

        try {
            const result = JSON.parse(dataString.trim());
            if (!result.success || result.error) {
                console.warn('OCR could not extract value:', result.error || 'unknown');
                if (!res.headersSent) {
                    return res.status(422).json({ success: false, error: result.error || 'No value detected' });
                }
                return;
            }

            console.log(`OCR detected: ${result.value} as ${result.type} (Raw: ${result.raw_text})`);

            // Routing Logic
            const detectedType = result.type;
            const val = result.value;

            if (detectedType === 'pH') {
                handleReading('ph-meter-01', val, res, true, result.status);
            } else if (detectedType === 'Multimeter') {
                handleReading('multi-meter-01', val, res, true, result.status);
            } else if (detectedType === 'BOTH') {
                // Send to both as requested
                handleReading('ph-meter-01', val, null, true, result.status);
                handleReading('multi-meter-01', val, res, true, result.status);
            } else {
                // Fallback range logic
                if (val <= 14) {
                    handleReading('ph-meter-01', val, res, true, result.status);
                } else {
                    handleReading('multi-meter-01', val, res, true, result.status);
                }
            }
        } catch (e) {
            console.error("Error processing OCR output:", e);
            if (!res.headersSent) {
                res.status(500).json({ error: 'Failed to process OCR result', raw: dataString });
            }
        }
    });
});

// Listen on ALL network interfaces (0.0.0.0) so ESP32-CAM can reach it over WiFi
app.listen(PORT, '0.0.0.0', () => {
    const os = require('os');
    const interfaces = os.networkInterfaces();
    let localIP = 'unknown';
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                localIP = iface.address;
                break;
            }
        }
    }
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`ESP32-CAM endpoint: http://${localIP}:${PORT}/api/upload-reading`);
});
