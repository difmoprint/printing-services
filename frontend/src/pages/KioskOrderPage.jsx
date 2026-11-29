import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Printer, AlertTriangle, FileText, Palette, Image as ImageIcon, BookOpen, Maximize2, ArrowLeft, CheckCircle2, RefreshCw, Loader2 } from 'lucide-react';
import { api, computeQuoteClientPreview } from '../services/api';
import { getSocket } from '../services/socket';
import { useLanguage } from '../i18n/LanguageContext';
import StepIndicator from '../components/StepIndicator';
import FileUploadZone from '../components/FileUploadZone';
import DocumentPreview from '../components/DocumentPreview';
import PrintOptionsForm from '../components/PrintOptionsForm';
import PaymentSelector from '../components/PaymentSelector';
import PrinterStatusBadge from '../components/PrinterStatusBadge';

export default function KioskOrderPage({ systemInfo }) {
  const { kioskId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();

  const initialOrder = location.state?.initialOrder || null;
  const initialFile = location.state?.initialFile || null;

  const [kiosk, setKiosk] = useState(null);
  const [step, setStep] = useState(initialOrder ? 3 : 1); // 1: Service, 2: Upload, 3: Options, 4: Payment
  const [selectedService, setSelectedService] = useState(null);
  const [file, setFile] = useState(initialFile);
  const [order, setOrder] = useState(initialOrder);
  const [options, setOptions] = useState({
    colorMode: 'bw',
    paperSize: 'a4',
    sides: 'single',
    copies: 1,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [printerCheck, setPrinterCheck] = useState({ checking: true, available: true, reason: '' });

  const runPrinterCheck = useCallback(async () => {
    setPrinterCheck((prev) => ({ ...prev, checking: true }));
    try {
      const res = await api.checkKioskPrinter(kioskId);
      setPrinterCheck({
        checking: false,
        available: Boolean(res.available),
        reason: res.reason || '',
      });
      if (res.kiosk) setKiosk(res.kiosk);
    } catch (err) {
      setPrinterCheck({ checking: false, available: false, reason: err.message });
    }
  }, [kioskId]);

  useEffect(() => {
    runPrinterCheck();

    const socket = getSocket();
    const onKioskUpdated = ({ kiosk: updated }) => {
      if (updated && updated.id === kioskId) {
        setKiosk(updated);
        runPrinterCheck();
      }
    };
    socket.on('kiosk:updated', onKioskUpdated);
    return () => socket.off('kiosk:updated', onKioskUpdated);
  }, [runPrinterCheck, kioskId]);

  const quote = useMemo(() => {
    return computeQuoteClientPreview({
      pageCount: order?.page_count || 1,
      ...options,
    });
  }, [order?.page_count, options]);

  const handleFileSelected = async (selectedFile) => {
    setError('');
    setLoading(true);
    try {
      const res = await api.createOrderUpload({
        kioskId,
        file: selectedFile,
        ...options,
      });
      setFile(selectedFile);
      setOrder(res.order);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Upload failed');
    } finally {
      setLoading(false);
    }
  };

  const handleProceedToPayment = async () => {
    if (!order) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.updateOrderOptions(order.order_number, options);
      setOrder(res.order);
      setStep(4);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectOnline = async () => {
    setError('');
    setLoading(true);
    try {
      const check = await api.checkKioskPrinter(kioskId);
      if (!check.available) {
        setPrinterCheck({ checking: false, available: false, reason: check.reason || '' });
        setError(check.reason || t.printerUnavailableMsg);
        return null;
      }
      return await api.initiateOnlinePayment(order.order_number);
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyDemoOnline = async (session, outcome) => {
    setError('');
    setLoading(true);
    try {
      await api.verifyOnlinePayment(order.order_number, {
        gatewayOrderId: session.gatewayOrderId,
        signature: session.serverChallenge,
        simulateOutcome: outcome,
      });
      navigate(`/order/${encodeURIComponent(order.order_number)}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectCash = async () => {
    setError('');
    setLoading(true);
    try {
      await api.selectCashPayment(order.order_number);
      navigate(`/order/${encodeURIComponent(order.order_number)}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      {/* Kiosk Banner */}
      {kiosk && (
        <div className="mb-4 bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-500">{t.kioskHeader}</div>
              <div className="font-bold text-slate-900">{kiosk.name}</div>
            </div>
          </div>
          <PrinterStatusBadge status={kiosk.printer_status} printerMode={systemInfo?.printerMode} />
        </div>
      )}

      <StepIndicator currentStep={step} />

      {loading && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>Processing...</span>
        </div>
      )}

      {step === 1 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">{t.selectServiceTitle}</h2>
            <p className="text-sm text-slate-600 mt-1">{t.selectServiceDesc}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                id: 'bw_doc',
                title: t.serviceBwDoc,
                desc: t.serviceBwDocDesc,
                price: '₹2 / page',
                icon: FileText,
                tone: 'border-slate-200 hover:border-emerald-500 bg-slate-50/70',
                iconTone: 'bg-slate-200 text-slate-800',
                preset: { colorMode: 'bw', paperSize: 'a4', sides: 'single', copies: 1 },
              },
              {
                id: 'color_doc',
                title: t.serviceColorDoc,
                desc: t.serviceColorDocDesc,
                price: '₹10 / page',
                icon: Palette,
                tone: 'border-emerald-200 hover:border-emerald-500 bg-emerald-50/50',
                iconTone: 'bg-emerald-100 text-emerald-700',
                preset: { colorMode: 'color', paperSize: 'a4', sides: 'single', copies: 1 },
              },
              {
                id: 'photo',
                title: t.servicePhoto,
                desc: t.servicePhotoDesc,
                price: '₹10 / page',
                icon: ImageIcon,
                tone: 'border-teal-200 hover:border-teal-500 bg-teal-50/50',
                iconTone: 'bg-teal-100 text-teal-700',
                preset: { colorMode: 'color', paperSize: 'a4', sides: 'single', copies: 1 },
              },
              {
                id: 'double_bw',
                title: t.serviceDouble,
                desc: t.serviceDoubleDesc,
                price: '₹2 / page',
                icon: BookOpen,
                tone: 'border-indigo-200 hover:border-indigo-500 bg-indigo-50/40',
                iconTone: 'bg-indigo-100 text-indigo-700',
                preset: { colorMode: 'bw', paperSize: 'a4', sides: 'double', copies: 1 },
              },
              {
                id: 'a3_large',
                title: t.serviceA3,
                desc: t.serviceA3Desc,
                price: '₹5+ / page',
                icon: Maximize2,
                tone: 'border-amber-200 hover:border-amber-500 bg-amber-50/40 sm:col-span-2',
                iconTone: 'bg-amber-100 text-amber-800',
                preset: { colorMode: 'bw', paperSize: 'a3', sides: 'single', copies: 1 },
              },
            ].map((svc) => {
              const Icon = svc.icon;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => {
                    setSelectedService(svc);
                    setOptions(svc.preset);
                    setStep(2);
                  }}
                  className={`p-4 rounded-2xl border-2 text-left transition cursor-pointer flex items-start gap-3.5 ${svc.tone}`}
                >
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${svc.iconTone}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 text-sm sm:text-base">{svc.title}</span>
                      <span className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 shrink-0">
                        {svc.price}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{svc.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {selectedService && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-emerald-900">
                {selectedService.title} ({selectedService.price})
              </span>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t.changeService}
              </button>
            </div>
          )}
          <FileUploadZone
            maxFileSizeMb={systemInfo?.maxFileSizeMb || 20}
            onFileSelected={handleFileSelected}
            error={error}
            setError={setError}
            loading={loading}
          />
        </div>
      )}

      {step === 3 && order && (
        <div className="space-y-5">
          <DocumentPreview
            file={file}
            order={order}
            onChangeFile={() => {
              setStep(2);
              setFile(null);
              setOrder(null);
            }}
          />
          <PrintOptionsForm
            options={options}
            setOptions={setOptions}
            quote={quote}
            onBack={() => setStep(2)}
            onNext={handleProceedToPayment}
            loading={loading}
          />
        </div>
      )}

      {step === 4 && order && (
        <div className="space-y-4">
          <div
            className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-sm ${
              printerCheck.checking
                ? 'bg-slate-50 border-slate-200 text-slate-700'
                : printerCheck.available
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {printerCheck.available ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
              )}
              <span className="font-semibold">
                {printerCheck.checking
                  ? t.printerChecking
                  : printerCheck.available
                  ? t.printerReadyMsg
                  : printerCheck.reason || t.printerUnavailableMsg}
              </span>
            </div>
            <button
              type="button"
              onClick={runPrinterCheck}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.recheckPrinterBtn}</span>
            </button>
          </div>

          <PaymentSelector
            order={order}
            onSelectOnline={handleSelectOnline}
            onVerifyDemoOnline={handleVerifyDemoOnline}
            onSelectCash={handleSelectCash}
            onBack={() => setStep(3)}
            loading={loading || !printerCheck.available}
            error={error}
          />
        </div>
      )}
    </div>
  );
}
