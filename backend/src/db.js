const fs = require('fs');
const { MongoClient } = require('mongodb');
const bcrypt = require('bcryptjs');
const config = require('./config');

fs.mkdirSync(config.uploadDir, { recursive: true });

let client = null;
let database = null;

function nowIso() {
  return new Date().toISOString();
}

function collections() {
  if (!database) {
    throw new Error('MongoDB not initialized. Call initDb() first.');
  }
  return {
    operators: database.collection('operators'),
    kiosks: database.collection('kiosks'),
    orders: database.collection('orders'),
    orderFiles: database.collection('order_files'),
    workerTasks: database.collection('worker_tasks'),
    auditLogs: database.collection('audit_logs'),
    settings: database.collection('settings'),
  };
}

async function ensureIndexes() {
  const cols = collections();
  await Promise.all([
    cols.operators.createIndex({ username: 1 }, { unique: true }),
    cols.kiosks.createIndex({ id: 1 }, { unique: true }),
    cols.orders.createIndex({ order_number: 1 }, { unique: true }),
    cols.orders.createIndex({ created_at: -1 }),
    cols.orders.createIndex({ status: 1 }),
    cols.orderFiles.createIndex({ order_number: 1 }, { unique: true }),
    cols.auditLogs.createIndex({ created_at: -1 }),
    cols.settings.createIndex({ key: 1 }, { unique: true }),
  ]);
}

async function seedDefaults() {
  const cols = collections();

  const existingAdmin = await cols.operators.findOne({ username: config.adminUsername });
  if (!existingAdmin) {
    const hash = bcrypt.hashSync(config.adminPassword, 10);
    await cols.operators.insertOne({
      username: config.adminUsername,
      password_hash: hash,
      role: 'admin',
      created_at: nowIso(),
    });
  }

  const kioskCount = await cols.kiosks.countDocuments();
  if (kioskCount === 0) {
    await cols.kiosks.insertMany([
      {
        id: 'kiosk-1',
        name: 'CSC Main Counter #1',
        location: 'Ground Floor, Main Hall',
        printer_name: 'HP LaserJet Professional M1136 MFP',
        printer_status: 'online',
        printer_error_message: '',
        is_active: 1,
        created_at: nowIso(),
      },
      {
        id: 'kiosk-2',
        name: 'CSC Express Kiosk #2',
        location: 'Near Ration & Aadhaar Desk',
        printer_name: 'Epson EcoTank L6490',
        printer_status: 'online',
        printer_error_message: '',
        is_active: 1,
        created_at: nowIso(),
      },
    ]);
  }

  const approvalSetting = await cols.settings.findOne({ key: 'print_approval_mode' });
  if (!approvalSetting) {
    await cols.settings.insertOne({
      key: 'print_approval_mode',
      value: 'manual',
      updated_at: nowIso(),
    });
  }

  const pricingSetting = await cols.settings.findOne({ key: 'pricing' });
  if (!pricingSetting) {
    await cols.settings.insertOne({
      key: 'pricing',
      value: {
        bw: { a4: 2, a3: 5 },
        color: { a4: 10, a3: 20 },
      },
      updated_at: nowIso(),
    });
  }
}

async function initDb() {
  if (database) return database;
  if (!config.mongodbUri) {
    throw new Error('MONGODB_URI is not configured in backend/.env');
  }
  client = new MongoClient(config.mongodbUri);
  await client.connect();
  database = client.db(config.mongodbDbName);
  await ensureIndexes();
  await seedDefaults();
  console.log(`[DB] Connected to MongoDB Atlas (${config.mongodbDbName})`);
  return database;
}

async function logAudit(actor, action, targetType, targetId, details = '') {
  try {
    await collections().auditLogs.insertOne({
      actor,
      action,
      target_type: targetType,
      target_id: String(targetId),
      details,
      created_at: nowIso(),
    });
  } catch (err) {
    console.error('[AuditLog] Failed to write audit log:', err.message);
  }
}

module.exports = { initDb, collections, logAudit, nowIso };
