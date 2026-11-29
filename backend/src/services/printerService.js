const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const config = require('../config');
const { db, logAudit } = require('../db');
const { getSafeUploadPath } = require('./fileService');
const { emitOrderUpdate } = require('../socket');

const execFileAsync = promisify(execFile);
const activePrintTimers = new Map();
let runtimePrinterMode = config.printerMode;

function getPrinterMode() {
  return runtimePrinterMode;
}

function setPrinterMode(mode) {
  if (mode === 'demo' || mode === 'local_os' || mode === 'local_bridge') {
    runtimePrinterMode = mode;
  }
  return runtimePrinterMode;
}

/**
 * Lists printers installed on the host OS (Windows Get-Printer).
 */
async function listAvailableSystemPrinters() {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-Printer | Select-Object Name, PrinterStatus, DriverName, PortName | ConvertTo-Json -Compress',
      ],
      { timeout: 5000 }
    );
    const trimmed = (stdout || '').trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((p) => ({
      name: p.Name,
      statusCode: p.PrinterStatus,
      statusLabel: p.PrinterStatus === 0 || p.PrinterStatus === 'Normal' ? 'Normal' : String(p.PrinterStatus),
      isNormal: p.PrinterStatus === 0 || p.PrinterStatus === 'Normal',
      driverName: p.DriverName || '',
      portName: p.PortName || '',
    }));
  } catch {
    return [];
  }
}

/**
 * Checks whether a kiosk's printer is online and available before accepting payment or printing.
 */
async function checkPrinterAvailability(kioskId) {
  const kiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(kioskId);
  if (!kiosk || !kiosk.is_active) {
    return { available: false, status: 'offline', reason: 'Kiosk not found or inactive.' };
  }

  if (kiosk.printer_status !== 'online') {
    const reason =
      kiosk.printer_status === 'paper_jam'
        ? 'Printer paper jam detected. Operator assistance required.'
        : kiosk.printer_status === 'offline'
        ? 'Printer is offline.'
        : kiosk.printer_error_message || 'Printer error.';
    return { available: false, status: kiosk.printer_status, reason, kiosk };
  }

  if (runtimePrinterMode === 'local_os') {
    const sysPrinters = await listAvailableSystemPrinters();
    const match = sysPrinters.find(
      (p) => p.name.toLowerCase() === String(kiosk.printer_name || '').toLowerCase()
    );
    if (!match) {
      return {
        available: false,
        status: 'offline',
        reason: `OS printer "${kiosk.printer_name}" is not connected or installed on this computer.`,
        kiosk,
      };
    }
    if (!match.isNormal) {
      return {
        available: false,
        status: 'error',
        reason: `OS printer "${match.name}" status is ${match.statusLabel}.`,
        kiosk,
      };
    }
  }

  if (runtimePrinterMode === 'local_bridge') {
    try {
      const resp = await fetch(`${config.printBridgeUrl}/api/health`, {
        headers: { 'X-Bridge-Secret': config.printBridgeSecret },
      });
      if (!resp.ok) {
        return {
          available: false,
          status: 'offline',
          reason: `Local print bridge returned HTTP ${resp.status}.`,
          kiosk,
        };
      }
    } catch (err) {
      return {
        available: false,
        status: 'offline',
        reason: `Local print bridge unreachable: ${err.message}`,
        kiosk,
      };
    }
  }

  return {
    available: true,
    status: 'online',
    mode: runtimePrinterMode,
    kiosk,
  };
}

/**
 * Verifies printer availability, then dispatches a paid order to the printer.
 */
async function dispatchToPrinter(orderNumber, actor = 'system') {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber);
  if (!order) throw new Error('Order not found');

  if (order.payment_status !== 'paid') {
    throw new Error('Cannot print an unpaid order. Payment or cash confirmation required.');
  }

  // Always check printer availability right before printing
  const availability = await checkPrinterAvailability(order.kiosk_id);
  if (!availability.available) {
    db.prepare(
      `UPDATE orders SET status = 'Failed', failure_reason = ?, updated_at = datetime('now') WHERE order_number = ?`
    ).run(availability.reason, orderNumber);
    logAudit(actor, 'PRINT_FAILED', 'order', orderNumber, availability.reason);
    return { dispatched: false, status: 'Failed', reason: availability.reason };
  }

  const kiosk = availability.kiosk;

  db.prepare(
    `UPDATE orders SET status = 'Printing', failure_reason = '', updated_at = datetime('now') WHERE order_number = ?`
  ).run(orderNumber);
  logAudit(actor, 'PRINT_STARTED', 'order', orderNumber, `Mode: ${runtimePrinterMode}, Kiosk: ${kiosk.id}`);
  emitOrderUpdate(db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber));

  if (runtimePrinterMode === 'local_os' && process.platform === 'win32') {
    try {
      const filePath = getSafeUploadPath(order.stored_filename);
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Start-Process -FilePath '${filePath.replace(/'/g, "''")}' -Verb PrintTo -ArgumentList '${kiosk.printer_name.replace(/'/g, "''")}' -WindowStyle Hidden`,
        ],
        { timeout: 15000 }
      );
      const retentionMins = config.documentRetentionMinutes;
      db.prepare(
        `UPDATE orders
         SET status = 'Ready',
             printed_at = datetime('now'),
             file_delete_after = datetime('now', '+' || ? || ' minutes'),
             updated_at = datetime('now')
         WHERE order_number = ?`
      ).run(String(retentionMins), orderNumber);
      logAudit('printer_os', 'PRINT_COMPLETED', 'order', orderNumber, `Sent to ${kiosk.printer_name}`);
      emitOrderUpdate(db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber));
      return { dispatched: true, mode: 'local_os', status: 'Ready' };
    } catch (err) {
      db.prepare(
        `UPDATE orders SET status = 'Failed', failure_reason = ?, updated_at = datetime('now') WHERE order_number = ?`
      ).run(`OS print error: ${err.message}`, orderNumber);
      logAudit(actor, 'PRINT_FAILED', 'order', orderNumber, err.message);
      emitOrderUpdate(db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber));
      return { dispatched: false, status: 'Failed', reason: err.message };
    }
  }

  if (runtimePrinterMode === 'local_bridge') {
    try {
      const resp = await fetch(`${config.printBridgeUrl}/api/print`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bridge-Secret': config.printBridgeSecret,
        },
        body: JSON.stringify({
          orderNumber: order.order_number,
          kioskId: order.kiosk_id,
          printerName: kiosk.printer_name,
          filePath: getSafeUploadPath(order.stored_filename),
          colorMode: order.color_mode,
          paperSize: order.paper_size,
          sides: order.sides,
          copies: order.copies,
        }),
      });
      if (!resp.ok) {
        throw new Error(`Local print bridge returned ${resp.status}`);
      }
      return { dispatched: true, mode: 'local_bridge', status: 'Printing' };
    } catch (err) {
      db.prepare(
        `UPDATE orders SET status = 'Failed', failure_reason = ?, updated_at = datetime('now') WHERE order_number = ?`
      ).run(`Print bridge error: ${err.message}`, orderNumber);
      logAudit(actor, 'PRINT_BRIDGE_ERROR', 'order', orderNumber, err.message);
      return { dispatched: false, status: 'Failed', reason: err.message };
    }
  }

  // Demo mode: simulate printing
  if (activePrintTimers.has(orderNumber)) {
    clearTimeout(activePrintTimers.get(orderNumber));
  }
  const simMs = Math.min(8000, Math.max(3500, order.estimated_seconds * 250));
  const timer = setTimeout(() => {
    activePrintTimers.delete(orderNumber);
    const currentOrder = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber);
    const currentKiosk = db.prepare('SELECT * FROM kiosks WHERE id = ?').get(order.kiosk_id);
    if (!currentOrder || currentOrder.status !== 'Printing') return;

    if (currentKiosk && currentKiosk.printer_status !== 'online') {
      const reason = `Printer interrupted (${currentKiosk.printer_status}).`;
      db.prepare(
        `UPDATE orders SET status = 'Failed', failure_reason = ?, updated_at = datetime('now') WHERE order_number = ?`
      ).run(reason, orderNumber);
      logAudit('printer_demo', 'PRINT_FAILED', 'order', orderNumber, reason);
      emitOrderUpdate(db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber));
      return;
    }

    const retentionMins = config.documentRetentionMinutes;
    db.prepare(
      `UPDATE orders
       SET status = 'Ready',
           printed_at = datetime('now'),
           file_delete_after = datetime('now', '+' || ? || ' minutes'),
           updated_at = datetime('now')
       WHERE order_number = ?`
    ).run(String(retentionMins), orderNumber);

    logAudit('printer_demo', 'PRINT_COMPLETED', 'order', orderNumber, `Auto-delete scheduled in ${retentionMins}m`);
    emitOrderUpdate(db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber));
  }, simMs);

  activePrintTimers.set(orderNumber, timer);
  return { dispatched: true, mode: 'demo', status: 'Printing' };
}

/**
 * Sends a direct test page to an OS-installed printer for testing.
 */
async function sendTestPrintPage(printerName, actor = 'operator') {
  if (process.platform !== 'win32') {
    throw new Error('Direct OS test printing is currently supported on Windows.');
  }
  if (!printerName) {
    throw new Error('Printer name is required.');
  }

  const printers = await listAvailableSystemPrinters();
  const match = printers.find((p) => p.name.toLowerCase() === String(printerName).toLowerCase());
  if (!match) {
    throw new Error(`Printer "${printerName}" not found on this computer.`);
  }
  if (!match.isNormal) {
    throw new Error(`Printer "${match.name}" is not ready (status: ${match.statusLabel}).`);
  }

  const tmpFile = path.join(os.tmpdir(), `csc-test-print-${Date.now()}.txt`);
  const content = [
    '========================================',
    '   CSC SELF-SERVICE PRINTING CENTER',
    '         DIRECT PRINTER TEST PAGE',
    '========================================',
    `Printer : ${match.name}`,
    `Driver  : ${match.driverName}`,
    `Port    : ${match.portName}`,
    `Time    : ${new Date().toLocaleString('en-IN')}`,
    'Status  : Printer Connection OK',
    '========================================',
  ].join('\r\n');

  fs.writeFileSync(tmpFile, content, 'utf8');
  try {
    const isPortPrompt = String(match.portName || '').toUpperCase().startsWith('PORTPROMPT');
    if (isPortPrompt) {
      const outDir = path.resolve(config.uploadDir, '../test-prints');
      fs.mkdirSync(outDir, { recursive: true });
      const outPdf = path.join(outDir, `test-print-${Date.now()}.pdf`);
      const psScript = `
        Add-Type -AssemblyName System.Drawing
        $doc = New-Object System.Drawing.Printing.PrintDocument
        $doc.PrinterSettings.PrinterName = '${match.name.replace(/'/g, "''")}'
        $doc.PrinterSettings.PrintToFile = $true
        $doc.PrinterSettings.PrintFileName = '${outPdf.replace(/'/g, "''")}'
        $text = Get-Content -Raw '${tmpFile.replace(/'/g, "''")}'
        $doc.add_PrintPage({
          param($sender, $e)
          $font = New-Object System.Drawing.Font('Consolas', 12)
          $e.Graphics.DrawString($text, $font, [System.Drawing.Brushes]::Black, 40, 40)
        })
        $doc.Print()
      `;
      await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 15000 });
      logAudit(actor, 'TEST_PRINT', 'printer', match.name, `Saved PDF to ${outPdf}`);
      return {
        ok: true,
        printerName: match.name,
        outputFile: outPdf,
        message: `Direct print completed via "${match.name}". Saved to ${outPdf}`,
      };
    }

    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Get-Content -Raw '${tmpFile.replace(/'/g, "''")}' | Out-Printer -Name '${match.name.replace(/'/g, "''")}'`,
      ],
      { timeout: 15000 }
    );
    logAudit(actor, 'TEST_PRINT', 'printer', match.name, 'Direct OS test page sent');
    return { ok: true, printerName: match.name, message: `Direct test page printed to "${match.name}".` };
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

module.exports = {
  listAvailableSystemPrinters,
  checkPrinterAvailability,
  dispatchToPrinter,
  sendTestPrintPage,
  getPrinterMode,
  setPrinterMode,
};
