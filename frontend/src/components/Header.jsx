import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Printer, Languages, ShieldCheck, LogOut, AlertTriangle, Home } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import PrinterStatusBadge from './PrinterStatusBadge';

export default function Header({ systemInfo }) {
  const { t, toggleLang } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const isAdmin = location.pathname.startsWith('/admin');
  const hasToken = Boolean(localStorage.getItem('csc_admin_token'));
  const [primaryKiosk, setPrimaryKiosk] = useState(null);

  useEffect(() => {
    const fetchKiosks = () => {
      api
        .listKiosks()
        .then((res) => {
          if (res?.kiosks?.length > 0) setPrimaryKiosk(res.kiosks[0]);
        })
        .catch(() => {});
    };

    fetchKiosks();
    const poll = setInterval(fetchKiosks, 15000);

    const socket = getSocket();
    const onKioskUpdate = (updated) => {
      if (!updated) return;
      setPrimaryKiosk((prev) => (!prev || prev.id === updated.id ? updated : prev));
    };
    socket.on('kiosk_updated', onKioskUpdate);
    return () => {
      clearInterval(poll);
      socket.off('kiosk_updated', onKioskUpdate);
    };
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('csc_admin_token');
    navigate('/admin/login');
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      {systemInfo?.isPreviewFallback ? (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-[11px] sm:text-xs px-3 py-1 flex items-center justify-center gap-1.5 text-center font-medium leading-snug">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{t.offlinePreviewBanner}</span>
        </div>
      ) : systemInfo?.paymentMode === 'demo' || systemInfo?.printerMode === 'demo' ? (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 text-[11px] sm:text-xs px-3 py-1 flex items-center justify-center gap-1.5 text-center font-medium leading-snug">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{t.demoBanner}</span>
        </div>
      ) : null}

      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
        <Link
          to="/"
          className="flex items-center gap-2.5 min-w-0 group"
        >
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center group-hover:bg-emerald-700 transition shrink-0">
            <Printer className="w-5 h-5" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
              {t.brandName}
            </div>
            <div className="text-[11px] sm:text-xs font-semibold text-emerald-700 truncate">
              {t.brandSub}
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {primaryKiosk && (
            <PrinterStatusBadge
              status={primaryKiosk.printer_status}
              printerMode={systemInfo?.printerMode}
              label={
                systemInfo?.printerMode === 'demo'
                  ? 'Demo Mode'
                  : primaryKiosk.printer_status === 'online'
                    ? `Printer Online`
                    : `Printer ${primaryKiosk.printer_status}`
              }
              compact
            />
          )}
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer transition"
            aria-label="Switch language"
          >
            <Languages className="w-3.5 h-3.5 text-emerald-600" />
            <span>{t.langToggle}</span>
          </button>

          {isAdmin && hasToken ? (
            <>
              <Link
                to="/"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition"
              >
                <Home className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Customer Dashboard</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.logout}</span>
              </button>
            </>
          ) : (
            <Link
              to={hasToken ? '/admin' : '/admin/login'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium transition"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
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
