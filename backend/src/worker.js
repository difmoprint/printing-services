const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');
const { initDb, collections, logAudit, nowIso } = require('./db');
const {
  listAvailableSystemPrinters,
  printFileToLocalOsPrinter,
} = require('./services/printerService');
const { getSafeUploadPath } = require('./services/fileService');

const MACHINE_NAME = os.hostname();
let isProcessingJob = false;

async function syncPrinterHeartbeat() {
  try {
    const { kiosks } = collections();
    const [allKiosks, sysPrinters] = await Promise.all([
      kiosks.find({ is_active: 1 }).toArray(),
      listAvailableSystemPrinters(),
    ]);

    const now = nowIso();
    for (const kiosk of allKiosks) {
      const match = sysPrinters.find(
        (p) => p.name.toLowerCase() === String(kiosk.printer_name || '').toLowerCase()
      );

      let newStatus = 'offline';
      let errorMsg = '';
      if (!match) {
        newStatus = 'offline';
        errorMsg = `Printer "${kiosk.printer_name}" is not connected to ${MACHINE_NAME}.`;
      } else if (!match.isNormal) {
        newStatus = 'error';
        errorMsg = `Printer "${match.name}" status: ${match.statusLabel}`;
      } else {
        newStatus = 'online';
        errorMsg = '';
      }

      await kiosks.updateOne(
        { id: kiosk.id },
        {
          $set: {
            printer_status: newStatus,
            printer_error_message: errorMsg,
            machine_last_seen_at: now,
            machine_name: MACHINE_NAME,
          },
        }
      );

      if (kiosk.printer_status !== newStatus) {
        console.log(`[Worker] Kiosk ${kiosk.id} (${kiosk.printer_name}) -> ${newStatus} ${errorMsg}`);
      }
    }
  } catch (err) {
    console.error('[Worker] Heartbeat error:', err.message);
  }
}

async function resolveOrderFileToTemp(order) {
  const ext = path.extname(order.stored_filename || order.original_filename || '') || '.pdf';
  const tmpPath = path.join(os.tmpdir(), `csc-worker-${order.order_number}-${Date.now()}${ext}`);

  const fileDoc = await collections().orderFiles.findOne({ order_number: order.order_number });
  if (fileDoc?.data) {
    const buf = Buffer.isBuffer(fileDoc.data)
      ? fileDoc.data
      : Buffer.from(fileDoc.data.buffer || fileDoc.data);
    fs.writeFileSync(tmpPath, buf);
    return { filePath: tmpPath, isTemp: true };
  }

  const localPath = getSafeUploadPath(order.stored_filename);
  if (fs.existsSync(localPath)) {
    return { filePath: localPath, isTemp: false };
  }

  throw new Error('Uploaded document binary not found in database or local storage.');
}

async function processPendingPrintJobs() {
  if (isProcessingJob) return;
  isProcessingJob = true;
  try {
    const { orders, kiosks } = collections();
    const staleBefore = new Date(Date.now() - 2 * 60 * 1000).toISOString();

    const claimed = await orders.findOneAndUpdate(
      {
        status: 'Printing',
        $or: [
          { worker_claimed_at: null },
          { worker_claimed_at: { $exists: false } },
          { worker_claimed_at: { $lt: staleBefore } },
        ],
      },
      { $set: { worker_claimed_at: nowIso() } },
      { sort: { updated_at: 1 }, returnDocument: 'after' }
    );

    const order = claimed?.value !== undefined ? claimed.value : claimed;
    if (!order) return;

    console.log(`[Worker] Claimed print job ${order.order_number} (${order.original_filename})`);
    let tempFile = null;

    try {
      const kiosk = await kiosks.findOne({ id: order.kiosk_id });
      if (!kiosk) throw new Error(`Kiosk ${order.kiosk_id} not found.`);

      const sysPrinters = await listAvailableSystemPrinters();
      const match = sysPrinters.find(
        (p) => p.name.toLowerCase() === String(kiosk.printer_name || '').toLowerCase()
      );
      if (!match || !match.isNormal) {
        throw new Error(
          !match
            ? `Printer "${kiosk.printer_name}" is not connected to ${MACHINE_NAME}.`
            : `Printer "${match.name}" is not ready (${match.statusLabel}).`
        );
      }

      const resolved = await resolveOrderFileToTemp(order);
      if (resolved.isTemp) tempFile = resolved.filePath;

      await printFileToLocalOsPrinter(resolved.filePath, kiosk, order);

      const now = nowIso();
      const deleteAfter = new Date(Date.now() + config.documentRetentionMinutes * 60 * 1000).toISOString();
      await orders.updateOne(
        { order_number: order.order_number },
        {
          $set: {
            status: 'Ready',
            printed_at: now,
            file_delete_after: deleteAfter,
            updated_at: now,
          },
        }
      );
      await logAudit('print_worker', 'PRINT_COMPLETED', 'order', order.order_number, `Printed on ${kiosk.printer_name} (${MACHINE_NAME})`);
      console.log(`[Worker] Completed ${order.order_number} on ${kiosk.printer_name}`);
    } catch (err) {
      await orders.updateOne(
        { order_number: order.order_number },
        {
          $set: {
            status: 'Failed',
            failure_reason: err.message,
            updated_at: nowIso(),
          },
        }
      );
      await logAudit('print_worker', 'PRINT_FAILED', 'order', order.order_number, err.message);
      console.error(`[Worker] Failed ${order.order_number}:`, err.message);
    } finally {
      if (tempFile && fs.existsSync(tempFile)) {
        try {
          fs.unlinkSync(tempFile);
        } catch {}
      }
    }
  } catch (err) {
    console.error('[Worker] Job loop error:', err.message);
  } finally {
    isProcessingJob = false;
  }
}

async function main() {
  await initDb();
  console.log(`[Worker] CSC Local Print Agent started on ${MACHINE_NAME}`);
  await syncPrinterHeartbeat();
  setInterval(syncPrinterHeartbeat, 5000);
  setInterval(processPendingPrintJobs, 2000);
}

main().catch((err) => {
  console.error('[Worker] Fatal startup error:', err);
  process.exit(1);
});
