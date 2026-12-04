import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Banknote,
  RefreshCw,
  Printer,
  RotateCcw,
  XCircle,
  Plus,
  ClipboardList,
  IndianRupee,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  X,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { useLanguage } from '../i18n/LanguageContext';
import StatusBadge from '../components/StatusBadge';
import PrinterStatusBadge from '../components/PrinterStatusBadge';

export default function AdminDashboardPage({ systemInfo }) {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [tab, setTab] = useState('pending_approval');
  const [summary, setSummary] = useState({
    todayOrders: 0,
    todayRevenue: 0,
    pendingCash: 0,
    pendingApproval: 0,
    failedJobs: 0,
    printApprovalMode: 'manual',
  });
  const [approvalMode, setApprovalMode] = useState('manual');
  const [savingMode, setSavingMode] = useState(false);
  const [orders, setOrders] = useState([]);
  const [kiosks, setKiosks] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [filters, setFilters] = useState({ status: '', paymentMethod: '', kioskId: '', date: '' });
  const [newKiosk, setNewKiosk] = useState({ name: '', location: '', printerName: '' });
  const [busyOrder, setBusyOrder] = useState('');
  const [systemPrinters, setSystemPrinters] = useState([]);
  const [printerMode, setPrinterMode] = useState('demo');
  const [testPrintMsg, setTestPrintMsg] = useState({ type: '', text: '' });
  const [testingPrinter, setTestingPrinter] = useState('');
  const [pricing, setPricing] = useState(
    systemInfo?.pricing || { bw: { a4: 2, a3: 5 }, color: { a4: 10, a3: 20 } }
  );
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingMsg, setPricingMsg] = useState({ type: '', text: '' });
  const [showCalendar, setShowCalendar] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [noteDate, setNoteDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [noteFilterDate, setNoteFilterDate] = useState('selected'); // 'selected' | 'all'
  const [notes, setNotes] = useState(() => {
    try {
      const saved = localStorage.getItem('csc_admin_notes_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const dailyCollections = useMemo(() => {
    const map = {};
    for (const o of orders) {
      if (o.payment_status !== 'paid' || o.status === 'Cancelled') continue;
      const d = new Date(o.created_at);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!map[key]) map[key] = { total: 0, count: 0 };
      map[key].total += Number(o.total_price_inr || 0);
      map[key].count += 1;
    }
    return map;
  }, [orders]);

  const loadAll = useCallback(async () => {
    if (!localStorage.getItem('csc_admin_token')) {
      navigate('/admin/login');
      return;
    }
    try {
      const [sumRes, ordRes, kioskRes, logRes, sysPrinterRes, sysInfoRes, notesRes] = await Promise.all([
        api.getAdminSummary(),
        api.getAdminOrders(filters),
        api.listKiosks(),
        api.getAuditLogs(),
        api.getSystemPrinters(),
        api.getSystemInfo(),
        api.getAdminNotes().catch(() => ({ notes: [] })),
      ]);
      if (Array.isArray(notesRes?.notes)) {
        setNotes(notesRes.notes);
        localStorage.setItem('csc_admin_notes_v1', JSON.stringify(notesRes.notes));
      }
      setSummary(sumRes);
      if (sumRes?.printApprovalMode) {
        setApprovalMode(sumRes.printApprovalMode);
      }
      if (sysInfoRes?.pricing) {
        setPricing(sysInfoRes.pricing);
      }
      setOrders(ordRes.orders || []);
      setKiosks(kioskRes.kiosks || []);
      setAuditLogs(logRes.logs || []);
      setSystemPrinters(sysPrinterRes.printers || []);
      if (sysPrinterRes?.printerMode) {
        setPrinterMode(sysPrinterRes.printerMode);
      }
      setAuditLogs(logRes.logs || []);
    } catch (err) {
      if (err.status === 401) {
        localStorage.removeItem('csc_admin_token');
        navigate('/admin/login');
      }
    }
  }, [filters, navigate]);

  useEffect(() => {
    loadAll();

    const socket = getSocket();
    const token = localStorage.getItem('csc_admin_token');
    if (token) {
      socket.emit('join:admin', token);
    }

    const onRealtimeUpdate = () => {
      loadAll();
    };

    socket.on('order:updated', onRealtimeUpdate);
    socket.on('kiosk:updated', onRealtimeUpdate);
    socket.on('settings:updated', onRealtimeUpdate);

    return () => {
      socket.off('order:updated', onRealtimeUpdate);
      socket.off('kiosk:updated', onRealtimeUpdate);
      socket.off('settings:updated', onRealtimeUpdate);
    };
  }, [loadAll]);

  const handleToggleApprovalMode = async (mode) => {
    setSavingMode(true);
    try {
      const res = await api.updateAdminSettings(mode);
      setApprovalMode(res.printApprovalMode || mode);
      await loadAll();
    } finally {
      setSavingMode(false);
    }
  };

  const handleApprovePrint = async (orderNumber) => {
    setBusyOrder(orderNumber);
    try {
      await api.approvePrintOrder(orderNumber);
      await loadAll();
    } finally {
      setBusyOrder('');
    }
  };

  const handleConfirmCash = async (orderNumber) => {
    setBusyOrder(orderNumber);
    try {
      await api.confirmCashOrder(orderNumber);
      await loadAll();
    } finally {
      setBusyOrder('');
    }
  };

  const handleReprint = async (orderNumber) => {
    setBusyOrder(orderNumber);
    try {
      await api.reprintOrder(orderNumber);
      await loadAll();
    } finally {
      setBusyOrder('');
    }
  };

  const handleCancel = async (orderNumber) => {
    setBusyOrder(orderNumber);
    try {
      await api.cancelOrder(orderNumber, 'Cancelled/Refunded by operator');
      await loadAll();
    } finally {
      setBusyOrder('');
    }
  };

  const handlePrinterStatus = async (kioskId, printerStatus) => {
    await api.updatePrinterStatus(kioskId, printerStatus);
    await loadAll();
  };

  const handleCreateKiosk = async (e) => {
    e.preventDefault();
    if (!newKiosk.name.trim()) return;
    await api.createKiosk(newKiosk);
    setNewKiosk({ name: '', location: '', printerName: '' });
    await loadAll();
  };

  const pendingApprovalOrders = orders.filter((o) => o.status === 'Pending admin approval');
  const pendingCashOrders = orders.filter((o) => o.status === 'Pending cash confirmation');
  const failedOrders = orders.filter((o) => o.status === 'Failed');

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 space-y-4 lg:h-[calc(100vh-4.5rem)] lg:flex lg:flex-col lg:overflow-hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shrink-0">
        <h1 className="text-lg sm:text-2xl font-extrabold text-slate-900">{t.adminTitle}</h1>
        <div className="flex flex-wrap items-center gap-3">
          {/* Manual / Automatic Print Approval Toggle */}
          <div className="inline-flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl p-1">
            <span className="text-xs font-bold text-slate-500 px-2">{t.approvalModeLabel}:</span>
            <button
              type="button"
              disabled={savingMode}
              onClick={() => handleToggleApprovalMode('manual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                approvalMode === 'manual'
                  ? 'bg-amber-500 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.manualModeLabel}
            </button>
            <button
              type="button"
              disabled={savingMode}
              onClick={() => handleToggleApprovalMode('automatic')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                approvalMode === 'automatic'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.autoModeLabel}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowNotes(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 text-sm font-semibold cursor-pointer transition"
          >
            <StickyNote className="w-4 h-4 text-amber-600" />
            <span>Notes</span>
            {notes.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold">
                {notes.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 shrink-0">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[11px] sm:text-xs font-semibold text-slate-500">{t.todayOrders}</div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">{summary.todayOrders}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] sm:text-xs font-semibold text-slate-500">{t.todayRevenue}</div>
            <button
              type="button"
              onClick={() => setShowCalendar(true)}
              title="Daily Collection Calendar"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-[11px] font-semibold cursor-pointer transition"
            >
              <Calendar className="w-3 h-3" />
              <span>Calendar</span>
            </button>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-emerald-700 mt-0.5 flex items-center">
            <IndianRupee className="w-4 h-4 sm:w-5 sm:h-5" />
            <span>{summary.todayRevenue}</span>
          </div>
        </div>
        <div className="bg-orange-50 rounded-xl border border-orange-200 p-3">
          <div className="text-[11px] sm:text-xs font-semibold text-orange-800">{t.pendingCashCount}</div>
          <div className="text-xl sm:text-2xl font-extrabold text-orange-950 mt-0.5">{summary.pendingCash}</div>
        </div>
        <button
          type="button"
          onClick={() => setTab('failed_jobs')}
          className="text-left bg-red-50 hover:bg-red-100 rounded-xl border border-red-200 p-3 cursor-pointer transition"
        >
          <div className="text-[11px] sm:text-xs font-semibold text-red-800">{t.failedJobsCount}</div>
          <div className="text-xl sm:text-2xl font-extrabold text-red-950 mt-0.5">{summary.failedJobs}</div>
        </button>
      </div>

      {/* Sidebar + Main Content */}
      <div className="flex flex-col lg:flex-row gap-5 items-start lg:flex-1 lg:min-h-0 lg:items-stretch">
        <aside className="w-full lg:w-60 shrink-0 bg-white rounded-2xl border border-slate-200 p-2 lg:overflow-y-auto">
          <nav className="flex lg:flex-col overflow-x-auto gap-1">
            {[
              { id: 'pending_approval', label: t.pendingApprovalTab, count: pendingApprovalOrders.length, icon: CheckCircle2 },
              { id: 'pending_cash', label: t.tabPendingCash, count: pendingCashOrders.length, icon: Banknote },
              { id: 'failed_jobs', label: 'Retry Failed', count: failedOrders.length, icon: RotateCcw },
              { id: 'all_orders', label: t.tabAllOrders, icon: ClipboardList },
              { id: 'printers', label: t.tabPrinters, icon: Printer },
              { id: 'pricing', label: 'Pricing', icon: IndianRupee },
              { id: 'audit', label: t.tabAuditLog, icon: AlertTriangle },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition lg:w-full ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                        active
                          ? 'bg-white/20 text-white'
                          : item.count > 0 && item.id === 'failed_jobs'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="flex-1 min-w-0 w-full lg:overflow-y-auto lg:pr-1">

      {/* Tab 0: Pending Admin Approval (Paid Online Orders) */}
      {tab === 'pending_approval' && (
        <div className="space-y-3">
          {pendingApprovalOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
              No paid orders waiting for approval right now.
            </div>
          ) : (
            pendingApprovalOrders.map((order) => (
              <div
                key={order.order_number}
                className="bg-white rounded-2xl border border-amber-300 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-extrabold text-lg text-slate-900">
                      {order.order_number}
                    </span>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="text-sm text-slate-600">
                    {order.original_filename} • {order.page_count}p × {order.copies} ({order.color_mode.toUpperCase()} / {order.paper_size.toUpperCase()}) • Kiosk: {order.kiosk_id}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="text-xl font-extrabold text-slate-900 mr-1">₹{order.total_price_inr}</div>
                  <button
                    type="button"
                    disabled={busyOrder === order.order_number}
                    onClick={() => handleApprovePrint(order.order_number)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{t.approvePrintBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyOrder === order.order_number}
                    onClick={() => handleCancel(order.order_number)}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 font-semibold text-sm cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>{t.cancelRefundBtn}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 1: Pending Cash */}
      {tab === 'pending_cash' && (
        <div className="space-y-3">
          {pendingCashOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
              No pending cash orders right now.
            </div>
          ) : (
            pendingCashOrders.map((order) => (
              <div
                key={order.order_number}
                className="bg-white rounded-2xl border border-orange-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-extrabold text-lg text-slate-900">
                      {order.order_number}
                    </span>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="text-sm text-slate-600">
                    {order.original_filename} • {order.page_count}p × {order.copies} ({order.color_mode.toUpperCase()} / {order.paper_size.toUpperCase()}) • Kiosk: {order.kiosk_id}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-xl font-extrabold text-slate-900">₹{order.total_price_inr}</div>
                  <button
                    type="button"
                    disabled={busyOrder === order.order_number}
                    onClick={() => handleConfirmCash(order.order_number)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t.confirmCashBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyOrder === order.order_number}
                    onClick={() => handleCancel(order.order_number)}
                    className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-700 font-semibold text-sm cursor-pointer"
                  >
                    {t.cancelRefundBtn}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab: Failed Jobs (One-Click Retry) */}
      {tab === 'failed_jobs' && (
        <div className="space-y-3">
          {failedOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
              No failed print jobs right now.
            </div>
          ) : (
            failedOrders.map((order) => (
              <div
                key={order.order_number}
                className="bg-white rounded-2xl border-2 border-red-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-slate-900">{order.order_number}</span>
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-xs font-bold">
                      Failed
                    </span>
                    <span className="text-xs text-slate-500">{order.kiosk_id}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-700">{order.original_filename}</div>
                  <div className="text-xs text-slate-500">
                    {order.page_count}p • {order.color_mode.toUpperCase()} • {order.paper_size} • {order.copies}x •{' '}
                    <span className="font-bold text-slate-900">₹{order.total_price_inr}</span>
                  </div>
                  {order.failure_reason && (
                    <div className="text-xs text-red-600 line-clamp-2 max-w-xl">{order.failure_reason}</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyOrder === order.order_number}
                    onClick={() => handleReprint(order.order_number)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{busyOrder === order.order_number ? 'Printing...' : 'Retry Print'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyOrder === order.order_number}
                    onClick={() => handleCancel(order.order_number)}
                    className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-700 font-semibold text-sm cursor-pointer"
                  >
                    {t.cancelRefundBtn}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: All Orders with Filters */}
      {tab === 'all_orders' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="">{t.filterStatus}: {t.allOption}</option>
              {Object.keys(t.statuses).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={filters.paymentMethod}
              onChange={(e) => setFilters({ ...filters, paymentMethod: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="">{t.filterPayment}: {t.allOption}</option>
              <option value="online_upi">Online UPI</option>
              <option value="cash_counter">Cash Counter</option>
            </select>
            <select
              value={filters.kioskId}
              onChange={(e) => setFilters({ ...filters, kioskId: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="">{t.filterKiosk}: {t.allOption}</option>
              {kiosks.map((k) => (
                <option key={k.id} value={k.id}>{k.name}</option>
              ))}
            </select>
            <input
              type="date"
              value={filters.date}
              onChange={(e) => setFilters({ ...filters, date: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Kiosk</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o.order_number} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">
                      {o.order_number}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 truncate max-w-[180px]">
                        {o.original_filename}
                      </div>
                      <div className="text-xs text-slate-500">
                        {o.page_count}p × {o.copies} • {o.color_mode.toUpperCase()} {o.paper_size.toUpperCase()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{o.kiosk_id}</td>
                    <td className="px-4 py-3 font-bold">₹{o.total_price_inr}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      {o.status === 'Pending cash confirmation' && (
                        <button
                          type="button"
                          onClick={() => handleConfirmCash(o.order_number)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          {t.confirmCashBtn}
                        </button>
                      )}
                      {(o.status === 'Failed' || o.status === 'Ready') && (
                        <button
                          type="button"
                          onClick={() => handleReprint(o.order_number)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {o.status === 'Failed' ? 'Retry' : t.reprintBtn}
                        </button>
                      )}
                      {o.status !== 'Cancelled' && o.status !== 'Ready' && (
                        <button
                          type="button"
                          onClick={() => handleCancel(o.order_number)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-bold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {t.cancelRefundBtn}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No orders match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Printers & Kiosks + QR Generator */}
      {tab === 'printers' && (
        <div className="space-y-6">
          {/* Direct OS Printer Testing */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900 flex items-center gap-2">
                  <Printer className="w-5 h-5 text-emerald-600" />
                  <span>{t.detectedSystemPrinters || 'Direct OS Printer Testing'}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Send a real test page directly to any printer installed on this computer.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {printerMode === 'remote_worker' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-violet-600 text-white border border-violet-600">
                    🖨️ Live Worker Mode (remote_worker)
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const next = printerMode === 'local_os' ? 'demo' : 'local_os';
                      const res = await api.setPrinterMode(next);
                      setPrinterMode(res.printerMode);
                      setTestPrintMsg({
                        type: 'ok',
                        text:
                          res.printerMode === 'local_os'
                            ? 'Direct OS Printing ENABLED for customer orders.'
                            : 'Switched to Demo Printer Mode.',
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border ${
                      printerMode === 'local_os'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-amber-50 text-amber-900 border-amber-300'
                    }`}
                  >
                    {printerMode === 'local_os' ? 'Direct Print: ON (local_os)' : 'Direct Print: OFF (demo)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh Printers</span>
                </button>
              </div>
            </div>

            {testPrintMsg.text && (
              <div
                className={`p-3 rounded-xl text-sm font-medium border ${
                  testPrintMsg.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {testPrintMsg.text}
              </div>
            )}

            {systemPrinters.length === 0 ? (
              <div className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4 border border-slate-200">
                No OS printers detected (ensure backend server is running on Windows).
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {systemPrinters.map((sp) => (
                  <div
                    key={sp.name}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">{sp.name}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {sp.statusLabel} • {sp.portName || sp.driverName}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {kiosks[0] && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.bindKioskPrinter(kiosks[0].id, sp.name);
                            setTestPrintMsg({
                              type: 'ok',
                              text: `Bound "${sp.name}" to ${kiosks[0].name}.`,
                            });
                            await loadAll();
                          }}
                          className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                        >
                          Use for {kiosks[0].id}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!sp.isNormal || testingPrinter === sp.name}
                        onClick={async () => {
                          setTestingPrinter(sp.name);
                          setTestPrintMsg({ type: '', text: '' });
                          try {
                            const res = await api.testPrintToPrinter(sp.name);
                            setTestPrintMsg({ type: 'ok', text: res.message || `Test page sent to ${sp.name}` });
                            await loadAll();
                          } catch (err) {
                            setTestPrintMsg({ type: 'error', text: err.message });
                          } finally {
                            setTestingPrinter('');
                          }
                        }}
                        className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {testingPrinter === sp.name ? 'Printing...' : 'Send Test Print'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {kiosks.map((kiosk) => {
              const origin =
                systemInfo?.publicUrl ||
                (window.location.hostname === 'localhost' &&
                systemInfo?.lanIp &&
                systemInfo.lanIp !== 'localhost'
                  ? `${window.location.protocol}//${systemInfo.lanIp}:${window.location.port}`
                  : window.location.origin);
              const kioskUrl = `${origin}/?kiosk=${encodeURIComponent(kiosk.id)}`;
              return (
                <div
                  key={kiosk.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row gap-5 justify-between"
                >
                  <div className="space-y-3 flex-1">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-400">{kiosk.id}</span>
                        <PrinterStatusBadge status={kiosk.printer_status} printerMode={printerMode} compact />
                      </div>
                      <h3 className="font-bold text-lg text-slate-900">{kiosk.name}</h3>
                      <div className="text-sm text-slate-600">{kiosk.location}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{kiosk.printer_name}</div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">
                        Printer Status
                      </label>
                      <select
                        value={kiosk.printer_status}
                        onChange={(e) => handlePrinterStatus(kiosk.id, e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                      >
                        <option value="online">Online (Ready)</option>
                        <option value="offline">Offline</option>
                        <option value="paper_jam">Paper Jam</option>
                        <option value="error">Print Failure / Error</option>
                      </select>
                    </div>

                    <div className="text-xs text-slate-500 break-all">
                      URL: <span className="font-mono text-emerald-700">{kioskUrl}</span>
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-center bg-white p-3 rounded-xl border border-slate-200 shrink-0 gap-2">
                    <QRCodeSVG value={kioskUrl} size={132} includeMargin bgColor="#ffffff" fgColor="#000000" />
                    <span className="text-[11px] text-slate-500 text-center max-w-[130px]">
                      {t.downloadQrHint}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/poster/${encodeURIComponent(kiosk.id)}`)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{t.printWallPosterBtn}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleCreateKiosk}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
          >
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-5 h-5 text-emerald-600" />
              <span>{t.addKioskTitle}</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={newKiosk.name}
                onChange={(e) => setNewKiosk({ ...newKiosk, name: e.target.value })}
                placeholder={t.kioskNamePlaceholder}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                value={newKiosk.location}
                onChange={(e) => setNewKiosk({ ...newKiosk, location: e.target.value })}
                placeholder={t.kioskLocPlaceholder}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                value={newKiosk.printerName}
                onChange={(e) => setNewKiosk({ ...newKiosk, printerName: e.target.value })}
                placeholder={t.printerNamePlaceholder}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
            >
              {t.createKioskBtn}
            </button>
          </form>
        </div>
      )}

      {/* Tab: Pricing Settings */}
      {tab === 'pricing' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4 max-w-xl">
          <div>
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-emerald-600" />
              <span>Per-Page Print Pricing (₹)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes apply immediately to all new customer orders and rate cards.
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingPricing(true);
              setPricingMsg({ type: '', text: '' });
              try {
                const res = await api.updatePricing(pricing);
                if (res?.pricing) setPricing(res.pricing);
                setPricingMsg({ type: 'ok', text: 'Pricing updated successfully!' });
              } catch (err) {
                setPricingMsg({ type: 'err', text: err.message || 'Failed to update pricing.' });
              } finally {
                setSavingPricing(false);
              }
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">B&amp;W • A4 (₹/page)</label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="0.5"
                  required
                  value={pricing.bw.a4}
                  onChange={(e) => setPricing({ ...pricing, bw: { ...pricing.bw, a4: e.target.value } })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">B&amp;W • A3 (₹/page)</label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="0.5"
                  required
                  value={pricing.bw.a3}
                  onChange={(e) => setPricing({ ...pricing, bw: { ...pricing.bw, a3: e.target.value } })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Color • A4 (₹/page)</label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="0.5"
                  required
                  value={pricing.color.a4}
                  onChange={(e) => setPricing({ ...pricing, color: { ...pricing.color, a4: e.target.value } })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Color • A3 (₹/page)</label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="0.5"
                  required
                  value={pricing.color.a3}
                  onChange={(e) => setPricing({ ...pricing, color: { ...pricing.color, a3: e.target.value } })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900"
                />
              </div>
            </div>

            {pricingMsg.text && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold ${
                  pricingMsg.type === 'ok'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border border-red-200 text-red-700'
                }`}
              >
                {pricingMsg.text}
              </div>
            )}

            <button
              type="submit"
              disabled={savingPricing}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
            >
              {savingPricing ? 'Saving...' : 'Save Pricing'}
            </button>
          </form>
        </div>
      )}

      {/* Tab 4: Audit Log */}
      {tab === 'audit' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                    {log.created_at}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{log.actor}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-emerald-700">{log.action}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {log.target_type}:{log.target_id}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </div>
      </div>

      {showCalendar && (() => {
        const year = calendarMonth.getFullYear();
        const month = calendarMonth.getMonth();
        const firstDay = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const monthLabel = calendarMonth.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
        const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
        let monthTotal = 0;
        let monthOrders = 0;
        for (const [k, v] of Object.entries(dailyCollections)) {
          if (k.startsWith(monthPrefix)) {
            monthTotal += v.total;
            monthOrders += v.count;
          }
        }
        const cells = [];
        for (let i = 0; i < firstDay; i += 1) cells.push(null);
        for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3"
            onClick={() => setShowCalendar(false)}
          >
            <div
              className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-4 sm:p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2">
                    <Calendar className="w-5 h-5 text-emerald-600" />
                    <span>Daily Collection Calendar</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {monthLabel}: <span className="font-bold text-emerald-700">₹{monthTotal}</span> ({monthOrders} paid orders)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCalendar(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                  aria-label="Close calendar"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center justify-between bg-slate-50 rounded-xl px-3 py-2 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setCalendarMonth(new Date(year, month - 1, 1))}
                  className="p-1.5 rounded-lg hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-sm text-slate-800">{monthLabel}</span>
                <button
                  type="button"
                  onClick={() => setCalendarMonth(new Date(year, month + 1, 1))}
                  className="p-1.5 rounded-lg hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-500">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                  <div key={day} className="py-1">{day}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {cells.map((day, idx) => {
                  if (!day) return <div key={`empty-${idx}`} className="h-14 rounded-xl bg-slate-50/40" />;
                  const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const info = dailyCollections[key];
                  const hasRev = info && info.total > 0;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setFilters((prev) => ({ ...prev, date: key }));
                        setTab('all_orders');
                        setShowCalendar(false);
                      }}
                      title={info ? `${key}: ₹${info.total} (${info.count} orders)` : `${key}: ₹0`}
                      className={`h-14 rounded-xl border p-1 flex flex-col items-center justify-between transition cursor-pointer ${
                        hasRev
                          ? 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-[11px] font-bold text-slate-700 self-start">{day}</span>
                      <span
                        className={`text-[10px] sm:text-xs font-extrabold truncate max-w-full ${
                          hasRev ? 'text-emerald-700' : 'text-slate-300'
                        }`}
                      >
                        {hasRev ? `₹${info.total}` : '₹0'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {showNotes && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => setShowNotes(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-4 sm:p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2">
                <StickyNote className="w-5 h-5 text-amber-600" />
                <span>Quick Notes (नोटबुक)</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowNotes(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const text = noteInput.trim();
                if (!text) return;
                try {
                  const res = await api.addAdminNote({ date: noteDate, text });
                  const next = res?.notes || [];
                  setNotes(next);
                  localStorage.setItem('csc_admin_notes_v1', JSON.stringify(next));
                  setNoteInput('');
                } catch {
                  // ignore
                }
              }}
              className="space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <span>Date:</span>
                  <input
                    type="date"
                    value={noteDate}
                    onChange={(e) => setNoteDate(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-800"
                  />
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setNoteFilterDate('selected')}
                    className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                      noteFilterDate === 'selected'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    This Date
                  </button>
                  <button
                    type="button"
                    onClick={() => setNoteFilterDate('all')}
                    className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                      noteFilterDate === 'all'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    All Dates ({notes.length})
                  </button>
                </div>
              </div>

              <textarea
                rows={3}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="यहाँ कोई भी नोट लिखें (जैसे: उधार, टोनर, पेपर या कोई रिमाइंडर)..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-amber-500"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold cursor-pointer transition"
                >
                  + Save Note
                </button>
              </div>
            </form>

            <div className="max-h-64 overflow-y-auto space-y-2">
              {(() => {
                const visibleNotes =
                  noteFilterDate === 'all'
                    ? notes
                    : notes.filter((n) => (n.date || '') === noteDate);
                if (visibleNotes.length === 0) {
                  return (
                    <div className="text-center py-6 text-xs text-slate-400">
                      {noteFilterDate === 'all'
                        ? 'अभी कोई नोट नहीं है।'
                        : `${noteDate} के लिए कोई नोट नहीं है।`}
                    </div>
                  );
                }
                return visibleNotes.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      {n.date && (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-amber-200/70 text-amber-900 text-[10px] font-bold">
                          {n.date}
                        </span>
                      )}
                      <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{n.text}</p>
                      <div className="text-[10px] text-slate-500">{n.createdAt}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await api.deleteAdminNote(n.id);
                          const next = res?.notes || [];
                          setNotes(next);
                          localStorage.setItem('csc_admin_notes_v1', JSON.stringify(next));
                        } catch {
                          // ignore
                        }
                      }}
                      className="p-1.5 rounded-lg hover:bg-red-100 text-red-600 cursor-pointer shrink-0"
                      aria-label="Delete note"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
