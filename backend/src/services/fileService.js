const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const config = require('../config');

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

function detectFileTypeFromMagicBytes(buffer) {
  if (!buffer || buffer.length < 4) return null;
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return 'application/pdf';
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

async function inspectAndValidateUpload(filePath, originalName, reportedMime) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(reportedMime)) {
    throw new Error('Only PDF, JPG, and PNG files are allowed.');
  }

  const fileBuffer = fs.readFileSync(filePath);
  const detectedMime = detectFileTypeFromMagicBytes(fileBuffer);
  if (!detectedMime) {
    throw new Error('File content does not match a valid PDF, JPG, or PNG document.');
  }

  let pageCount = 1;
  if (detectedMime === 'application/pdf') {
    try {
      const pdfDoc = await PDFDocument.load(fileBuffer, { ignoreEncryption: true });
      pageCount = Math.max(1, pdfDoc.getPageCount());
    } catch {
      throw new Error('Unable to read PDF file. Please ensure it is not corrupted.');
    }
  }

  return {
    mimeType: detectedMime,
    pageCount,
    fileSizeBytes: fileBuffer.length,
  };
}

function getSafeUploadPath(storedFilename) {
  const base = path.basename(storedFilename);
  return path.join(config.uploadDir, base);
}

function deleteStoredFile(storedFilename) {
  if (!storedFilename) return false;
  const target = getSafeUploadPath(storedFilename);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
    return true;
  }
  return false;
}

module.exports = {
  inspectAndValidateUpload,
  getSafeUploadPath,
  deleteStoredFile,
};
