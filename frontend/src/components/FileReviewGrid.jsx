import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Maximize2, Minus, Plus, Trash2, X } from 'lucide-react';
import { renderPdfThumbnails, rebuildPdfWithPages } from '../utils/pdfEditor';

/**
 * Expands image files by their per-image copy counts while keeping PDFs as-is.
 */
export function expandFilesWithCopies(files, imageCopies = {}) {
  const expanded = [];
  files.forEach((file, idx) => {
    if (file.type?.startsWith('image/')) {
      const count = Math.max(1, Number(imageCopies[idx]) || 1);
      for (let c = 0; c < count; c += 1) {
        expanded.push(file);
      }
    } else {
      expanded.push(file);
    }
  });
  return expanded;
}

function PdfFullScreenViewer({ file, open, onClose, pageCopies = {}, onChangePageCopies, onDeletePage, busy }) {
  const [fullPages, setFullPages] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open || !file) return undefined;
    let cancelled = false;
    setLoading(true);
    renderPdfThumbnails(file, 900)
      .then((rendered) => {
        if (!cancelled) setFullPages(rendered);
      })
      .catch(() => {
        if (!cancelled) setFullPages([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, file]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs flex flex-col"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-900 border-b border-slate-800 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <FileText className="w-5 h-5 text-red-400 shrink-0" />
          <span className="font-bold text-sm sm:text-base truncate">{file.name}</span>
          {!loading && (
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shrink-0">
              {fullPages.length} {fullPages.length === 1 ? 'page' : 'pages'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-white cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
          <span>Done</span>
        </button>
      </div>

      {/* Vertically Scrollable Pages */}
      <div
        className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-300">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
            <span className="text-sm font-medium">Rendering PDF pages...</span>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5">
            {fullPages.map((pg, idx) => {
              const qty = Math.max(1, Number(pageCopies[pg.pageNumber]) || 1);
              return (
                <div
                  key={`full-${pg.pageNumber}-${idx}`}
                  className="bg-white rounded-2xl shadow-xl overflow-hidden border border-slate-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-100 border-b border-slate-200">
                    <span className="text-xs sm:text-sm font-bold text-slate-800">
                      Page {idx + 1} of {fullPages.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-1.5 py-0.5">
                        <button
                          type="button"
                          disabled={qty <= 1}
                          onClick={() => onChangePageCopies?.(pg.pageNumber, qty - 1)}
                          className="w-6 h-6 rounded hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer disabled:opacity-40"
                          aria-label="Decrease page copies"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-bold text-slate-800 px-1">
                          {qty} {qty === 1 ? 'copy' : 'copies'}
                        </span>
                        <button
                          type="button"
                          disabled={qty >= 50}
                          onClick={() => onChangePageCopies?.(pg.pageNumber, qty + 1)}
                          className="w-6 h-6 rounded hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer disabled:opacity-40"
                          aria-label="Increase page copies"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDeletePage(pg.pageNumber)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold cursor-pointer disabled:opacity-50 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Page</span>
                      </button>
                    </div>
                  </div>
                  <div className="p-2 sm:p-4 bg-slate-50 flex justify-center">
                    <img
                      src={pg.dataUrl}
                      alt={`Page ${idx + 1}`}
                      className="w-full max-w-2xl h-auto rounded shadow-xs bg-white"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function PdfPagesPreview({ file, pageCopies = {}, onChangePageCopies, onRemovePdf, onUpdatePdf }) {
  const [pages, setPages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    renderPdfThumbnails(file)
      .then((rendered) => {
        if (!cancelled) setPages(rendered);
      })
      .catch(() => {
        if (!cancelled) setPages([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const handleDeletePage = async (pageNum) => {
    const remaining = pages.filter((p) => p.pageNumber !== pageNum);
    if (remaining.length === 0) {
      setViewerOpen(false);
      onRemovePdf();
      return;
    }
    setBusy(true);
    try {
      const updatedFile = await rebuildPdfWithPages(
        file,
        remaining.map((p) => p.pageNumber)
      );
      onUpdatePdf(updatedFile);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setViewerOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setViewerOpen(true);
          }
        }}
        className="rounded-xl border border-emerald-200 hover:border-emerald-400 bg-white p-3 space-y-2.5 cursor-pointer transition"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-red-500 shrink-0" />
            <span className="text-xs font-bold text-slate-800 truncate">{file.name}</span>
            {!loading && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">
                {pages.length} {pages.length === 1 ? 'page' : 'pages'}
              </span>
            )}
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <Maximize2 className="w-3 h-3" /> Click to view & edit
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemovePdf();
            }}
            aria-label={`Remove ${file.name}`}
            className="w-6 h-6 rounded-full bg-slate-100 hover:bg-red-100 text-slate-600 hover:text-red-600 flex items-center justify-center cursor-pointer transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>Loading PDF pages...</span>
          </div>
        ) : pages.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {pages.map((pg, idx) => {
              const qty = Math.max(1, Number(pageCopies[pg.pageNumber]) || 1);
              return (
                <div
                  key={`${pg.pageNumber}-${idx}`}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex flex-col items-center gap-1.5"
                >
                  <div className="relative w-full aspect-[3/4] bg-white rounded-lg border border-slate-200 overflow-hidden flex items-center justify-center">
                    <img
                      src={pg.dataUrl}
                      alt={`Page ${idx + 1}`}
                      className="w-full h-full object-contain"
                    />
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-bold">
                      P{idx + 1}
                    </span>
                  </div>

                  {/* Per-page + / - copy controls */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="w-full flex items-center justify-between gap-1 bg-white rounded-lg border border-slate-200 px-1 py-0.5"
                  >
                    <button
                      type="button"
                      aria-label="Decrease page copies"
                      disabled={qty <= 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangePageCopies?.(pg.pageNumber, qty - 1);
                      }}
                      className="w-6 h-6 rounded bg-slate-50 border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer touch-manipulation disabled:opacity-40"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-[11px] font-bold text-slate-800">
                      {qty} {qty === 1 ? 'copy' : 'copies'}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase page copies"
                      disabled={qty >= 50}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangePageCopies?.(pg.pageNumber, qty + 1);
                      }}
                      className="w-6 h-6 rounded bg-slate-50 border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer touch-manipulation disabled:opacity-40"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeletePage(pg.pageNumber);
                    }}
                    className="w-full py-1 px-2 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-500 py-2">PDF preview unavailable</div>
        )}
      </div>

      <PdfFullScreenViewer
        file={file}
        open={viewerOpen}
        onClose={() => setViewerOpen(false)}
        pageCopies={pageCopies}
        onChangePageCopies={onChangePageCopies}
        onDeletePage={handleDeletePage}
        busy={busy}
      />
    </>
  );
}

function ImageThumb({ file, qty, onChangeQty, onRemove }) {
  const [url, setUrl] = useState('');

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <div className="rounded-xl border border-emerald-200 bg-white p-1.5 flex flex-col gap-1.5">
      <div className="relative rounded-lg overflow-hidden aspect-square bg-slate-50 flex items-center justify-center">
        {url && (
          <img
            src={url}
            alt={file.name}
            className="w-full h-full object-cover"
          />
        )}
        <button
          type="button"
          aria-label={`Remove ${file.name}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove();
          }}
          className="absolute top-1 right-1 z-10 w-7 h-7 rounded-full bg-slate-900/85 active:bg-red-600 hover:bg-red-600 text-white flex items-center justify-center shadow cursor-pointer touch-manipulation transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Per-image + / - copy quantity controls */}
      <div className="flex items-center justify-between gap-1 bg-slate-50 rounded-lg border border-slate-200 px-1.5 py-1">
        <button
          type="button"
          aria-label="Decrease copies"
          disabled={qty <= 1}
          onClick={() => onChangeQty(qty - 1)}
          className="w-7 h-7 rounded-md bg-white border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer touch-manipulation disabled:opacity-40"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="text-xs font-bold text-slate-800">
          {qty} {qty === 1 ? 'copy' : 'copies'}
        </span>
        <button
          type="button"
          aria-label="Increase copies"
          disabled={qty >= 50}
          onClick={() => onChangeQty(qty + 1)}
          className="w-7 h-7 rounded-md bg-white border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer touch-manipulation disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function FileReviewGrid({
  files,
  imageCopies,
  pdfPageCopies = {},
  onChangeImageCopies,
  onChangePdfPageCopies,
  onRemoveFile,
  onUpdateFile,
}) {
  const imageEntries = files
    .map((f, idx) => ({ file: f, idx }))
    .filter((entry) => entry.file.type?.startsWith('image/'));

  const pdfEntries = files
    .map((f, idx) => ({ file: f, idx }))
    .filter((entry) => entry.file.type === 'application/pdf');

  return (
    <div className="space-y-3">
      {imageEntries.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {imageEntries.map(({ file, idx }) => (
            <ImageThumb
              key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
              file={file}
              qty={Math.max(1, Number(imageCopies[idx]) || 1)}
              onChangeQty={(q) => onChangeImageCopies(idx, q)}
              onRemove={() => onRemoveFile(idx)}
            />
          ))}
        </div>
      )}

      {pdfEntries.map(({ file, idx }) => (
        <PdfPagesPreview
          key={`${file.name}-${idx}-${file.size}`}
          file={file}
          pageCopies={pdfPageCopies[idx] || {}}
          onChangePageCopies={(pageNum, qty) => onChangePdfPageCopies?.(idx, pageNum, qty)}
          onRemovePdf={() => onRemoveFile(idx)}
          onUpdatePdf={(newFile) => onUpdateFile(idx, newFile)}
        />
      ))}
    </div>
  );
}
