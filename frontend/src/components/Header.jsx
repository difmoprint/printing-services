import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Printer, Languages, ShieldCheck, LogOut, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function Header({ systemInfo }) {
  const { t, toggleLang } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const isAdmin = location.pathname.startsWith('/admin');
  const hasToken = Boolean(localStorage.getItem('csc_admin_token'));

  const handleLogout = () => {
    localStorage.removeItem('csc_admin_token');
    navigate('/admin/login');
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-xs">
      {systemInfo?.isPreviewFallback ? (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-xs sm:text-sm px-4 py-1.5 flex items-center justify-center gap-2 text-center font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t.offlinePreviewBanner}</span>
        </div>
      ) : systemInfo?.paymentMode === 'demo' || systemInfo?.printerMode === 'demo' ? (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-xs sm:text-sm px-4 py-1.5 flex items-center justify-center gap-2 text-center font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t.demoBanner}</span>
        </div>
      ) : null}

      <div className="max-w-6xl mx-auto px-4 py-2.5 min-h-16 flex items-center justify-between gap-3">
        <Link
          to="/"
          className="flex items-center gap-3.5 px-3.5 py-2 rounded-2xl bg-emerald-50/90 border border-emerald-200 hover:bg-emerald-100/70 transition group"
        >
          <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm group-hover:bg-emerald-700 transition shrink-0">
            <Printer className="w-6 h-6" />
          </div>
          <div className="flex flex-col items-start gap-1.5">
            <div className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-base sm:text-lg font-extrabold leading-tight">
              {t.brandName}
            </div>
            <div className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-base sm:text-lg font-extrabold leading-tight">
              {t.brandSub}
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-sm font-semibold text-slate-800 cursor-pointer transition"
            aria-label="Switch language"
          >
            <Languages className="w-4 h-4 text-emerald-600" />
            <span>{t.langToggle}</span>
          </button>

          {isAdmin && hasToken ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-medium text-slate-700 cursor-pointer transition"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          ) : (
            <Link
              to={hasToken ? '/admin' : '/admin/login'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span className="hidden sm:inline">
                {hasToken ? t.adminDashboard : t.operatorLogin}
              </span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
