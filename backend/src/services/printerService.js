const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const QRCode = require('qrcode');
const config = require('../config');
const { collections, logAudit, nowIso } = require('../db');
const { getSafeUploadPath } = require('./fileService');
const { emitOrderUpdate, emitKioskUpdate } = require('../socket');

const execFileAsync = promisify(execFile);
const activePrintTimers = new Map();
let runtimePrinterMode = config.printerMode;
let _healthCheckInterval = null;

const WORKER_HEARTBEAT_TTL_MS = 35000;

function isWorkerHeartbeatFresh(kiosk) {
  if (!kiosk?.machine_last_seen_at) return false;
  const ts = Date.parse(kiosk.machine_last_seen_at);
  return Number.isFinite(ts) && Date.now() - ts <= WORKER_HEARTBEAT_TTL_MS;
}

function applyLiveKioskStatus(kiosk) {
  if (!kiosk) return kiosk;
  if (runtimePrinterMode === 'remote_worker' && !isWorkerHeartbeatFresh(kiosk)) {
    return {
      ...kiosk,
      printer_status: 'offline',
      printer_error_message: 'Connected print machine is offline.',
    };
  }
  return kiosk;
}

function getPrinterMode() {
  return runtimePrinterMode;
}

function setPrinterMode(mode) {
  if (mode === 'demo' || mode === 'local_os' || mode === 'local_bridge' || mode === 'remote_worker') {
    runtimePrinterMode = mode;
    // Restart health check when mode changes
    startPrinterHealthCheck();
  }
  return runtimePrinterMode;
}

/**
 * Lists printers installed on the host OS (Windows Get-Printer or macOS/Linux CUPS lpstat).
 */
async function listAvailableSystemPrinters() {
  if (process.platform !== 'win32') {
    try {
      const [{ stdout: pOut }, { stdout: vOut }] = await Promise.all([
        execFileAsync('lpstat', ['-p'], { timeout: 5000 }),
        execFileAsync('lpstat', ['-v'], { timeout: 5000 }).catch(() => ({ stdout: '' })),
      ]);
      const deviceMap = new Map();
      for (const line of (vOut || '').split('\n')) {
        const m = line.match(/^device for ([^:]+):\s*(.+)$/);
        if (m) deviceMap.set(m[1].trim(), m[2].trim());
      }
      const printers = [];
      for (const line of (pOut || '').split('\n')) {
        const m = line.match(/^printer\s+(\S+)\s+(?:is\s+)?(.+?)(?:\.\s+enabled.*)?$/i);
        if (!m) continue;
        const name = m[1].trim();
        const statusRaw = m[2].trim();
        const isDisabled = /disabled/i.test(line);
        const isNormal = !isDisabled && /idle|printing/i.test(statusRaw);
        printers.push({
          name,
          statusCode: isNormal ? 0 : 1,
          statusLabel: isDisabled ? 'Disabled' : statusRaw,
          isNormal,
          driverName: 'CUPS',
          portName: deviceMap.get(name) || '',
        });
      }
      return printers;
    } catch {
      return [];
    }
  }
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-Printer | Select-Object Name, PrinterStatus, DriverName, PortName | ConvertTo-Json -Compress',
      ],
      { timeout: 15000 }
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
  const kiosk = await collections().kiosks.findOne({ id: kioskId });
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

  if (runtimePrinterMode === 'remote_worker') {
    if (!isWorkerHeartbeatFresh(kiosk)) {
      return {
        available: false,
        status: 'offline',
        reason: 'Connected print machine is offline. Please ensure the local print agent is running and printer is connected.',
        kiosk: applyLiveKioskStatus(kiosk),
      };
    }
  }

  return {
    available: true,
    status: runtimePrinterMode === 'demo' ? 'demo' : 'online',
    mode: runtimePrinterMode,
    kiosk,
  };
}

/**
 * Prints an image file directly to a Windows printer using .NET PrintDocument.
 */
async function printImageOnWindows(imagePath, printerName, copies = 1) {
  const safePath = imagePath.replace(/'/g, "''");
  const safePrinter = String(printerName || '').replace(/'/g, "''");
  const safeCopies = Math.max(1, Number(copies) || 1);
  const psScript = `
    Add-Type -AssemblyName System.Drawing
    $img = [System.Drawing.Image]::FromFile('${safePath}')
    $doc = New-Object System.Drawing.Printing.PrintDocument
    $doc.PrinterSettings.PrinterName = '${safePrinter}'
    $doc.PrinterSettings.Copies = ${safeCopies}
    $doc.DocumentName = '${path.basename(imagePath).replace(/'/g, "''")}'
    $doc.add_PrintPage({
      param($sender, $e)
      $bounds = $e.MarginBounds
      $ratio = [Math]::Min($bounds.Width / $img.Width, $bounds.Height / $img.Height)
      $w = [int]($img.Width * $ratio)
      $h = [int]($img.Height * $ratio)
      $x = $bounds.Left + [int](($bounds.Width - $w) / 2)
      $y = $bounds.Top + [int](($bounds.Height - $h) / 2)
      $e.Graphics.DrawImage($img, $x, $y, $w, $h)
      $e.HasMorePages = $false
    })
    $doc.Print()
    $img.Dispose()
    $doc.Dispose()
  `;
  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 30000 });
}

/**
 * Dispatches a PDF file to a Windows printer using SumatraPDF (-print-to -silent) if installed,
 * falling back to Adobe Acrobat (/t) or the shell PrintTo verb.
 */
async function printPdfOnWindows(pdfPath, printerName) {
  const sumatraPaths = [
    path.join(process.env.LOCALAPPDATA || '', 'SumatraPDF', 'SumatraPDF.exe'),
    'C:\\Program Files\\SumatraPDF\\SumatraPDF.exe',
    'C:\\Program Files (x86)\\SumatraPDF\\SumatraPDF.exe',
  ];
  const sumatraExe = sumatraPaths.find((p) => p && fs.existsSync(p));
  if (sumatraExe) {
    await execFileAsync(
      sumatraExe,
      ['-print-to', String(printerName || ''), '-silent', pdfPath],
      { timeout: 30000 }
    );
    return;
  }

  const safePath = pdfPath.replace(/'/g, "''");
  const safePrinter = String(printerName || '').replace(/'/g, "''");
  const acrobatPaths = [
    'C:\\Program Files\\Adobe\\Acrobat DC\\Acrobat\\Acrobat.exe',
    'C:\\Program Files (x86)\\Adobe\\Acrobat Reader DC\\Reader\\AcroRd32.exe',
  ];
  const acrobatExe = acrobatPaths.find((p) => fs.existsSync(p));

  if (acrobatExe) {
    const safeExe = acrobatExe.replace(/'/g, "''");
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Start-Process -FilePath '${safeExe}' -ArgumentList '/n', '/t', '${safePath}', '${safePrinter}' -WindowStyle Hidden`,
      ],
      { timeout: 15000 }
    );
    return;
  }

  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Start-Process -FilePath '${safePath}' -Verb PrintTo -ArgumentList '${safePrinter}' -WindowStyle Hidden`,
    ],
    { timeout: 15000 }
  );
}

/**
 * Sends a local file path directly to the kiosk's OS-installed printer.
 */
async function printFileToLocalOsPrinter(filePath, kiosk, order) {
  if (process.platform === 'win32') {
    const ext = path.extname(filePath || '').toLowerCase();
    const isImage = ['.png', '.jpg', '.jpeg', '.bmp', '.gif', '.tif', '.tiff'].includes(ext);
    const safePath = filePath.replace(/'/g, "''");
    const safePrinter = String(kiosk.printer_name || '').replace(/'/g, "''");
    const copies = Math.max(1, Number(order?.copies) || 1);

    if (isImage) {
      await printImageOnWindows(filePath, kiosk.printer_name, copies);
      return;
    }

    if (ext === '.pdf') {
      for (let i = 0; i < copies; i += 1) {
        await printPdfOnWindows(filePath, kiosk.printer_name);
      }
      return;
    }

    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Start-Process -FilePath '${safePath}' -Verb PrintTo -ArgumentList '${safePrinter}' -WindowStyle Hidden`,
      ],
      { timeout: 15000 }
    );
    return;
  }

  const foo2xqxBin = '/Users/rajesh/Documents/foo2zjs/foo2xqx';
  const isZjStreamPrinter =
    /m1136|p1102|m1005|m1212/i.test(kiosk.printer_name) && fs.existsSync(foo2xqxBin);

  if (isZjStreamPrinter) {
    let pdfPath = filePath;
    let tmpPdf = null;
    if (!/\.pdf$/i.test(filePath)) {
      tmpPdf = path.join(os.tmpdir(), `csc-img-${Date.now()}.pdf`);
      await execFileAsync('sips', ['-Z', '2400', '-s', 'format', 'pdf', filePath, '--out', tmpPdf], { timeout: 20000 });
      pdfPath = tmpPdf;
    }
    try {
      const xqxPath = path.join(os.tmpdir(), `csc-job-${Date.now()}.xqx`);
      const paper = String(order.paper_size || 'A4').toLowerCase() === 'a3' ? 'a3' : 'a4';
      const geom = paper === 'a3' ? '7016x9921' : '4960x7016';
      const paperCode = paper === 'a3' ? '8' : '9';
      const cmd = `gs -q -dBATCH -dSAFER -dQUIET -dNOPAUSE -sPAPERSIZE=${paper} -dFIXEDMEDIA -dPDFFitPage -r600x600 -sDEVICE=pbmraw -sOutputFile=- "${pdfPath}" | "${foo2xqxBin}" -r600x600 -g${geom} -p${paperCode} > "${xqxPath}" && lp -d "${kiosk.printer_name}" -o raw -n ${Number(order.copies || 1)} "${xqxPath}" && rm -f "${xqxPath}"`;
      await execFileAsync('/bin/sh', ['-c', cmd], { timeout: 60000 });
    } finally {
      if (tmpPdf && fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf);
    }
  } else {
    const lpArgs = ['-d', kiosk.printer_name, '-n', String(order.copies || 1)];
    if (order.paper_size) lpArgs.push('-o', `media=${order.paper_size}`);
    if (order.sides === 'double') lpArgs.push('-o', 'sides=two-sided-long-edge');
    if (order.color_mode === 'bw') lpArgs.push('-o', 'ColorModel=Gray');
    lpArgs.push(filePath);
    await execFileAsync('lp', lpArgs, { timeout: 15000 });
  }
}

/**
 * Verifies printer availability, then dispatches a paid order to the printer.
 */
async function dispatchToPrinter(orderNumber, actor = 'system') {
  const { orders, kiosks } = collections();
  const order = await orders.findOne({ order_number: orderNumber });
  if (!order) throw new Error('Order not found');

  if (order.payment_status !== 'paid') {
    throw new Error('Cannot print an unpaid order. Payment or cash confirmation required.');
  }

  // Always check printer availability right before printing
  const availability = await checkPrinterAvailability(order.kiosk_id);
  if (!availability.available) {
    await orders.updateOne(
      { order_number: orderNumber },
      { $set: { status: 'Failed', failure_reason: availability.reason, updated_at: nowIso() } }
    );
    await logAudit(actor, 'PRINT_FAILED', 'order', orderNumber, availability.reason);
    return { dispatched: false, status: 'Failed', reason: availability.reason };
  }

  const kiosk = availability.kiosk;

  await orders.updateOne(
    { order_number: orderNumber },
    { $set: { status: 'Printing', failure_reason: '', worker_claimed_at: null, updated_at: nowIso() } }
  );
  await logAudit(actor, 'PRINT_STARTED', 'order', orderNumber, `Mode: ${runtimePrinterMode}, Kiosk: ${kiosk.id}`);
  emitOrderUpdate(await orders.findOne({ order_number: orderNumber }));

  if (runtimePrinterMode === 'remote_worker') {
    // Live mode: stays in 'Printing' until the connected local print worker prints it and marks 'Ready'
    return { dispatched: true, mode: 'remote_worker', status: 'Printing' };
  }

  if (runtimePrinterMode === 'local_os') {
    try {
      const filePath = getSafeUploadPath(order.stored_filename);
      await printFileToLocalOsPrinter(filePath, kiosk, order);
      const retentionMins = config.documentRetentionMinutes;
      const now = nowIso();
      const deleteAfter = new Date(Date.now() + retentionMins * 60 * 1000).toISOString();
      await orders.updateOne(
        { order_number: orderNumber },
        {
          $set: {
            status: 'Ready',
            printed_at: now,
            file_delete_after: deleteAfter,
            updated_at: now,
          },
        }
      );
      await logAudit('printer_os', 'PRINT_COMPLETED', 'order', orderNumber, `Sent to ${kiosk.printer_name}`);
      emitOrderUpdate(await orders.findOne({ order_number: orderNumber }));
      return { dispatched: true, mode: 'local_os', status: 'Ready' };
    } catch (err) {
      await orders.updateOne(
        { order_number: orderNumber },
        { $set: { status: 'Failed', failure_reason: `OS print error: ${err.message}`, updated_at: nowIso() } }
      );
      await logAudit(actor, 'PRINT_FAILED', 'order', orderNumber, err.message);
      emitOrderUpdate(await orders.findOne({ order_number: orderNumber }));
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
      await orders.updateOne(
        { order_number: orderNumber },
        { $set: { status: 'Failed', failure_reason: `Print bridge error: ${err.message}`, updated_at: nowIso() } }
      );
      await logAudit(actor, 'PRINT_BRIDGE_ERROR', 'order', orderNumber, err.message);
      return { dispatched: false, status: 'Failed', reason: err.message };
    }
  }

  // Demo mode: simulate printing
  if (activePrintTimers.has(orderNumber)) {
    clearTimeout(activePrintTimers.get(orderNumber));
  }
  const simMs = Math.min(8000, Math.max(3500, order.estimated_seconds * 250));
  const timer = setTimeout(async () => {
    activePrintTimers.delete(orderNumber);
    try {
      const currentOrder = await orders.findOne({ order_number: orderNumber });
      const currentKiosk = await kiosks.findOne({ id: order.kiosk_id });
      if (!currentOrder || currentOrder.status !== 'Printing') return;

      if (currentKiosk && currentKiosk.printer_status !== 'online') {
        const reason = `Printer interrupted (${currentKiosk.printer_status}).`;
        await orders.updateOne(
          { order_number: orderNumber },
          { $set: { status: 'Failed', failure_reason: reason, updated_at: nowIso() } }
        );
        await logAudit('printer_demo', 'PRINT_FAILED', 'order', orderNumber, reason);
        emitOrderUpdate(await orders.findOne({ order_number: orderNumber }));
        return;
      }

      const retentionMins = config.documentRetentionMinutes;
      const now = nowIso();
      const deleteAfter = new Date(Date.now() + retentionMins * 60 * 1000).toISOString();
      await orders.updateOne(
        { order_number: orderNumber },
        {
          $set: {
            status: 'Ready',
            printed_at: now,
            file_delete_after: deleteAfter,
            updated_at: now,
          },
        }
      );

      await logAudit('printer_demo', 'PRINT_COMPLETED', 'order', orderNumber, `Auto-delete scheduled in ${retentionMins}m`);
      emitOrderUpdate(await orders.findOne({ order_number: orderNumber }));
    } catch (err) {
      console.error(`Demo print timer error for ${orderNumber}:`, err.message);
    }
  }, simMs);

  activePrintTimers.set(orderNumber, timer);
  return { dispatched: true, mode: 'demo', status: 'Printing' };
}

async function enqueueWorkerTaskAndWait({ type, printerName, kioskId = null, pdfBuffer = null, actor = 'operator' }, timeoutMs = 15000) {
  const { workerTasks } = collections();
  const taskId = `wt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await workerTasks.insertOne({
    id: taskId,
    type,
    printer_name: printerName,
    kiosk_id: kioskId,
    pdf_data: pdfBuffer || null,
    status: 'pending',
    error: '',
    actor,
    created_at: nowIso(),
    updated_at: nowIso(),
  });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
    const task = await workerTasks.findOne({ id: taskId });
    if (task?.status === 'done') {
      return { ok: true, printerName, message: `Sent to "${printerName}" via connected print machine.` };
    }
    if (task?.status === 'failed') {
      throw new Error(task.error || `Print failed on "${printerName}".`);
    }
  }
  return {
    ok: true,
    queued: true,
    printerName,
    message: `Queued to "${printerName}" on connected print machine.`,
  };
}

/**
 * Sends a direct test page to an OS-installed printer for testing.
 */
async function sendTestPrintPage(printerName, actor = 'operator') {
  if (!printerName) {
    throw new Error('Printer name is required.');
  }

  if (runtimePrinterMode === 'remote_worker') {
    const kiosks = await collections().kiosks.find({ is_active: 1 }).toArray();
    const matchKiosk = kiosks.find((k) => String(k.printer_name || '').toLowerCase() === String(printerName).toLowerCase());
    if (matchKiosk && !isWorkerHeartbeatFresh(matchKiosk)) {
      throw new Error('Connected print machine is offline. Start the local print agent first.');
    }
    const result = await enqueueWorkerTaskAndWait({ type: 'test_print', printerName, actor });
    await logAudit(actor, 'TEST_PRINT', 'printer', printerName, result.message);
    return result;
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
    if (process.platform !== 'win32') {
      const foo2xqxBin = '/Users/rajesh/Documents/foo2zjs/foo2xqx';
      if (/m1136|p1102|m1005|m1212/i.test(match.name) && fs.existsSync(foo2xqxBin)) {
        const psTest = [
          '%!PS',
          '/Helvetica-Bold findfont 24 scalefont setfont',
          '72 720 moveto (CSC SELF-SERVICE PRINTING CENTER) show',
          '/Helvetica findfont 14 scalefont setfont',
          `72 685 moveto (Printer: ${match.name}) show`,
          `72 665 moveto (Port: ${match.portName}) show`,
          `72 645 moveto (Time: ${new Date().toLocaleString('en-IN')}) show`,
          '72 625 moveto (Status: Printer Connection OK) show',
          'showpage',
        ].join('\n');
        const psFile = path.join(os.tmpdir(), `csc-test-print-${Date.now()}.ps`);
        fs.writeFileSync(psFile, psTest, 'utf8');
        try {
          const cmd = `gs -q -dBATCH -dSAFER -dQUIET -dNOPAUSE -sPAPERSIZE=a4 -r600x600 -sDEVICE=pbmraw -sOutputFile=- "${psFile}" | "${foo2xqxBin}" -r600x600 -g4960x7016 -p9 | lp -d "${match.name}" -o raw`;
          await execFileAsync('/bin/sh', ['-c', cmd], { timeout: 15000 });
        } finally {
          if (fs.existsSync(psFile)) fs.unlinkSync(psFile);
        }
      } else {
        await execFileAsync('lp', ['-d', match.name, tmpFile], { timeout: 15000 });
      }
      await logAudit(actor, 'TEST_PRINT', 'printer', match.name, 'Direct CUPS test page sent');
      return { ok: true, printerName: match.name, message: `Direct test page printed to "${match.name}".` };
    }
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
      await logAudit(actor, 'TEST_PRINT', 'printer', match.name, `Saved PDF to ${outPdf}`);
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
    await logAudit(actor, 'TEST_PRINT', 'printer', match.name, 'Direct OS test page sent');
    return { ok: true, printerName: match.name, message: `Direct test page printed to "${match.name}".` };
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

async function printPosterToKiosk(kiosk, kioskUrl, actor = 'operator', imageDataUrl = '') {
  if (!kiosk || !kiosk.printer_name) {
    throw new Error('Kiosk printer is not configured.');
  }
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4

  const dataMatch = typeof imageDataUrl === 'string'
    ? imageDataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i)
    : null;

  if (dataMatch) {
    const imgBuf = Buffer.from(dataMatch[2], 'base64');
    const embedded = dataMatch[1].toLowerCase() === 'png'
      ? await pdfDoc.embedPng(imgBuf)
      : await pdfDoc.embedJpg(imgBuf);
    const margin = 28;
    const maxW = 595.28 - margin * 2;
    const maxH = 841.89 - margin * 2;
    const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    page.drawImage(embedded, {
      x: (595.28 - drawW) / 2,
      y: (841.89 - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  } else {
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const qrPng = await QRCode.toBuffer(kioskUrl, { width: 420, margin: 2 });
    const qrImg = await pdfDoc.embedPng(qrPng);

    page.drawText('CSC SELF-SERVICE PRINTING CENTER', {
      x: 95,
      y: 770,
      size: 20,
      font: fontBold,
      color: rgb(0.05, 0.35, 0.22),
    });
    page.drawText(`${kiosk.name} (${kiosk.location})`, {
      x: 135,
      y: 742,
      size: 13,
      font: fontReg,
      color: rgb(0.2, 0.25, 0.3),
    });
    page.drawText('Scan QR to Upload & Print Instantly', {
      x: 155,
      y: 708,
      size: 15,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.1),
    });

    page.drawImage(qrImg, { x: 147, y: 370, width: 300, height: 300 });

    page.drawText(kioskUrl, {
      x: 80,
      y: 340,
      size: 10,
      font: fontReg,
      color: rgb(0.3, 0.35, 0.4),
    });
    page.drawText('1. Scan QR with phone camera   2. Upload PDF/JPG/PNG   3. Pay & Collect Print', {
      x: 75,
      y: 290,
      size: 11,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText('Rates: B&W Rs.2/page  |  Color Rs.10/page  |  Auto-deleted after printing', {
      x: 95,
      y: 255,
      size: 10,
      font: fontReg,
      color: rgb(0.3, 0.35, 0.4),
    });
  }

  const pdfBytes = await pdfDoc.save();

  if (runtimePrinterMode === 'remote_worker') {
    const availability = await checkPrinterAvailability(kiosk.id);
    if (!availability.available) {
      throw new Error(availability.reason || `Printer "${kiosk.printer_name}" is offline.`);
    }
    const result = await enqueueWorkerTaskAndWait({
      type: 'poster',
      printerName: kiosk.printer_name,
      kioskId: kiosk.id,
      pdfBuffer: Buffer.from(pdfBytes),
      actor,
    });
    await logAudit(actor, 'PRINT_POSTER', 'kiosk', kiosk.id, `Poster printed via worker on ${kiosk.printer_name}`);
    return result;
  }

  if (process.platform === 'win32') {
    if (dataMatch) {
      const ext = dataMatch[1].toLowerCase() === 'png' ? 'png' : 'jpg';
      const tmpImg = path.join(os.tmpdir(), `csc-poster-${kiosk.id}-${Date.now()}.${ext}`);
      fs.writeFileSync(tmpImg, Buffer.from(dataMatch[2], 'base64'));
      try {
        await printImageOnWindows(tmpImg, kiosk.printer_name, 1);
      } finally {
        if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg);
      }
    } else {
      const qrPng = await QRCode.toBuffer(kioskUrl, { width: 420, margin: 2 });
      const tmpQr = path.join(os.tmpdir(), `csc-qr-${kiosk.id}-${Date.now()}.png`);
      fs.writeFileSync(tmpQr, qrPng);
      const safeQr = tmpQr.replace(/'/g, "''");
      const safePrinter = String(kiosk.printer_name || '').replace(/'/g, "''");
      const safeKioskName = String(kiosk.name || '').toUpperCase().replace(/'/g, "''");
      const safeUrl = String(kioskUrl || '').replace(/'/g, "''");
      try {
        const psScript = `
          Add-Type -AssemblyName System.Drawing
          $qr = [System.Drawing.Image]::FromFile('${safeQr}')
          $doc = New-Object System.Drawing.Printing.PrintDocument
          $doc.PrinterSettings.PrinterName = '${safePrinter}'
          $doc.DocumentName = 'CSC Kiosk Poster'
          $doc.add_PrintPage({
            param($sender, $e)
            $g = $e.Graphics
            $b = $e.MarginBounds
            $sf = New-Object System.Drawing.StringFormat
            $sf.Alignment = [System.Drawing.StringAlignment]::Center
            $fTitle = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold)
            $fSub = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)
            $fBig = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold)
            $fReg = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Regular)
            $cx = $b.Left + ($b.Width / 2)
            $y = $b.Top + 30
            $g.DrawString('CSC SELF-SERVICE PRINTING CENTER', $fTitle, [System.Drawing.Brushes]::DarkGreen, $cx, $y, $sf)
            $y += 45
            $g.DrawString('${safeKioskName}', $fSub, [System.Drawing.Brushes]::Black, $cx, $y, $sf)
            $y += 50
            $g.DrawString('SCAN TO PRINT', $fBig, [System.Drawing.Brushes]::DarkGreen, $cx, $y, $sf)
            $y += 60
            $qrSize = 320
            $g.DrawImage($qr, [int]($cx - ($qrSize / 2)), [int]$y, $qrSize, $qrSize)
            $y += $qrSize + 25
            $g.DrawString('${safeUrl}', $fReg, [System.Drawing.Brushes]::DimGray, $cx, $y, $sf)
            $y += 35
            $g.DrawString('1. Scan QR with phone camera   2. Upload PDF/JPG/PNG   3. Pay & Collect Print', $fReg, [System.Drawing.Brushes]::Black, $cx, $y, $sf)
            $e.HasMorePages = $false
          })
          $doc.Print()
          $qr.Dispose()
          $doc.Dispose()
        `;
        await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 30000 });
      } finally {
        if (fs.existsSync(tmpQr)) fs.unlinkSync(tmpQr);
      }
    }
    await logAudit(actor, 'PRINT_POSTER', 'kiosk', kiosk.id, `Direct printed poster to ${kiosk.printer_name}`);
    return { ok: true, printerName: kiosk.printer_name, message: `Poster sent directly to "${kiosk.printer_name}".` };
  }

  const tmpPdf = path.join(os.tmpdir(), `csc-poster-${kiosk.id}-${Date.now()}.pdf`);
  fs.writeFileSync(tmpPdf, pdfBytes);

  try {
    if (process.platform === 'win32') {
      await printPdfOnWindows(tmpPdf, kiosk.printer_name);
    } else {
      const foo2xqxBin = '/Users/rajesh/Documents/foo2zjs/foo2xqx';
      if (/m1136|p1102|m1005|m1212/i.test(kiosk.printer_name) && fs.existsSync(foo2xqxBin)) {
        const cmd = `gs -q -dBATCH -dSAFER -dQUIET -dNOPAUSE -sPAPERSIZE=a4 -r600x600 -sDEVICE=pbmraw -sOutputFile=- "${tmpPdf}" | "${foo2xqxBin}" -r600x600 -g4960x7016 -p9 | lp -d "${kiosk.printer_name}" -o raw`;
        await execFileAsync('/bin/sh', ['-c', cmd], { timeout: 20000 });
      } else {
        await execFileAsync('lp', ['-d', kiosk.printer_name, tmpPdf], { timeout: 15000 });
      }
    }
    await logAudit(actor, 'PRINT_POSTER', 'kiosk', kiosk.id, `Direct printed poster to ${kiosk.printer_name}`);
    return { ok: true, printerName: kiosk.printer_name, message: `Poster sent directly to "${kiosk.printer_name}".` };
  } finally {
    // Allow asynchronous Windows print spooler/viewer enough time to read the file before cleanup
    setTimeout(() => {
      try {
        if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf);
      } catch {
        // ignore cleanup errors
      }
    }, 20000);
  }
}

/**
 * Periodically checks OS printer connectivity and auto-updates kiosk printer_status in DB.
 * Only runs in local_os mode — in demo mode kiosks keep their DB-stored status.
 */
async function runPrinterHealthCheck() {
  if (runtimePrinterMode !== 'local_os') return;
  try {
    const { kiosks } = collections();
    const allKiosks = await kiosks.find({}).toArray();
    const sysPrinters = await listAvailableSystemPrinters();
    if (sysPrinters.length === 0) return;

    for (const kiosk of allKiosks) {
      if (!kiosk.printer_name) continue;
      const match = sysPrinters.find(
        (p) => p.name.toLowerCase() === String(kiosk.printer_name).toLowerCase()
      );

      let newStatus = 'offline';
      let errorMsg = '';

      if (!match) {
        newStatus = 'offline';
        errorMsg = `Printer "${kiosk.printer_name}" not found on this machine.`;
      } else if (!match.isNormal) {
        newStatus = 'error';
        errorMsg = `Printer status: ${match.statusLabel}`;
      } else {
        newStatus = 'online';
        errorMsg = '';
      }

      // Only update if status actually changed
      if (kiosk.printer_status !== newStatus || kiosk.printer_error_message !== errorMsg) {
        await kiosks.updateOne(
          { id: kiosk.id },
          { $set: { printer_status: newStatus, printer_error_message: errorMsg } }
        );
        const updated = await kiosks.findOne({ id: kiosk.id });
        emitKioskUpdate(updated);
        console.log(`[HealthCheck] Kiosk ${kiosk.id} printer "${kiosk.printer_name}" → ${newStatus} ${errorMsg}`);
      }
    }
  } catch (err) {
    console.error('[HealthCheck] Printer health check failed:', err.message);
  }
}

/**
 * Starts the periodic printer health check (every 15 seconds in local_os mode).
 */
function startPrinterHealthCheck() {
  if (_healthCheckInterval) {
    clearInterval(_healthCheckInterval);
    _healthCheckInterval = null;
  }
  if (runtimePrinterMode === 'local_os') {
    // Run immediately once, then every 15s
    runPrinterHealthCheck();
    _healthCheckInterval = setInterval(runPrinterHealthCheck, 15000);
    console.log('[HealthCheck] Printer health check started (every 15s, local_os mode)');
  } else {
    console.log(`[HealthCheck] Printer health check disabled (mode: ${runtimePrinterMode})`);
  }
}

module.exports = {
  listAvailableSystemPrinters,
  checkPrinterAvailability,
  dispatchToPrinter,
  printFileToLocalOsPrinter,
  sendTestPrintPage,
  printPosterToKiosk,
  getPrinterMode,
  setPrinterMode,
  startPrinterHealthCheck,
  runPrinterHealthCheck,
  applyLiveKioskStatus,
  isWorkerHeartbeatFresh,
};
