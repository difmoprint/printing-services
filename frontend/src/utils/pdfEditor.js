import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Renders each page of a PDF File as a lightweight PNG thumbnail data URL.
 */
export async function renderPdfThumbnails(file, maxWidth = 180) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages = [];

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const scale = Math.min(1.5, maxWidth / viewport.width);
    const scaled = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(scaled.width));
    canvas.height = Math.max(1, Math.round(scaled.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: scaled }).promise;
    pages.push({
      pageNumber: i,
      dataUrl: canvas.toDataURL('image/png'),
    });
  }

  return pages;
}

/**
 * Rebuilds a PDF File keeping only the specified 1-based page numbers in order.
 */
export async function rebuildPdfWithPages(file, keptPageNumbers) {
  const buffer = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const indices = keptPageNumbers
    .map((n) => n - 1)
    .filter((idx) => idx >= 0 && idx < srcDoc.getPageCount());

  const copied = await outDoc.copyPages(srcDoc, indices);
  copied.forEach((p) => outDoc.addPage(p));
  const outBytes = await outDoc.save();
  return new File([outBytes], file.name, { type: 'application/pdf' });
}
