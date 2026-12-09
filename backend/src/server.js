const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { PDFDocument } = require('pdf-lib');

const config = require('./config');
const { initDb, collections, logAudit, nowIso } = require('./db');
const { calculatePrintQuote, PRICING_TABLE } = require('./services/pricingService');
const { inspectAndValidateUpload, deleteStoredFile } = require('./services/fileService');
const { createPaymentOrder, verifyPaymentServerSide } = require('./services/paymentService');
const {
  listAvailableSystemPrinters,
  checkPrinterAvailability,
  dispatchToPrinter,
  sendTestPrintPage,
  printPosterToKiosk,
  getPrinterMode,
  setPrinterMode,
  startPrinterHealthCheck,
  applyLiveKioskStatus,
} = require('./services/printerService');
const { startCleanupScheduler } = require('./services/cleanupService');
const { initSocket, emitOrderUpdate, emitKioskUpdate, emitSettingsUpdate } = require('./socket');

const app = express();
const httpServer = http.createServer(app);
initSocket(httpServer, config.jwtSecret);
app.use(
  cors({
    origin: (_origin, cb) => cb(null, true),
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));

// Ensure MongoDB is initialized (for Vercel serverless & local)
app.use(async (_req, _res, next) => {
  try {
    await initDb();
    next();
  } catch (err) {
    next(err);
  }
});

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

async function generateOrderNumber() {
  const year = new Date().getFullYear();
  const count = await collections().orders.countDocuments();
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

async function getPrintApprovalMode() {
  const row = await collections().settings.findOne({ key: 'print_approval_mode' });
  return row?.value === 'automatic' ? 'automatic' : 'manual';
}

async function getPricing() {
  const row = await collections().settings.findOne({ key: 'pricing' });
  const val = row?.value;
  if (!val || typeof val !== 'object') return PRICING_TABLE;
  return {
    bw: {
      a4: Number(val.bw?.a4) > 0 ? Number(val.bw.a4) : PRICING_TABLE.bw.a4,
      a3: Number(val.bw?.a3) > 0 ? Number(val.bw.a3) : PRICING_TABLE.bw.a3,
    },
    color: {
      a4: Number(val.color?.a4) > 0 ? Number(val.color.a4) : PRICING_TABLE.color.a4,
      a3: Number(val.color?.a3) > 0 ? Number(val.color.a3) : PRICING_TABLE.color.a3,
    },
  };
}

// Health & system mode
app.get('/api/health', async (_req, res) => {
  res.json({
    ok: true,
    lanIp: config.lanIp,
    publicUrl: config.publicUrl,
    paymentMode: config.paymentMode,
    printerMode: getPrinterMode(),
    printApprovalMode: await getPrintApprovalMode(),
    pricing: await getPricing(),
    maxFileSizeMb: config.maxFileSizeMb,
    documentRetentionMinutes: config.documentRetentionMinutes,
  });
});

// Public kiosks
app.get('/api/kiosks', async (_req, res) => {
  const kiosks = await collections().kiosks.find({ is_active: 1 }).sort({ id: 1 }).toArray();
  res.json({ kiosks: kiosks.map(applyLiveKioskStatus) });
});

app.get('/api/kiosks/:kioskId', async (req, res) => {
  const kiosk = await collections().kiosks.findOne({ id: req.params.kioskId });
  if (!kiosk) return res.status(404).json({ error: 'Kiosk not found' });
  return res.json({ kiosk: applyLiveKioskStatus(kiosk) });
});

// Public: Real-time printer availability check before payment/print
app.get('/api/kiosks/:kioskId/printer-check', async (req, res) => {
  const result = await checkPrinterAvailability(req.params.kioskId);
  if (!result.kiosk && !result.available) {
    return res.status(404).json(result);
  }
  return res.json(result);
});

// Customer: Upload 1 or more documents/photos & create order
app.post('/api/orders', upload.array('document', 100), async (req, res) => {
  const uploadedFiles = Array.isArray(req.files) && req.files.length > 0
    ? req.files
    : req.file
    ? [req.file]
    : [];

  if (uploadedFiles.length === 0) {
    return res.status(400).json({ error: 'Please upload at least one PDF, JPG, or PNG file.' });
  }

  const cleanupUploaded = () => {
    for (const f of uploadedFiles) {
      try {
        if (f?.path && fs.existsSync(f.path)) fs.unlinkSync(f.path);
      } catch {
        // ignore cleanup errors
      }
    }
  };

  const kioskId = req.body.kioskId || 'kiosk-1';
  const kiosk = await collections().kiosks.findOne({ id: kioskId });
  if (!kiosk) {
    cleanupUploaded();
    return res.status(404).json({ error: 'Selected kiosk not found.' });
  }

  let finalPath = uploadedFiles[0].path;
  let finalStoredFilename = uploadedFiles[0].filename;
  let finalOriginalFilename = uploadedFiles[0].originalname;
  let finalMimeType = uploadedFiles[0].mimetype;
  let finalSizeBytes = uploadedFiles[0].size;
  let finalPageCount = 1;

  let parsedCopyCounts = [];
  try {
    if (req.body.copyCounts) {
      const parsed = JSON.parse(req.body.copyCounts);
      if (Array.isArray(parsed)) parsedCopyCounts = parsed.map((n) => Math.max(1, Number(n) || 1));
    }
  } catch {
    parsedCopyCounts = [];
  }
  const hasMultipleCopies = parsedCopyCounts.some((c) => c > 1);

  try {
    if (uploadedFiles.length === 1 && !hasMultipleCopies) {
      const inspected = await inspectAndValidateUpload(
        uploadedFiles[0].path,
        uploadedFiles[0].originalname,
        uploadedFiles[0].mimetype
      );
      finalMimeType = inspected.mimeType;
      finalSizeBytes = inspected.fileSizeBytes;
      finalPageCount = inspected.pageCount;
    } else {
      const mergedPdf = await PDFDocument.create();
      for (let i = 0; i < uploadedFiles.length; i += 1) {
        const f = uploadedFiles[i];
        const repeatCount = parsedCopyCounts[i] || 1;
        const inspected = await inspectAndValidateUpload(f.path, f.originalname, f.mimetype);
        const bytes = fs.readFileSync(f.path);
        if (inspected.mimeType === 'application/pdf') {
          const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const indices = srcPdf.getPageIndices();
          for (let c = 0; c < repeatCount; c += 1) {
            const copied = await mergedPdf.copyPages(srcPdf, indices);
            copied.forEach((p) => mergedPdf.addPage(p));
          }
        } else {
          const img = inspected.mimeType === 'image/png'
            ? await mergedPdf.embedPng(bytes)
            : await mergedPdf.embedJpg(bytes);
          const margin = 24;
          const maxW = 595.28 - margin * 2;
          const maxH = 841.89 - margin * 2;
          const scale = Math.min(maxW / img.width, maxH / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          for (let c = 0; c < repeatCount; c += 1) {
            const page = mergedPdf.addPage([595.28, 841.89]); // A4
            page.drawImage(img, {
              x: (595.28 - w) / 2,
              y: (841.89 - h) / 2,
              width: w,
              height: h,
            });
          }
        }
      }

      const mergedBytes = await mergedPdf.save();
      finalStoredFilename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.pdf`;
      finalPath = path.join(config.uploadDir, finalStoredFilename);
      fs.writeFileSync(finalPath, mergedBytes);
      cleanupUploaded();

      finalOriginalFilename = `${uploadedFiles.length} files (${uploadedFiles.map((f) => f.originalname).join(', ')})`;
      finalMimeType = 'application/pdf';
      finalSizeBytes = mergedBytes.length;
      finalPageCount = mergedPdf.getPageCount();
    }

    const quote = calculatePrintQuote({
      pageCount: finalPageCount,
      colorMode: req.body.colorMode,
      paperSize: req.body.paperSize,
      sides: req.body.sides,
      copies: req.body.copies,
      pricing: await getPricing(),
    });

    const orderNumber = await generateOrderNumber();
    const accessToken = crypto.randomBytes(16).toString('hex');
    const now = nowIso();

    const orderDoc = {
      order_number: orderNumber,
      kiosk_id: kioskId,
      access_token: accessToken,
      original_filename: finalOriginalFilename,
      stored_filename: finalStoredFilename,
      mime_type: finalMimeType,
      file_size_bytes: finalSizeBytes,
      page_count: quote.pageCount,
      color_mode: quote.colorMode,
      paper_size: quote.paperSize,
      sides: quote.sides,
      copies: quote.copies,
      unit_price_inr: quote.unitPriceInr,
      total_price_inr: quote.totalPriceInr,
      estimated_seconds: quote.estimatedSeconds,
      payment_method: null,
      payment_status: 'unpaid',
      gateway_order_id: null,
      gateway_payment_id: null,
      status: 'Uploaded',
      failure_reason: '',
      cash_confirmed_by: null,
      cash_confirmed_at: null,
      printed_at: null,
      file_deleted: 0,
      file_delete_after: null,
      created_at: now,
      updated_at: now,
    };

    await collections().orders.insertOne(orderDoc);
    const fileBuffer = fs.readFileSync(finalPath);
    // Persist backup buffer to MongoDB asynchronously so local upload responds in <1s
    void collections()
      .orderFiles.updateOne(
        { order_number: orderNumber },
        {
          $set: {
            order_number: orderNumber,
            stored_filename: finalStoredFilename,
            mime_type: finalMimeType,
            data: fileBuffer,
            created_at: now,
          },
        },
        { upsert: true }
      )
      .catch(() => {});
    emitOrderUpdate(orderDoc);
    return res.status(201).json({ order: orderDoc });
  } catch (err) {
    cleanupUploaded();
    if (finalPath && fs.existsSync(finalPath)) {
      try { fs.unlinkSync(finalPath); } catch { /* ignore */ }
    }
    return res.status(400).json({ error: err.message });
  }
});

// Customer: Update print options before payment
app.patch('/api/orders/:orderNumber/options', async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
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
    pricing: await getPricing(),
  });

  await orders.updateOne(
    { order_number: order.order_number },
    {
      $set: {
        color_mode: quote.colorMode,
        paper_size: quote.paperSize,
        sides: quote.sides,
        copies: quote.copies,
        unit_price_inr: quote.unitPriceInr,
        total_price_inr: quote.totalPriceInr,
        estimated_seconds: quote.estimatedSeconds,
        updated_at: nowIso(),
      },
    }
  );

  const updated = await orders.findOne({ order_number: order.order_number });
  return res.json({ order: updated });
});

// Customer: Initiate online payment (only if printer is available)
app.post('/api/orders/:orderNumber/pay/online', async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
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
    await orders.updateOne(
      { order_number: order.order_number },
      {
        $set: {
          payment_method: 'online_upi',
          payment_status: 'pending_verification',
          gateway_order_id: paymentSession.gatewayOrderId,
          status: 'Awaiting payment',
          updated_at: nowIso(),
        },
      }
    );

    return res.json(paymentSession);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Customer: Server-side payment verification & print release
app.post('/api/orders/:orderNumber/pay/verify', async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const verification = verifyPaymentServerSide({
    order,
    gatewayOrderId: req.body.gatewayOrderId || order.gateway_order_id,
    gatewayPaymentId: req.body.gatewayPaymentId,
    signature: req.body.signature,
    simulateOutcome: req.body.simulateOutcome,
  });

  if (!verification.verified) {
    await orders.updateOne(
      { order_number: order.order_number },
      { $set: { payment_status: 'failed', status: 'Awaiting payment', updated_at: nowIso() } }
    );
    return res.status(400).json({ verified: false, error: verification.reason });
  }

  const approvalMode = await getPrintApprovalMode();

  await orders.updateOne(
    { order_number: order.order_number },
    {
      $set: {
        payment_status: 'paid',
        gateway_payment_id: verification.gatewayPaymentId,
        status: approvalMode === 'automatic' ? 'Paid' : 'Pending admin approval',
        updated_at: nowIso(),
      },
    }
  );

  if (approvalMode === 'automatic') {
    await dispatchToPrinter(order.order_number, 'payment_gateway');
  } else {
    await logAudit(
      'payment_gateway',
      'AWAITING_ADMIN_APPROVAL',
      'order',
      order.order_number,
      'Payment verified; waiting for admin approval before printing'
    );
  }
  const updated = await orders.findOne({ order_number: order.order_number });
  emitOrderUpdate(updated);
  return res.json({ verified: true, order: updated, printApprovalMode: approvalMode });
});

// Customer: Select Cash at Counter
app.post('/api/orders/:orderNumber/pay/cash', async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });

  await orders.updateOne(
    { order_number: order.order_number },
    {
      $set: {
        payment_method: 'cash_counter',
        payment_status: 'pending_cash',
        status: 'Pending cash confirmation',
        updated_at: nowIso(),
      },
    }
  );

  const updated = await orders.findOne({ order_number: order.order_number });
  emitOrderUpdate(updated);
  return res.json({ order: updated });
});

// Customer: Get order status
app.get('/api/orders/:orderNumber', async (req, res) => {
  const order = await collections().orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const kiosk = await collections().kiosks.findOne({ id: order.kiosk_id });
  return res.json({ order, kiosk: applyLiveKioskStatus(kiosk) });
});

// Admin: Login
app.post('/api/admin/login', async (req, res) => {
  const { username, password } = req.body || {};
  const op = await collections().operators.findOne({ username });
  if (!op || !bcrypt.compareSync(String(password || ''), op.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  const token = jwt.sign({ id: String(op._id), username: op.username, role: op.role }, config.jwtSecret, {
    expiresIn: '12h',
  });
  await logAudit(op.username, 'ADMIN_LOGIN', 'operator', op.username, 'Operator signed in');
  return res.json({ token, username: op.username, role: op.role });
});

// Admin: Summary
app.get('/api/admin/summary', requireAdmin, async (_req, res) => {
  const { orders } = collections();
  const todayPrefix = `^${new Date().toISOString().slice(0, 10)}`;
  const [todayOrders, paidTodayDocs, pendingCash, pendingApproval, failedJobs, printApprovalMode] =
    await Promise.all([
      orders.countDocuments({ created_at: { $regex: todayPrefix }, status: { $in: ['Completed', 'Printed', 'Collected'] } }),
      orders
        .find({ created_at: { $regex: todayPrefix }, payment_status: 'paid' }, { projection: { total_price_inr: 1 } })
        .toArray(),
      orders.countDocuments({ status: 'Pending cash confirmation' }),
      orders.countDocuments({ status: 'Pending admin approval' }),
      orders.countDocuments({ status: 'Failed' }),
      getPrintApprovalMode(),
    ]);

  const todayRevenue = paidTodayDocs.reduce((sum, doc) => sum + Number(doc.total_price_inr || 0), 0);

  res.json({
    todayOrders,
    todayRevenue,
    pendingCash,
    pendingApproval,
    failedJobs,
    printApprovalMode,
  });
});

// Admin: Filtered Orders
app.get('/api/admin/orders', requireAdmin, async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.paymentMethod) filter.payment_method = req.query.paymentMethod;
  if (req.query.kioskId) filter.kiosk_id = req.query.kioskId;
  if (req.query.date) filter.created_at = { $regex: `^${req.query.date}` };

  const orders = await collections().orders.find(filter).sort({ created_at: -1, _id: -1 }).limit(200).toArray();
  res.json({ orders });
});

// Admin: Confirm Cash Received & Dispatch Print
app.post('/api/admin/orders/:orderNumber/confirm-cash', requireAdmin, async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const now = nowIso();
  await orders.updateOne(
    { order_number: order.order_number },
    {
      $set: {
        payment_status: 'paid',
        cash_confirmed_by: req.admin.username,
        cash_confirmed_at: now,
        status: 'Paid',
        updated_at: now,
      },
    }
  );

  await logAudit(req.admin.username, 'CONFIRM_CASH', 'order', order.order_number, `Confirmed ₹${order.total_price_inr}`);
  await dispatchToPrinter(order.order_number, req.admin.username);

  const updated = await orders.findOne({ order_number: order.order_number });
  return res.json({ order: updated });
});

// Admin: Reprint
app.post('/api/admin/orders/:orderNumber/reprint', requireAdmin, async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.file_deleted) {
    return res.status(400).json({ error: 'Document was already auto-deleted for privacy.' });
  }

  await logAudit(req.admin.username, 'REPRINT_ORDER', 'order', order.order_number, 'Manual reprint requested');
  await dispatchToPrinter(order.order_number, req.admin.username);

  const updated = await orders.findOne({ order_number: order.order_number });
  return res.json({ order: updated });
});

// Admin: Cancel / Refund
app.post('/api/admin/orders/:orderNumber/cancel', requireAdmin, async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const reason = req.body?.reason || 'Cancelled by operator';
  const nextPayStatus = order.payment_status === 'paid' ? 'refunded' : order.payment_status;
  const now = nowIso();

  await orders.updateOne(
    { order_number: order.order_number },
    {
      $set: {
        status: 'Cancelled',
        payment_status: nextPayStatus,
        failure_reason: reason,
        file_delete_after: now,
        updated_at: now,
      },
    }
  );

  deleteStoredFile(order.stored_filename);
  await collections().orderFiles.deleteOne({ order_number: order.order_number });
  await orders.updateOne({ order_number: order.order_number }, { $set: { file_deleted: 1 } });

  await logAudit(req.admin.username, 'CANCEL_ORDER', 'order', order.order_number, reason);
  const updated = await orders.findOne({ order_number: order.order_number });
  emitOrderUpdate(updated);
  return res.json({ order: updated });
});

// Admin: Update Printer Status
app.patch('/api/admin/kiosks/:kioskId/printer-status', requireAdmin, async (req, res) => {
  const { printerStatus, printerErrorMessage = '' } = req.body || {};
  const allowed = new Set(['online', 'offline', 'paper_jam', 'error']);
  if (!allowed.has(printerStatus)) {
    return res.status(400).json({ error: 'Invalid printer status' });
  }

  await collections().kiosks.updateOne(
    { id: req.params.kioskId },
    { $set: { printer_status: printerStatus, printer_error_message: printerErrorMessage } }
  );

  await logAudit(
    req.admin.username,
    'PRINTER_STATUS_CHANGE',
    'kiosk',
    req.params.kioskId,
    `${printerStatus} ${printerErrorMessage}`.trim()
  );

  const kiosk = await collections().kiosks.findOne({ id: req.params.kioskId });
  emitKioskUpdate(kiosk);
  return res.json({ kiosk });
});

// Admin: Create Kiosk
app.post('/api/admin/kiosks', requireAdmin, async (req, res) => {
  const { name, location, printerName } = req.body || {};
  if (!name || !location || !printerName) {
    return res.status(400).json({ error: 'Name, location, and printerName are required.' });
  }
  const { kiosks } = collections();
  const count = await kiosks.countDocuments();
  const id = `kiosk-${count + 1}`;
  await kiosks.insertOne({
    id,
    name,
    location,
    printer_name: printerName,
    printer_status: 'online',
    printer_error_message: '',
    is_active: 1,
    created_at: nowIso(),
  });

  await logAudit(req.admin.username, 'CREATE_KIOSK', 'kiosk', id, name);
  const kiosk = await kiosks.findOne({ id });
  return res.status(201).json({ kiosk });
});

// Admin: Get / Update Print Approval Mode (manual | automatic)
app.get('/api/admin/settings', requireAdmin, async (_req, res) => {
  res.json({
    printApprovalMode: await getPrintApprovalMode(),
    pricing: await getPricing(),
  });
});

app.patch('/api/admin/pricing', requireAdmin, async (req, res) => {
  const { bw, color } = req.body || {};
  const nextPricing = {
    bw: {
      a4: Number(bw?.a4),
      a3: Number(bw?.a3),
    },
    color: {
      a4: Number(color?.a4),
      a3: Number(color?.a3),
    },
  };
  const values = [nextPricing.bw.a4, nextPricing.bw.a3, nextPricing.color.a4, nextPricing.color.a3];
  if (values.some((v) => !Number.isFinite(v) || v <= 0 || v > 1000)) {
    return res.status(400).json({ error: 'All prices must be valid numbers between ₹1 and ₹1000.' });
  }
  await collections().settings.updateOne(
    { key: 'pricing' },
    { $set: { key: 'pricing', value: nextPricing, updated_at: nowIso() } },
    { upsert: true }
  );
  await logAudit(
    req.admin.username,
    'UPDATE_PRICING',
    'settings',
    'pricing',
    `B&W A4:₹${nextPricing.bw.a4} A3:₹${nextPricing.bw.a3}, Color A4:₹${nextPricing.color.a4} A3:₹${nextPricing.color.a3}`
  );
  emitSettingsUpdate({ pricing: nextPricing });
  return res.json({ pricing: nextPricing });
});

// Admin: Persistent date-based notes (stored in MongoDB)
app.get('/api/admin/notes', requireAdmin, async (_req, res) => {
  const row = await collections().settings.findOne({ key: 'admin_notes' });
  const notes = Array.isArray(row?.value) ? row.value : [];
  return res.json({ notes });
});

app.post('/api/admin/notes', requireAdmin, async (req, res) => {
  const text = String(req.body?.text || '').trim();
  const date = String(req.body?.date || '').trim();
  if (!text) return res.status(400).json({ error: 'Note text is required.' });

  const row = await collections().settings.findOne({ key: 'admin_notes' });
  const existing = Array.isArray(row?.value) ? row.value : [];
  const next = [
    {
      id: String(Date.now()),
      date,
      text,
      createdAt: new Date().toLocaleString('en-IN'),
    },
    ...existing,
  ];
  await collections().settings.updateOne(
    { key: 'admin_notes' },
    { $set: { key: 'admin_notes', value: next, updated_at: nowIso() } },
    { upsert: true }
  );
  return res.status(201).json({ notes: next });
});

app.delete('/api/admin/notes/:id', requireAdmin, async (req, res) => {
  const row = await collections().settings.findOne({ key: 'admin_notes' });
  const existing = Array.isArray(row?.value) ? row.value : [];
  const next = existing.filter((n) => String(n.id) !== String(req.params.id));
  await collections().settings.updateOne(
    { key: 'admin_notes' },
    { $set: { key: 'admin_notes', value: next, updated_at: nowIso() } },
    { upsert: true }
  );
  return res.json({ notes: next });
});

app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
  const mode = req.body?.printApprovalMode;
  if (mode !== 'manual' && mode !== 'automatic') {
    return res.status(400).json({ error: 'printApprovalMode must be "manual" or "automatic".' });
  }
  await collections().settings.updateOne(
    { key: 'print_approval_mode' },
    { $set: { key: 'print_approval_mode', value: mode, updated_at: nowIso() } },
    { upsert: true }
  );
  await logAudit(req.admin.username, 'UPDATE_APPROVAL_MODE', 'settings', 'print_approval_mode', `Set to ${mode}`);
  emitSettingsUpdate({ printApprovalMode: mode });
  return res.json({ printApprovalMode: mode });
});

// Admin: Approve paid order & start printing
app.post('/api/admin/orders/:orderNumber/approve-print', requireAdmin, async (req, res) => {
  const { orders } = collections();
  const order = await orders.findOne({ order_number: req.params.orderNumber });
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.payment_status !== 'paid') {
    return res.status(400).json({ error: 'Order payment is not verified yet.' });
  }

  await logAudit(
    req.admin.username,
    'ADMIN_APPROVED_PRINT',
    'order',
    order.order_number,
    'Admin approved paid order for printing'
  );
  await dispatchToPrinter(order.order_number, req.admin.username);
  const updated = await orders.findOne({ order_number: order.order_number });
  return res.json({ order: updated });
});

// Admin: Audit Logs
app.get('/api/admin/audit-logs', requireAdmin, async (_req, res) => {
  const logs = await collections().auditLogs.find().sort({ created_at: -1, _id: -1 }).limit(100).toArray();
  res.json({ logs });
});

// Admin: Detect OS printers available on the host machine
app.get('/api/admin/system-printers', requireAdmin, async (_req, res) => {
  const mode = getPrinterMode();
  if (mode === 'remote_worker') {
    const row = await collections().settings.findOne({ key: 'worker_printers' });
    const printers = Array.isArray(row?.value) ? row.value : [];
    return res.json({ printers, printerMode: mode, machineName: row?.machine_name || '' });
  }
  const printers = await listAvailableSystemPrinters();
  return res.json({ printers, printerMode: mode });
});

// Admin: Switch printer mode between demo, local_os, and remote_worker
app.post('/api/admin/printer-mode', requireAdmin, async (req, res) => {
  const mode = req.body?.mode;
  if (mode !== 'demo' && mode !== 'local_os' && mode !== 'remote_worker') {
    return res.status(400).json({ error: 'Mode must be demo, local_os, or remote_worker.' });
  }
  const updated = setPrinterMode(mode);
  await logAudit(req.admin.username, 'PRINTER_MODE_CHANGE', 'system', 'printer_mode', updated);
  return res.json({ printerMode: updated });
});

// Admin: Bind a kiosk to an OS printer name
app.patch('/api/admin/kiosks/:kioskId/printer-name', requireAdmin, async (req, res) => {
  const printerName = String(req.body?.printerName || '').trim();
  if (!printerName) {
    return res.status(400).json({ error: 'printerName is required.' });
  }
  await collections().kiosks.updateOne({ id: req.params.kioskId }, { $set: { printer_name: printerName } });
  await logAudit(req.admin.username, 'BIND_OS_PRINTER', 'kiosk', req.params.kioskId, printerName);
  const kiosk = await collections().kiosks.findOne({ id: req.params.kioskId });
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

// Admin: Direct print kiosk QR wall poster to its bound printer
app.post('/api/admin/kiosks/:kioskId/print-poster', requireAdmin, async (req, res) => {
  try {
    const kiosk = await collections().kiosks.findOne({ id: req.params.kioskId });
    if (!kiosk) return res.status(404).json({ error: 'Kiosk not found' });
    const kioskUrl = String(req.body?.kioskUrl || `${config.frontendUrl}/kiosk/${kiosk.id}`);
    const result = await printPosterToKiosk(kiosk, kioskUrl, req.admin.username, req.body?.imageDataUrl);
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

if (require.main === module) {
  initDb()
    .then(() => {
      startCleanupScheduler();
      startPrinterHealthCheck();
      httpServer.listen(config.port, () => {
        console.log(`[Backend] CSC Print Kiosk API + Socket.IO running on http://localhost:${config.port}`);
        console.log(`[Backend] Payment mode: ${config.paymentMode} | Printer mode: ${config.printerMode}`);
      });
    })
    .catch((err) => {
      console.error('[Backend] Failed to initialize MongoDB:', err);
      process.exit(1);
    });
}

module.exports = app;
