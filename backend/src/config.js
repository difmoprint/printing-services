const path = require('path');
const os = require('os');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), override: true });

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

const rootDir = path.resolve(__dirname, '..');
const isVercel = Boolean(process.env.VERCEL);

module.exports = {
  port: Number(process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || '*',
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  lanIp: process.env.PUBLIC_HOST || getLanIp(),
  jwtSecret: process.env.JWT_SECRET || 'humanless-printer-dev-secret-change-me',
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  dbPath: path.resolve(rootDir, process.env.DB_PATH || 'storage/kiosk.db'),
  mongodbUri: process.env.MONGODB_URI || '',
  mongodbDbName: process.env.MONGODB_DB_NAME || 'printing_kiosk',
  uploadDir: isVercel ? '/tmp/uploads' : path.resolve(rootDir, process.env.UPLOAD_DIR || 'storage/uploads'),
  maxFileSizeMb: Number(process.env.MAX_FILE_SIZE_MB || 20),
  documentRetentionMinutes: Number(process.env.DOCUMENT_RETENTION_MINUTES || 60),
  paymentMode: process.env.PAYMENT_MODE || 'demo',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  printerMode: process.env.PRINTER_MODE || 'demo',
  printBridgeUrl: process.env.PRINT_BRIDGE_URL || 'http://127.0.0.1:4555',
  printBridgeSecret: process.env.PRINT_BRIDGE_SECRET || 'bridge-secret',
};
