import React, { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { toPng } from 'html-to-image';
import { Printer, ArrowLeft, QrCode, Upload, CreditCard, CheckCircle2 } from 'lucide-react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';

export default function WallPosterPage({ systemInfo }) {
  const { kioskId } = useParams();
  const { t } = useLanguage();
  const posterRef = useRef(null);
  const [kiosk, setKiosk] = useState(null);
  const [printingDirect, setPrintingDirect] = useState(false);
  const [printMsg, setPrintMsg] = useState('');
  const [printErr, setPrintErr] = useState('');

  useEffect(() => {
    api.getKiosk(kioskId).then((res) => setKiosk(res.kiosk)).catch(() => {});
  }, [kioskId]);

  const origin =
    systemInfo?.publicUrl ||
    (window.location.hostname === 'localhost' && systemInfo?.lanIp && systemInfo.lanIp !== 'localhost'
      ? `${window.location.protocol}//${systemInfo.lanIp}:${window.location.port}`
      : window.location.origin);

  const kioskUrl = `${origin}/?kiosk=${encodeURIComponent(kioskId)}`;

  async function handleDirectPrint() {
    setPrintingDirect(true);
    setPrintMsg('');
    setPrintErr('');
    try {
      const imageDataUrl = posterRef.current
        ? await toPng(posterRef.current, { pixelRatio: 2, backgroundColor: '#ffffff' })
        : '';
      const res = await api.printKioskPoster(kioskId, kioskUrl, imageDataUrl);
      setPrintMsg(res.message || 'Sent directly to printer!');
    } catch (err) {
      setPrintErr(err.message || 'Direct print failed. Make sure you are logged in as admin.');
    } finally {
      setPrintingDirect(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">
      {/* Controls (hidden when printing) */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          to="/admin"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t.backBtn}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={printingDirect}
            onClick={handleDirectPrint}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{printingDirect ? 'Printing...' : `Direct Print (${kiosk?.printer_name || 'Printer'})`}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t.printWallPosterBtn}</span>
          </button>
        </div>
      </div>
      {printMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold print:hidden">
          {printMsg}
        </div>
      )}
      {printErr && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold print:hidden">
          {printErr}
        </div>
      )}

      {/* Printable A4 Wall Poster */}
      <div ref={posterRef} className="bg-white rounded-3xl border-4 border-emerald-600 p-8 sm:p-10 text-center space-y-7 print:border-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold uppercase tracking-wider">
            <QrCode className="w-4 h-4" />
            <span>{kiosk ? kiosk.name : kioskId}</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">
            {t.wallPosterTitle}
          </h1>
          <p className="text-base sm:text-lg font-semibold text-emerald-700">
            {t.wallPosterSub}
          </p>
        </div>

        {/* Big Scannable QR Code */}
        <div className="inline-flex flex-col items-center bg-white p-6 rounded-3xl border-2 border-slate-200">
          <QRCodeSVG value={kioskUrl} size={260} level="M" includeMargin bgColor="#ffffff" fgColor="#000000" />
          <div className="mt-3 text-xs font-mono text-slate-500 break-all max-w-xs">
            {kioskUrl}
          </div>
        </div>

        {/* 3 Simple Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
            <QrCode className="w-6 h-6 text-emerald-600" />
            <div className="font-bold text-slate-900 text-sm">{t.wallPosterStep1}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
            <Upload className="w-6 h-6 text-emerald-600" />
            <div className="font-bold text-slate-900 text-sm">{t.wallPosterStep2}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
            <CreditCard className="w-6 h-6 text-emerald-600" />
            <div className="font-bold text-slate-900 text-sm">{t.wallPosterStep3}</div>
          </div>
        </div>

        {/* Rates & Footer */}
        <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <CheckCircle2 className="w-4 h-4" />
            B&W ₹{systemInfo?.pricing?.bw?.a4 ?? 2}/page • Color ₹{systemInfo?.pricing?.color?.a4 ?? 10}/page
          </span>
          <span>{t.wallPosterFooter}</span>
        </div>
      </div>
    </div>
  );
}
