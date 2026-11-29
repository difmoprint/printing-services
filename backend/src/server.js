const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const config = require('./config');
const { db, logAudit } = require('./db');
const { calculatePrintQuote } = require('./services/pricingService');
const { inspectAndValidateUpload, deleteStoredFile } = require('./services/fileService');
const { createPaymentOrder, verifyPaymentServerSide } = require('./services/paymentService');
const {
  listAvailableSystemPrinters,
  checkPrinterAvailability,
  dispatchToPrinter,
  sendTestPrintPage,
  getPrinterMode,
  setPrinterMode,
} = require('./services/printerService');
const { startCleanupScheduler } = require('./services/cleanupService');
const { initSocket, emitOrderUpdate, emitKioskUpdate, emitSettingsUpdate } = require('./socket');

const app = express();
const httpServer = http.createServer(app);
initSocket(httpServer, config.jwtSecret);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || config.frontendUrl === '*') return cb(null, true);
      const allowed = new Set([
        config.frontendUrl,
        `http://${config.lanIp}:5173`,
        'http://localhost:5173',
        'http://127.0.0.1:5173',
      ]);
      if (allowed.has(origin)) return cb(null, true);
      return cb(null, true); // Allow LAN devices scanning the wall QR
    },
    credentials: true,
  })
);
app.use(express.json());

// Multer storage with safe random filenames
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.maxFileSizeMb * 1024 * 1024 },
});

function generateOrderNumber() {
  const year = new Date().getFullYear();
  const count = db.prepare('SELECT COUNT(*) as cnt FROM orders').get().cnt;
  return `CSC-${year}-${String(1001 + count)}`;
}

function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.admin = jwt.verify(token, config.jwtSecret);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function getPrintApprovalMode() {
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'print_approval_mode'`).get();
  return row?.value === 'automatic' ? 'automatic' : 'manual';
}

// Health & system mode
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    lanIp: config.lanIp,
    paymentMode: config.paymentMode,
    printerMode: config.printerMode,
    printApprovalMode: getPrintApprovalMode(),
    maxFileSizeMb: config.maxFileSizeMb,
    documentRetentionMinutes: config.documentRetentionMinutes,
  });
});

// Public kiosks
app.get('/api/kiosks', (_req, res) => {
  const kiosks = db.prepare('SELECT * FROM kiosks WHERE is_active = 1 ORDER BY id ASC').all();
  res.json({ kiosks });
});

app.get('/api/kiosks/:kioskId', (req, res) => {
  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(req.params.kioskId);
  if (!kiosk) return res.status(404).json({ error: 'Kiosk not found' });
  return res.json({ kiosk });
});

// Public: Real-time printer availability check before payment/print
app.get('/api/kiosks/:kioskId/printer-check', async (req, res) => {
  const result = await checkPrinterAvailability(req.params.kioskId);
  if (!result.kiosk && !result.available) {
    return res.status(404).json(result);
  }
  return res.json(result);
});

// Customer: Upload document & create order
app.post('/api/orders', upload.single('document'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload a PDF, JPG, or PNG file.' });
  }

  const kioskId = req.body.kioskId || 'kiosk-1';
  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(kioskId);
  if (!kiosk) {
    fs.unlinkSync(req.file.path);
    return res.status(404).json({ error: 'Selected kiosk not found.' });
  }

  try {
    const inspected = await inspectAndValidateUpload(
      req.file.path,
      req.file.originalname,
      req.file.mimetype
    );

    const quote = calculatePrintQuote({
      pageCount: inspected.pageCount,
      colorMode: req.body.colorMode,
      paperSize: req.body.paperSize,
      sides: req.body.sides,
      copies: req.body.copies,
    });

    const orderNumber = generateOrderNumber();
    const accessToken = crypto.randomBytes(16).toString('hex');

    db.prepare(
      `INSERT INTO orders (
        order_number, kiosk_id, access_token, original_filename, stored_filename,
        mime_type, file_size_bytes, page_count, color_mode, paper_size, sides,
        copies, unit_price_inr, total_price_inr, estimated_seconds, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Uploaded')`
    ).run(
      orderNumber,
      kioskId,
      accessToken,
      req.file.originalname,
      req.file.filename,
      inspected.mimeType,
      inspected.fileSizeBytes,
      quote.pageCount,
      quote.colorMode,
      quote.paperSize,
      quote.sides,
      quote.copies,
      quote.unitPriceInr,
      quote.totalPriceInr,
      quote.estimatedSeconds
    );

    const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber);
    emitOrderUpdate(order);
    return res.status(201).json({ order });
  } catch (err) {
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: err.message });
  }
});

// Customer: Update print options before payment
app.patch('/api/orders/:orderNumber/options', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.payment_status === 'paid') {
    return res.status(400).json({ error: 'Cannot modify options after payment.' });
  }

  const quote = calculatePrintQuote({
    pageCount: order.page_count,
    colorMode: req.body.colorMode,
    paperSize: req.body.paperSize,
    sides: req.body.sides,
    copies: req.body.copies,
  });

  db.prepare(
    `UPDATE orders
     SET color_mode = ?, paper_size = ?, sides = ?, copies = ?,
         unit_price_inr = ?, total_price_inr = ?, estimated_seconds = ?,
         updated_at = datetime('now')
     WHERE order_number = ?`
  ).run(
    quote.colorMode,
    quote.paperSize,
    quote.sides,
    quote.copies,
    quote.unitPriceInr,
    quote.totalPriceInr,
    quote.estimatedSeconds,
    order.order_number
  );

  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  return res.json({ order: updated });
});

// Customer: Initiate online payment (only if printer is available)
app.post('/api/orders/:orderNumber/pay/online', async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const availability = await checkPrinterAvailability(order.kiosk_id);
  if (!availability.available) {
    return res.status(409).json({
      error: `Printer unavailable: ${availability.reason}`,
      printerStatus: availability.status,
    });
  }

  try {
    const paymentSession = await createPaymentOrder(order);
    db.prepare(
      `UPDATE orders
       SET payment_method = 'online_upi',
           payment_status = 'pending_verification',
           gateway_order_id = ?,
           status = 'Awaiting payment',
           updated_at = datetime('now')
       WHERE order_number = ?`
    ).run(paymentSession.gatewayOrderId, order.order_number);

    return res.json(paymentSession);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Customer: Server-side payment verification & print release
app.post('/api/orders/:orderNumber/pay/verify', async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const verification = verifyPaymentServerSide({
    order,
    gatewayOrderId: req.body.gatewayOrderId || order.gateway_order_id,
    gatewayPaymentId: req.body.gatewayPaymentId,
    signature: req.body.signature,
    simulateOutcome: req.body.simulateOutcome,
  });

  if (!verification.verified) {
    db.prepare(
      `UPDATE orders SET payment_status = 'failed', status = 'Awaiting payment', updated_at = datetime('now') WHERE order_number = ?`
    ).run(order.order_number);
    return res.status(400).json({ verified: false, error: verification.reason });
  }

  const approvalMode = getPrintApprovalMode();

  db.prepare(
    `UPDATE orders
     SET payment_status = 'paid',
         gateway_payment_id = ?,
         status = ?,
         updated_at = datetime('now')
     WHERE order_number = ?`
  ).run(
    verification.gatewayPaymentId,
    approvalMode === 'automatic' ? 'Paid' : 'Pending admin approval',
    order.order_number
  );

  if (approvalMode === 'automatic') {
    await dispatchToPrinter(order.order_number, 'payment_gateway');
  } else {
    logAudit(
      'payment_gateway',
      'AWAITING_ADMIN_APPROVAL',
      'order',
      order.order_number,
      'Payment verified; waiting for admin approval before printing'
    );
  }
  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  emitOrderUpdate(updated);
  return res.json({ verified: true, order: updated, printApprovalMode: approvalMode });
});

// Customer: Select Cash at Counter
app.post('/api/orders/:orderNumber/pay/cash', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  db.prepare(
    `UPDATE orders
     SET payment_method = 'cash_counter',
         payment_status = 'pending_cash',
         status = 'Pending cash confirmation',
         updated_at = datetime('now')
     WHERE order_number = ?`
  ).run(order.order_number);

  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  emitOrderUpdate(updated);
  return res.json({ order: updated });
});

// Customer: Get order status
app.get('/api/orders/:orderNumber', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(order.kiosk_id);
  return res.json({ order, kiosk });
});

// Admin: Login
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  const op = db.prepare('SELECT * FROM operators WHERE username = ?').get(username);
  if (!op || !bcrypt.compareSync(String(password || ''), op.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  const token = jwt.sign({ id: op.id, username: op.username, role: op.role }, config.jwtSecret, {
    expiresIn: '12h',
  });
  logAudit(op.username, 'ADMIN_LOGIN', 'operator', op.username, 'Operator signed in');
  return res.json({ token, username: op.username, role: op.role });
});

// Admin: Summary
app.get('/api/admin/summary', requireAdmin, (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const todayOrders = db
    .prepare(`SELECT COUNT(*) as cnt FROM orders WHERE date(created_at) = ?`)
    .get(today).cnt;
  const todayRevenue = db
    .prepare(
      `SELECT COALESCE(SUM(total_price_inr), 0) as rev FROM orders WHERE date(created_at) = ? AND payment_status = 'paid'`
    )
    .get(today).rev;
  const pendingCash = db
    .prepare(`SELECT COUNT(*) as cnt FROM orders WHERE status = 'Pending cash confirmation'`)
    .get().cnt;
  const pendingApproval = db
    .prepare(`SELECT COUNT(*) as cnt FROM orders WHERE status = 'Pending admin approval'`)
    .get().cnt;
  const failedJobs = db
    .prepare(`SELECT COUNT(*) as cnt FROM orders WHERE status = 'Failed'`)
    .get().cnt;

  res.json({
    todayOrders,
    todayRevenue,
    pendingCash,
    pendingApproval,
    failedJobs,
    printApprovalMode: getPrintApprovalMode(),
  });
});

// Admin: Filtered Orders
app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const clauses = [];
  const params = [];
  if (req.query.status) {
    clauses.push('status = ?');
    params.push(req.query.status);
  }
  if (req.query.paymentMethod) {
    clauses.push('payment_method = ?');
    params.push(req.query.paymentMethod);
  }
  if (req.query.kioskId) {
    clauses.push('kiosk_id = ?');
    params.push(req.query.kioskId);
  }
  if (req.query.date) {
    clauses.push('date(created_at) = ?');
    params.push(req.query.date);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const orders = db.prepare(`SELECT * FROM orders ${where} ORDER BY id DESC LIMIT 200`).all(...params);
  res.json({ orders });
});

// Admin: Confirm Cash Received & Dispatch Print
app.post('/api/admin/orders/:orderNumber/confirm-cash', requireAdmin, async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  db.prepare(
    `UPDATE orders
     SET payment_status = 'paid',
         cash_confirmed_by = ?,
         cash_confirmed_at = datetime('now'),
         status = 'Paid',
         updated_at = datetime('now')
     WHERE order_number = ?`
  ).run(req.admin.username, order.order_number);

  logAudit(req.admin.username, 'CONFIRM_CASH', 'order', order.order_number, `Confirmed ₹${order.total_price_inr}`);
  await dispatchToPrinter(order.order_number, req.admin.username);

  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  return res.json({ order: updated });
});

// Admin: Reprint
app.post('/api/admin/orders/:orderNumber/reprint', requireAdmin, async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.file_deleted) {
    return res.status(400).json({ error: 'Document was already auto-deleted for privacy.' });
  }

  logAudit(req.admin.username, 'REPRINT_ORDER', 'order', order.order_number, 'Manual reprint requested');
  await dispatchToPrinter(order.order_number, req.admin.username);

  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  return res.json({ order: updated });
});

// Admin: Cancel / Refund
app.post('/api/admin/orders/:orderNumber/cancel', requireAdmin, (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const reason = req.body?.reason || 'Cancelled by operator';
  const nextPayStatus = order.payment_status === 'paid' ? 'refunded' : order.payment_status;

  db.prepare(
    `UPDATE orders
     SET status = 'Cancelled',
         payment_status = ?,
         failure_reason = ?,
         file_delete_after = datetime('now'),
         updated_at = datetime('now')
     WHERE order_number = ?`
  ).run(nextPayStatus, reason, order.order_number);

  deleteStoredFile(order.stored_filename);
  db.prepare(`UPDATE orders SET file_deleted = 1 WHERE order_number = ?`).run(order.order_number);

  logAudit(req.admin.username, 'CANCEL_ORDER', 'order', order.order_number, reason);
  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  emitOrderUpdate(updated);
  return res.json({ order: updated });
});

// Admin: Update Printer Status
app.patch('/api/admin/kiosks/:kioskId/printer-status', requireAdmin, (req, res) => {
  const { printerStatus, printerErrorMessage = '' } = req.body || {};
  const allowed = new Set(['online', 'offline', 'paper_jam', 'error']);
  if (!allowed.has(printerStatus)) {
    return res.status(400).json({ error: 'Invalid printer status' });
  }

  db.prepare(
    `UPDATE kiosks SET printer_status = ?, printer_error_message = ? WHERE id = ?`
  ).run(printerStatus, printerErrorMessage, req.params.kioskId);

  logAudit(
    req.admin.username,
    'PRINTER_STATUS_CHANGE',
    'kiosk',
    req.params.kioskId,
    `${printerStatus} ${printerErrorMessage}`.trim()
  );

  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(req.params.kioskId);
  emitKioskUpdate(kiosk);
  return res.json({ kiosk });
});

// Admin: Create Kiosk
app.post('/api/admin/kiosks', requireAdmin, (req, res) => {
  const { name, location, printerName } = req.body || {};
  if (!name || !location || !printerName) {
    return res.status(400).json({ error: 'Name, location, and printerName are required.' });
  }
  const count = db.prepare('SELECT COUNT(*) as cnt FROM kiosks').get().cnt;
  const id = `kiosk-${count + 1}`;
  db.prepare(
    `INSERT INTO kiosks (id, name, location, printer_name, printer_status) VALUES (?, ?, ?, ?, 'online')`
  ).run(id, name, location, printerName);

  logAudit(req.admin.username, 'CREATE_KIOSK', 'kiosk', id, name);
  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(id);
  return res.status(201).json({ kiosk });
});

// Admin: Get / Update Print Approval Mode (manual | automatic)
app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  res.json({ printApprovalMode: getPrintApprovalMode() });
});

app.patch('/api/admin/settings', requireAdmin, (req, res) => {
  const mode = req.body?.printApprovalMode;
  if (mode !== 'manual' && mode !== 'automatic') {
    return res.status(400).json({ error: 'printApprovalMode must be "manual" or "automatic".' });
  }
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('print_approval_mode', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(mode);
  logAudit(req.admin.username, 'UPDATE_APPROVAL_MODE', 'settings', 'print_approval_mode', `Set to ${mode}`);
  emitSettingsUpdate({ printApprovalMode: mode });
  return res.json({ printApprovalMode: mode });
});

// Admin: Approve paid order & start printing
app.post('/api/admin/orders/:orderNumber/approve-print', requireAdmin, async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.payment_status !== 'paid') {
    return res.status(400).json({ error: 'Order payment is not verified yet.' });
  }

  logAudit(req.admin.username, 'ADMIN_APPROVED_PRINT', 'order', order.order_number, 'Admin approved paid order for printing');
  await dispatchToPrinter(order.order_number, req.admin.username);
  const updated = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order.order_number);
  return res.json({ order: updated });
});

// Admin: Audit Logs
app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ logs });
});

// Admin: Detect OS printers available on the host machine
app.get('/api/admin/system-printers', requireAdmin, async (_req, res) => {
  const printers = await listAvailableSystemPrinters();
  res.json({ printers, printerMode: getPrinterMode() });
});

// Admin: Switch printer mode between demo and local_os
app.post('/api/admin/printer-mode', requireAdmin, (req, res) => {
  const mode = req.body?.mode;
  if (mode !== 'demo' && mode !== 'local_os') {
    return res.status(400).json({ error: 'Mode must be demo or local_os.' });
  }
  const updated = setPrinterMode(mode);
  logAudit(req.admin.username, 'PRINTER_MODE_CHANGE', 'system', 'printer_mode', updated);
  return res.json({ printerMode: updated });
});

// Admin: Bind a kiosk to an OS printer name
app.patch('/api/admin/kiosks/:kioskId/printer-name', requireAdmin, (req, res) => {
  const printerName = String(req.body?.printerName || '').trim();
  if (!printerName) {
    return res.status(400).json({ error: 'printerName is required.' });
  }
  db.prepare('UPDATE kiosks SET printer_name = ? WHERE id = ?').run(printerName, req.params.kioskId);
  logAudit(req.admin.username, 'BIND_OS_PRINTER', 'kiosk', req.params.kioskId, printerName);
  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(req.params.kioskId);
  return res.json({ kiosk });
});

// Admin: Send a direct test print page to a selected OS printer
app.post('/api/admin/system-printers/test-print', requireAdmin, async (req, res) => {
  try {
    const result = await sendTestPrintPage(req.body?.printerName, req.admin.username);
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Global Multer / Error handler
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: `File exceeds ${config.maxFileSizeMb} MB limit.` });
  }
  return res.status(500).json({ error: err.message || 'Internal server error' });
});

startCleanupScheduler();

httpServer.listen(config.port, () => {
  console.log(`[Backend] CSC Print Kiosk API + Socket.IO running on http://localhost:${config.port}`);
  console.log(`[Backend] Payment mode: ${config.paymentMode} | Printer mode: ${config.printerMode}`);
});
