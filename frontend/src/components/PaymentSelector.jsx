import React, { useState } from 'react';
import { Smartphone, Banknote, ShieldCheck, ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function PaymentSelector({
  order,
  onSelectOnline,
  onVerifyDemoOnline,
  onSelectCash,
  onBack,
  loading,
  error,
}) {
  const { t } = useLanguage();
  const [onlineSession, setOnlineSession] = useState(null);

  const handleStartOnline = async () => {
    const res = await onSelectOnline();
    if (res) setOnlineSession(res);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg sm:text-xl font-bold text-slate-900">{t.paymentTitle}</h2>
        <div className="text-xl font-extrabold text-emerald-700">₹{order.total_price_inr}</div>
      </div>

      {!onlineSession ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            disabled={loading}
            onClick={handleStartOnline}
            className="p-5 rounded-2xl border-2 border-emerald-200 hover:border-emerald-600 bg-emerald-50/40 hover:bg-emerald-50 text-left flex flex-col justify-between gap-4 cursor-pointer transition disabled:opacity-60"
          >
            <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <div className="text-lg font-bold text-slate-900">{t.payOnlineTitle}</div>
              <p className="text-sm text-slate-600 mt-1">{t.payOnlineDesc}</p>
            </div>
            <div className="inline-flex items-center justify-center w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm">
              {t.payOnlineBtn}
            </div>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={onSelectCash}
            className="p-5 rounded-2xl border-2 border-emerald-200 hover:border-emerald-600 bg-emerald-50/40 hover:bg-emerald-50 text-left flex flex-col justify-between gap-4 cursor-pointer transition disabled:opacity-60"
          >
            <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <Banknote className="w-6 h-6" />
            </div>
            <div>
              <div className="text-lg font-bold text-slate-900">{t.payCashTitle}</div>
              <p className="text-sm text-slate-600 mt-1">{t.payCashDesc}</p>
            </div>
            <div className="inline-flex items-center justify-center w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm">
              {t.placeCashOrderBtn}
            </div>
          </button>
        </div>
      ) : (
        <div className="p-5 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-200 text-amber-900">
              DEMO MODE
            </span>
            <span className="text-sm font-mono text-slate-600">
              {onlineSession.gatewayOrderId}
            </span>
          </div>
          <div>
            <h3 className="font-bold text-lg text-slate-900">{t.demoPayBoxTitle}</h3>
            <p className="text-sm text-slate-700 mt-1">{t.demoPayBoxDesc}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => onVerifyDemoOnline(onlineSession, 'success')}
              className="flex-1 py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>{t.simulatePaySuccess}</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => onVerifyDemoOnline(onlineSession, 'fail')}
              className="sm:w-auto py-3.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <XCircle className="w-5 h-5" />
              <span>{t.simulatePayFail}</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}

      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <span>{t.securityNote}</span>
      </div>

      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{t.backBtn}</span>
      </button>
    </div>
  );
}
