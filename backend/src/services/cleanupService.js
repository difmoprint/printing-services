const { collections, logAudit, nowIso } = require('../db');
const { deleteStoredFile } = require('./fileService');

async function runDocumentCleanup() {
  try {
    const now = nowIso();
    const expired = await collections()
      .orders.find(
        {
          file_deleted: 0,
          file_delete_after: { $ne: null, $lte: now },
        },
        { projection: { order_number: 1, stored_filename: 1 } }
      )
      .toArray();

    for (const row of expired) {
      try {
        deleteStoredFile(row.stored_filename);
        await collections().orderFiles.deleteOne({ order_number: row.order_number });
        await collections().orders.updateOne(
          { order_number: row.order_number },
          { $set: { file_deleted: 1, updated_at: nowIso() } }
        );
        await logAudit(
          'cleanup_job',
          'DOCUMENT_AUTO_DELETED',
          'order',
          row.order_number,
          'Retention period expired'
        );
      } catch (err) {
        console.error(`Cleanup error for ${row.order_number}:`, err.message);
      }
    }
  } catch (err) {
    console.error('Cleanup job error:', err.message);
  }
}

function startCleanupScheduler() {
  runDocumentCleanup();
  return setInterval(runDocumentCleanup, 60 * 1000);
}

module.exports = { runDocumentCleanup, startCleanupScheduler };
