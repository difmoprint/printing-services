const { db, logAudit } = require('../db');
const { deleteStoredFile } = require('./fileService');

function runDocumentCleanup() {
  const expired = db
    .prepare(
      `SELECT order_number, stored_filename
       FROM orders
       WHERE file_deleted = 0
         AND file_delete_after IS NOT NULL
         AND datetime(file_delete_after) <= datetime('now')`
    )
    .all();

  for (const row of expired) {
    try {
      deleteStoredFile(row.stored_filename);
      db.prepare(`UPDATE orders SET file_deleted = 1, updated_at = datetime('now') WHERE order_number = ?`).run(
        row.order_number
      );
      logAudit('cleanup_job', 'DOCUMENT_AUTO_DELETED', 'order', row.order_number, 'Retention period expired');
    } catch (err) {
      console.error(`Cleanup error for ${row.order_number}:`, err.message);
    }
  }
}

function startCleanupScheduler() {
  runDocumentCleanup();
  return setInterval(runDocumentCleanup, 60 * 1000);
}

module.exports = { runDocumentCleanup, startCleanupScheduler };
