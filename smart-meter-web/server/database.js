
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'smart_meter.db');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database:', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        initDb();
    }
});

function initDb() {
    db.serialize(() => {
        // Devices Table
        db.run(`CREATE TABLE IF NOT EXISTS devices (
            id TEXT PRIMARY KEY,
            name TEXT,
            type TEXT,
            unit TEXT,
            value REAL,
            status TEXT,
            lastUpdated TEXT
        )`);

        // Readings History Table
        db.run(`CREATE TABLE IF NOT EXISTS readings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            deviceId TEXT,
            value REAL,
            timestamp TEXT,
            FOREIGN KEY(deviceId) REFERENCES devices(id)
        )`);

        // Alert Configs Table
        db.run(`CREATE TABLE IF NOT EXISTS alert_configs (
            deviceId TEXT PRIMARY KEY,
            min REAL,
            max REAL,
            email TEXT,
            phone TEXT,
            FOREIGN KEY(deviceId) REFERENCES devices(id)
        )`);

        // Seed initial data if empty
        db.get("SELECT count(*) as count FROM devices", (err, row) => {
            if (row.count === 0) {
                console.log("Seeding initial devices...");
                const stmt = db.prepare("INSERT INTO devices (id, name, type, unit, value, status, lastUpdated) VALUES (?, ?, ?, ?, ?, ?, ?)");
                stmt.run('ph-meter-01', 'Industrial pH Meter', 'pH', 'pH', 7.0, 'Neutral', new Date().toISOString());
                stmt.run('tds-meter-01', 'Water Quality TDS', 'TDS', 'ppm', 150, 'Excellent', new Date().toISOString());
                stmt.run('multi-meter-01', 'Digital Multimeter', 'Multimeter', 'V', 220, 'Safe', new Date().toISOString());
                stmt.run('smart-meter-01', 'Smart Digital Meter', 'Smart', 'Units', 0, 'Normal', new Date().toISOString());
                stmt.finalize();
            }
        });
    });
}

module.exports = db;
