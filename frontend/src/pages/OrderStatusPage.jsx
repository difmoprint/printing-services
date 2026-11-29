import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  Clock,
  Printer,
  AlertOctagon,
  RefreshCw,
  Shield,
  PlusCircle,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { useLanguage } from '../i18n/LanguageContext';
import StepIndicator from '../components/StepIndicator';
import StatusBadge from '../components/StatusBadge';
import PrintingIllustration from '../components/PrintingIllustration';

export default function OrderStatusPage({ systemInfo }) {
  const { orderNumber } = useParams();
  const { t } = useLanguage();
  const [order, setOrder] = useState(null);
  const [kiosk, setKiosk] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchOrder = useCallback(async () => {
    try {
      const res = await api.getOrder(orderNumber);
      setOrder(res.order);
      setKiosk(res.kiosk);
      setError('');
    } catch (err) {
      setError(err.message || 'Order not found');
    } finally {
      setLoading(false);
    }
  }, [orderNumber]);

  useEffect(() => {
    fetchOrder();

    const socket = getSocket();
    socket.emit('join:order', orderNumber);

    const onOrderUpdated = ({ order: updated }) => {
      if (updated && updated.order_number === orderNumber) {
        setOrder(updated);
      }
    };

    const onKioskUpdated = ({ kiosk: updatedKiosk }) => {
      if (updatedKiosk) {
        setKiosk((prev) => (prev && prev.id === updatedKiosk.id ? updatedKiosk : prev));
      }
    };

    socket.on('order:updated', onOrderUpdated);
    socket.on('kiosk:updated', onKioskUpdated);

    // Poll periodically when socket is disconnected or using remote Vercel API
    const timer = setInterval(() => {
      if (!socket.connected || import.meta.env.VITE_API_URL) {
        fetchOrder();
      }
    }, 3000);

    return () => {
      clearInterval(timer);
      socket.emit('leave:order', orderNumber);
      socket.off('order:updated', onOrderUpdated);
      socket.off('kiosk:updated', onKioskUpdated);
    };
  }, [fetchOrder, orderNumber]);

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14 text-center space-y-3 text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600 mx-auto" />
        <div className="text-sm font-semibold">Loading order...</div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-xl mx-auto px-4 py-10">
        <div className="bg-white rounded-2xl border border-red-200 p-6 text-center space-y-4">
          <AlertOctagon className="w-12 h-12 text-red-500 mx-auto" />
          <div className="font-bold text-lg text-slate-900">{error || 'Order not found'}</div>
          <Link
            to="/"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white font-semibold"
          >
            {t.home}
          </Link>
        </div>
      </div>
    );
  }

  const isCashPending = order.status === 'Pending cash confirmation';
  const isReady = order.status === 'Ready';
  const isFailed = order.status === 'Failed' || order.status === 'Cancelled';
  const isAdminApprovalPending = order.status === 'Pending admin approval';
  const isPrinting = order.status === 'Printing' || order.status === 'Paid';

  return (
    <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-4">
      <StepIndicator currentStep={5} />

      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
          <div>
            <div className="text-xs text-slate-500">{t.orderNumberLabel}</div>
            <div className="text-xl sm:text-2xl font-extrabold font-mono text-slate-900">
              {order.order_number}
            </div>
          </div>
          <div className="flex flex-col items-start sm:items-end gap-1">
            <div className="text-xs text-slate-500">{t.statusLabel}</div>
            <StatusBadge status={order.status} />
          </div>
        </div>

        {/* Visual Progress Bar */}
        {!isFailed && (
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { label: t.statuses.Uploaded, active: true },
              {
                label: order.payment_method === 'cash_counter' ? t.statuses['Pending cash confirmation'] : t.statuses.Paid,
                active: order.payment_status === 'paid' || isCashPending || isPrinting || isReady,
              },
              { label: t.statuses.Printing, active: isPrinting || isReady },
              { label: t.statuses.Ready, active: isReady },
            ].map((stage, idx) => (
              <div key={idx} className="space-y-1.5">
                <div
                  className={`h-2 rounded-full transition ${
                    stage.active ? 'bg-emerald-500' : 'bg-slate-200'
                  }`}
                />
                <div className={`text-[10px] sm:text-[11px] leading-tight font-semibold ${stage.active ? 'text-slate-900' : 'text-slate-400'}`}>
                  {stage.label}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Cash Token QR */}
        {isCashPending && (
          <div className="bg-orange-50 border-2 border-orange-200 rounded-2xl p-5 text-center space-y-4">
            <h2 className="text-lg font-bold text-orange-950">{t.cashTokenTitle}</h2>
            <div className="inline-block bg-white p-4 rounded-2xl border border-orange-200">
              <QRCodeSVG
                value={`CSC-CASH:${order.order_number}:${order.total_price_inr}`}
                size={160}
              />
            </div>
            <div className="text-2xl font-extrabold text-orange-900">
              ₹{order.total_price_inr}
            </div>
            <p className="text-sm text-orange-800">{t.cashTokenDesc}</p>
          </div>
        )}

        {/* Waiting for Admin Approval after Payment */}
        {isAdminApprovalPending && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-center space-y-2.5 animate-pop-in">
            <PrintingIllustration variant="pending" />
            <h2 className="text-lg font-bold text-amber-950">{t.pendingAdminTitle}</h2>
            <p className="text-sm text-amber-800">{t.pendingAdminDesc}</p>
          </div>
        )}

        {/* Printing in progress */}
        {isPrinting && (
          <div className="bg-teal-50 border border-teal-200 rounded-2xl p-5 text-center space-y-2.5 animate-pop-in">
            <PrintingIllustration variant="printing" />
            <h2 className="text-lg font-bold text-teal-950">{t.statuses.Printing}</h2>
            <p className="text-sm text-teal-700 flex items-center justify-center gap-1.5">
              <Clock className="w-4 h-4 animate-spin" />
              <span>~{order.estimated_seconds} {t.secondsUnit}</span>
            </p>
          </div>
        )}

        {/* Ready */}
        {isReady && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-center space-y-2.5 animate-pop-in">
            {systemInfo?.printerMode === 'demo' && (
              <div className="bg-amber-100 border border-amber-300 rounded-xl p-3 flex items-center justify-center gap-2 text-amber-900 text-xs font-semibold mb-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>⚠ Demo Mode — No actual print was sent. Connect a physical printer and switch to local_os mode for real printing.</span>
              </div>
            )}
            <PrintingIllustration variant="ready" />
            <h2 className="text-xl font-extrabold text-emerald-950">{t.collectionTitle}</h2>
            <p className="text-sm text-emerald-800">
              {systemInfo?.printerMode === 'demo'
                ? 'This is a simulated print. No physical page was printed.'
                : t.collectionDesc}
            </p>
            {kiosk && (
              <div className="inline-block bg-white px-4 py-2 rounded-xl border border-emerald-200 text-sm font-semibold text-emerald-900">
                {kiosk.name} — {kiosk.location}
              </div>
            )}
          </div>
        )}

        {/* Failed / Cancelled */}
        {isFailed && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-center space-y-2">
            <AlertOctagon className="w-12 h-12 text-red-600 mx-auto" />
            <h2 className="text-lg font-bold text-red-950">{t.failedTitle}</h2>
            {order.failure_reason && (
              <p className="text-sm font-medium text-red-800">{order.failure_reason}</p>
            )}
            <p className="text-xs text-red-700">{t.failedDesc}</p>
          </div>
        )}

        {/* Order Details */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">{t.fileName}</div>
            <div className="font-semibold text-slate-900 truncate">{order.original_filename}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">{t.pageCount}</div>
            <div className="font-semibold text-slate-900">
              {order.page_count} × {order.copies}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">{t.colorModeLabel}</div>
            <div className="font-semibold text-slate-900 uppercase">
              {order.color_mode} / {order.paper_size}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">{t.totalPrice}</div>
            <div className="font-bold text-slate-900">₹{order.total_price_inr}</div>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
          <Shield className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{t.privacyDeleteNote}</span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={fetchOrder}
            className="flex-1 py-3 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700 flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t.refreshStatus}</span>
          </button>
          <Link
            to={`/kiosk/${order.kiosk_id}`}
            className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{t.printAnother}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
