import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  QrCode,
  CheckCircle2,
  Image as ImageIcon,
  FileText,
  Upload,
  AlertCircle,
  Loader2,
  X,
  CreditCard,
} from 'lucide-react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import PrinterStatusBadge from '../components/PrinterStatusBadge';
import IdCardModal from '../components/IdCardModal';
import FileReviewGrid, { expandFilesWithCopies } from '../components/FileReviewGrid';
import { rebuildPdfWithPages } from '../utils/pdfEditor';
import { PDFDocument } from 'pdf-lib';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png']);

export default function LandingPage({ systemInfo }) {
  const { t } = useLanguage();
  const pricing = systemInfo?.pricing || { bw: { a4: 5, a3: 5 }, color: { a4: 10, a3: 20 } };
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [kiosks, setKiosks] = useState([]);
  const [selectedKioskId, setSelectedKioskId] = useState('kiosk-1');
  const [selectedFiles, setSelectedFiles] = useState(() => location.state?.restoredFiles || []);
  const [imageCopies, setImageCopies] = useState(() => location.state?.restoredCopies || {});
  const [pdfPageCopies, setPdfPageCopies] = useState(() => location.state?.restoredPdfCopies || {});
  const [uploadError, setUploadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showIdModal, setShowIdModal] = useState(false);

  const imageInputRef = useRef(null);
  const pdfInputRef = useRef(null);

  useEffect(() => {
    const requestedKiosk = searchParams.get('kiosk');
    api.listKiosks().then((res) => {
      const list = res.kiosks || [];
      setKiosks(list);
      if (requestedKiosk && list.some((k) => k.id === requestedKiosk)) {
        setSelectedKioskId(requestedKiosk);
      } else if (list.length > 0) {
        setSelectedKioskId(list[0].id);
      }
    });
  }, [searchParams]);

  const handleFilePick = (fileList, kind) => {
    setUploadError('');
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    if (selectedFiles.length + files.length > 30) {
      setUploadError('Maximum 30 files allowed in one order.');
      return;
    }
    for (const file of files) {
      if (kind === 'image' && !ALLOWED_IMAGE_TYPES.has(file.type)) {
        setUploadError(t.invalidFileType);
        return;
      }
      if (kind === 'pdf' && file.type !== 'application/pdf') {
        setUploadError(t.invalidFileType);
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        setUploadError(t.fileTooLarge);
        return;
      }
    }
    setSelectedFiles((prev) => [...prev, ...files]);
  };

  const handleQuickSubmit = async (e) => {
    e.preventDefault();
    setUploadError('');
    if (selectedFiles.length === 0) {
      setUploadError(t.selectFileFirstError);
      return;
    }
    setSubmitting(true);
    try {
      const targetKioskId = selectedKioskId || kiosks[0]?.id || 'kiosk-1';
      // Expand any PDFs whose individual pages have >1 copies
      const preparedFiles = await Promise.all(
        selectedFiles.map(async (f, idx) => {
          if (f.type !== 'application/pdf') return f;
          const pageMap = pdfPageCopies[idx];
          if (!pageMap || !Object.values(pageMap).some((v) => Number(v) > 1)) return f;
          const buf = await f.arrayBuffer();
          const src = await PDFDocument.load(buf, { ignoreEncryption: true });
          const total = src.getPageCount();
          const expandedPages = [];
          for (let p = 1; p <= total; p += 1) {
            const count = Math.max(1, Number(pageMap[p]) || 1);
            for (let c = 0; c < count; c += 1) expandedPages.push(p);
          }
          return rebuildPdfWithPages(f, expandedPages);
        })
      );
      const copyCounts = preparedFiles.map((f, idx) =>
        f.type?.startsWith('image/') ? Math.max(1, Number(imageCopies[idx]) || 1) : 1
      );
      const res = await api.createOrderUpload({
        kioskId: targetKioskId,
        files: preparedFiles,
        copyCounts,
        colorMode: 'bw',
        paperSize: 'a4',
        sides: 'single',
        copies: 1,
      });
      const filesToPreview = expandFilesWithCopies(preparedFiles, imageCopies);
      navigate(`/kiosk/${encodeURIComponent(targetKioskId)}`, {
        state: {
          initialOrder: res.order,
          initialFiles: filesToPreview,
          fromLanding: true,
          rawFiles: selectedFiles,
          rawCopies: imageCopies,
          rawPdfCopies: pdfPageCopies,
        },
      });
    } catch (err) {
      setUploadError(err.message || 'Upload failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-5">
      {/* Hero */}
      <section className="bg-gradient-to-br from-sky-100 via-sky-50 to-blue-100 text-slate-900 border border-sky-200 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-xl sm:text-2xl font-extrabold leading-tight text-slate-900">
            {t.heroTitle}
          </h1>
          <p className="text-slate-600 text-xs sm:text-sm">{t.heroSubtitle}</p>
          <div className="pt-0.5 inline-flex items-center gap-1.5 text-[11px] sm:text-xs bg-white/80 text-sky-800 border border-sky-200 px-3 py-1.5 rounded-lg">
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span>{t.scanQrHint}</span>
          </div>
        </div>

        {/* 3-Step Visual Guide */}
        <div className="grid grid-cols-3 gap-1.5 sm:gap-3 pt-2 border-t border-sky-200/80">
          {[
            { num: '1', label: t.howStep1 },
            { num: '2', label: t.howStep2 },
            { num: '3', label: t.howStep3 },
          ].map((s) => (
            <div key={s.num} className="bg-white/80 border border-sky-100 rounded-xl px-2 py-2 flex items-center gap-1.5 sm:gap-2">
              <span className="w-5 h-5 rounded-full bg-sky-600 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                {s.num}
              </span>
              <span className="text-[11px] sm:text-xs font-semibold leading-tight">{s.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Visual Rate Card Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
        {[
          { title: `${t.bwOption} • A4`, price: `₹${pricing.bw.a4}`, unit: '/ image', tone: 'bg-emerald-50/70 border-emerald-200 text-emerald-950' },
          { title: `${t.bwOption} • PDF`, price: `₹${pricing.bw.a3}`, unit: '/ PDF', tone: 'bg-emerald-50/70 border-emerald-200 text-emerald-950' },
          { title: `${t.colorOption} • A4`, price: `₹${pricing.color.a4}`, unit: t.perPage, tone: 'bg-emerald-50/70 border-emerald-200 text-emerald-950' },
          { title: `${t.colorOption} • A3`, price: `₹${pricing.color.a3}`, unit: t.perPage, tone: 'bg-emerald-50/70 border-emerald-200 text-emerald-950' },
        ].map((rate) => (
          <div key={rate.title} className={`rounded-2xl border p-3.5 ${rate.tone}`}>
            <div className="text-xs font-semibold opacity-75">{rate.title}</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-extrabold">{rate.price}</span>
              <span className="text-xs opacity-70">{rate.unit}</span>
            </div>
          </div>
        ))}
        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-emerald-200 bg-emerald-50/70 text-emerald-950 p-3.5">
          <div className="text-xs font-semibold opacity-80 flex items-center gap-1">
            <CreditCard className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Aadhaar / ID Card</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-xl font-extrabold">₹{pricing.bw.a4}–{pricing.color.a4}</span>
            <span className="text-xs opacity-75">Front+Back</span>
          </div>
        </div>
      </section>

      {/* Quick Upload: Upload Image / Upload PDF Document + Submit */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">{t.quickUploadTitle}</h2>
          <p className="text-sm text-slate-600 mt-0.5">{t.quickUploadDesc}</p>
        </div>

        <input
          ref={imageInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          className="hidden"
          onChange={(e) => {
            handleFilePick(e.target.files, 'image');
            e.target.value = '';
          }}
        />
        <input
          ref={pdfInputRef}
          type="file"
          multiple
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            handleFilePick(e.target.files, 'pdf');
            e.target.value = '';
          }}
        />

        <form onSubmit={handleQuickSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="py-4 px-5 rounded-xl border-2 border-emerald-200 hover:border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 text-emerald-900 font-bold text-sm sm:text-base flex items-center justify-center gap-2.5 cursor-pointer transition"
            >
              <ImageIcon className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{t.uploadImageBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              className="py-4 px-5 rounded-xl border-2 border-teal-200 hover:border-teal-500 bg-teal-50/50 hover:bg-teal-50 text-teal-900 font-bold text-sm sm:text-base flex items-center justify-center gap-2.5 cursor-pointer transition"
            >
              <FileText className="w-5 h-5 text-teal-600 shrink-0" />
              <span>{t.uploadPdfBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowIdModal(true)}
              className="py-4 px-5 rounded-xl border-2 border-emerald-200 hover:border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 text-emerald-900 font-bold text-sm sm:text-base flex items-center justify-center gap-2.5 cursor-pointer transition"
            >
              <CreditCard className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>Upload Aadhaar / ID Card</span>
            </button>
          </div>

          {selectedFiles.length > 0 && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-emerald-950 truncate">
                    {t.selectedFileLabel}:{' '}
                    {selectedFiles.length === 1
                      ? selectedFiles[0].name
                      : `${selectedFiles.length} files`}
                  </span>
                </div>
                <span className="text-xs font-medium text-emerald-800 shrink-0">
                  {(() => {
                    const totalBytes = selectedFiles.reduce((s, f) => s + f.size, 0);
                    return totalBytes > 1024 * 1024
                      ? `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
                      : `${Math.max(1, Math.round(totalBytes / 1024))} KB`;
                  })()}
                </span>
              </div>

              <FileReviewGrid
                files={selectedFiles}
                imageCopies={imageCopies}
                pdfPageCopies={pdfPageCopies}
                onChangeImageCopies={(idx, qty) =>
                  setImageCopies((prev) => ({ ...prev, [idx]: qty }))
                }
                onChangePdfPageCopies={(fileIdx, pageNum, qty) =>
                  setPdfPageCopies((prev) => ({
                    ...prev,
                    [fileIdx]: { ...(prev[fileIdx] || {}), [pageNum]: qty },
                  }))
                }
                onRemoveFile={(idx) => {
                  setSelectedFiles((prev) => prev.filter((_, i) => i !== idx));
                  setImageCopies((prev) => {
                    const next = {};
                    Object.entries(prev).forEach(([k, v]) => {
                      const num = Number(k);
                      if (num < idx) next[num] = v;
                      else if (num > idx) next[num - 1] = v;
                    });
                    return next;
                  });
                  setPdfPageCopies((prev) => {
                    const next = {};
                    Object.entries(prev).forEach(([k, v]) => {
                      const num = Number(k);
                      if (num < idx) next[num] = v;
                      else if (num > idx) next[num - 1] = v;
                    });
                    return next;
                  });
                }}
                onUpdateFile={(idx, newFile) => {
                  setSelectedFiles((prev) => prev.map((f, i) => (i === idx ? newFile : f)));
                  setPdfPageCopies((prev) => {
                    const next = { ...prev };
                    delete next[idx];
                    return next;
                  });
                }}
              />
            </div>
          )}

          {uploadError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            {kiosks.length > 0 && (
              <div className="sm:w-1/2 space-y-1.5">
                <select
                  value={selectedKioskId}
                  onChange={(e) => setSelectedKioskId(e.target.value)}
                  aria-label={t.chooseKioskLabel}
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {kiosks.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.location}) — {k.printer_status === 'online' ? t.kioskOnline : k.printer_status}
                    </option>
                  ))}
                </select>
                {(() => {
                  const activeKiosk = kiosks.find((k) => k.id === selectedKioskId);
                  if (!activeKiosk) return null;
                  return (
                    <div className="flex items-center gap-2 px-1">
                      <PrinterStatusBadge status={activeKiosk.printer_status} printerMode={systemInfo?.printerMode} compact />
                      <span className="text-xs font-semibold text-slate-600 truncate">
                        {activeKiosk.printer_name}
                      </span>
                    </div>
                  );
                })()}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{submitting ? 'Uploading...' : t.submitUploadBtn}</span>
            </button>
          </div>
        </form>
      </section>
      <IdCardModal
        open={showIdModal}
        onClose={() => setShowIdModal(false)}
        submitting={submitting}
        onSubmitIdSheet={(mergedFile) => {
          setUploadError('');
          setSelectedFiles((prev) => [...prev, mergedFile]);
          setShowIdModal(false);
        }}
      />
    </div>
  );
}
