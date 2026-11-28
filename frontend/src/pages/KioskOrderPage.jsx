import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Printer, AlertTriangle } from 'lucide-react';
import { api, computeQuoteClientPreview } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import StepIndicator from '../components/StepIndicator';
import FileUploadZone from '../components/FileUploadZone';
import DocumentPreview from '../components/DocumentPreview';
import PrintOptionsForm from '../components/PrintOptionsForm';
import PaymentSelector from '../components/PaymentSelector';

export default function KioskOrderPage({ systemInfo }) {
  const { kioskId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();

  const initialOrder = location.state?.initialOrder || null;
  const initialFile = location.state?.initialFile || null;

  const [kiosk, setKiosk] = useState(null);
  const [step, setStep] = useState(initialOrder ? 2 : 1); // 1: Upload, 2: Options, 3: Payment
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

  useEffect(() => {
    api
      .getKiosk(kioskId)
      .then((res) => setKiosk(res.kiosk))
      .catch((err) => setError(err.message));
  }, [kioskId]);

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
      setStep(2);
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
      setStep(3);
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
    <div className="max-w-3xl mx-auto px-4 py-6 sm:py-8">
      {/* Kiosk Banner */}
      {kiosk && (
        <div className="mb-5 bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-500">{t.kioskHeader}</div>
              <div className="font-bold text-slate-900">{kiosk.name}</div>
            </div>
          </div>
          {kiosk.printer_status !== 'online' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-amber-100 text-amber-900">
              <AlertTriangle className="w-4 h-4" />
              {kiosk.printer_status}
            </span>
          )}
        </div>
      )}

      <StepIndicator currentStep={step} />

      {step === 1 && (
        <FileUploadZone
          maxFileSizeMb={systemInfo?.maxFileSizeMb || 20}
          onFileSelected={handleFileSelected}
          error={error}
          setError={setError}
          loading={loading}
        />
      )}

      {step === 2 && order && (
        <div className="space-y-5">
          <DocumentPreview
            file={file}
            order={order}
            onChangeFile={() => {
              setStep(1);
              setFile(null);
              setOrder(null);
            }}
          />
          <PrintOptionsForm
            options={options}
            setOptions={setOptions}
            quote={quote}
            onBack={() => setStep(1)}
            onNext={handleProceedToPayment}
            loading={loading}
          />
        </div>
      )}

      {step === 3 && order && (
        <PaymentSelector
          order={order}
          onSelectOnline={handleSelectOnline}
          onVerifyDemoOnline={handleVerifyDemoOnline}
          onSelectCash={handleSelectCash}
          onBack={() => setStep(2)}
          loading={loading}
          error={error}
        />
      )}
    </div>
  );
}
