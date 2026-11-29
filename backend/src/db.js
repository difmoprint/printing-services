const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const config = require('./config');

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });

const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS operators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'operator',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS kiosks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    printer_name TEXT NOT NULL,
    printer_status TEXT NOT NULL DEFAULT 'online',
    printer_error_message TEXT DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT UNIQUE NOT NULL,
    kiosk_id TEXT NOT NULL,
    access_token TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    page_count INTEGER NOT NULL,
    color_mode TEXT NOT NULL,
    paper_size TEXT NOT NULL,
    sides TEXT NOT NULL,
    copies INTEGER NOT NULL,
    unit_price_inr REAL NOT NULL,
    total_price_inr REAL NOT NULL,
    estimated_seconds INTEGER NOT NULL,
    payment_method TEXT DEFAULT NULL,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    gateway_order_id TEXT DEFAULT NULL,
    gateway_payment_id TEXT DEFAULT NULL,
    status TEXT NOT NULL DEFAULT 'Uploaded',
    failure_reason TEXT DEFAULT '',
    cash_confirmed_by TEXT DEFAULT NULL,
    cash_confirmed_at TEXT DEFAULT NULL,
    printed_at TEXT DEFAULT NULL,
    file_deleted INTEGER NOT NULL DEFAULT 0,
    file_delete_after TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (kiosk_id) REFERENCES kiosks(id)
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

function seedDefaults() {
  const existingAdmin = db.prepare('SELECT id FROM operators WHERE username = ?').get(config.adminUsername);
  if (!existingAdmin) {
    const hash = bcrypt.hashSync(config.adminPassword, 10);
    db.prepare('INSERT INTO operators (username, password_hash, role) VALUES (?, ?, ?)').run(
      config.adminUsername,
      hash,
      'admin'
    );
  }

  const kioskCount = db.prepare('SELECT COUNT(*) as cnt FROM kiosks').get().cnt;
  if (kioskCount === 0) {
    const insertKiosk = db.prepare(
      'INSERT INTO kiosks (id, name, location, printer_name, printer_status) VALUES (?, ?, ?, ?, ?)'
    );
    insertKiosk.run('kiosk-1', 'CSC Main Counter #1', 'Ground Floor, Main Hall', 'HP LaserJet Pro M404dn', 'online');
    insertKiosk.run('kiosk-2', 'CSC Express Kiosk #2', 'Near Ration & Aadhaar Desk', 'Epson EcoTank L6490', 'online');
  }

  const approvalSetting = db.prepare(`SELECT value FROM settings WHERE key = 'print_approval_mode'`).get();
  if (!approvalSetting) {
    db.prepare(`INSERT INTO settings (key, value) VALUES ('print_approval_mode', 'manual')`).run();
  }
}

seedDefaults();

function logAudit(actor, action, targetType, targetId, details = '') {
  db.prepare(
    'INSERT INTO audit_logs (actor, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?)'
  ).run(actor, action, targetType, String(targetId), details);
}

module.exports = { db, logAudit };
