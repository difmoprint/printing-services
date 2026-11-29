import React, { useCallback, useEffect, useState } from 'react';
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
} from 'lucide-react';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { useLanguage } from '../i18n/LanguageContext';
import StatusBadge from '../components/StatusBadge';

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

  const loadAll = useCallback(async () => {
    if (!localStorage.getItem('csc_admin_token')) {
      navigate('/admin/login');
      return;
    }
    try {
      const [sumRes, ordRes, kioskRes, logRes, sysPrinterRes] = await Promise.all([
        api.getAdminSummary(),
        api.getAdminOrders(filters),
        api.listKiosks(),
        api.getAuditLogs(),
        api.getSystemPrinters(),
      ]);
      setSummary(sumRes);
      if (sumRes?.printApprovalMode) {
        setApprovalMode(sumRes.printApprovalMode);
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

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900">{t.adminTitle}</h1>
        <div className="flex flex-wrap items-center gap-3">
          {/* Manual / Automatic Print Approval Toggle */}
          <div className="inline-flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl p-1 shadow-xs">
            <span className="text-xs font-bold text-slate-500 px-2">{t.approvalModeLabel}:</span>
            <button
              type="button"
              disabled={savingMode}
              onClick={() => handleToggleApprovalMode('manual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                approvalMode === 'manual'
                  ? 'bg-amber-500 text-white shadow-xs'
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
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.autoModeLabel}
            </button>
          </div>

          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-sm font-semibold cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t.refreshStatus}</span>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">{t.todayOrders}</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">{summary.todayOrders}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">{t.todayRevenue}</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1 flex items-center">
            <IndianRupee className="w-5 h-5" />
            <span>{summary.todayRevenue}</span>
          </div>
        </div>
        <div className="bg-orange-50 rounded-2xl border border-orange-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-orange-800">{t.pendingCashCount}</div>
          <div className="text-2xl font-extrabold text-orange-950 mt-1">{summary.pendingCash}</div>
        </div>
        <div className="bg-red-50 rounded-2xl border border-red-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-red-800">{t.failedJobsCount}</div>
          <div className="text-2xl font-extrabold text-red-950 mt-1">{summary.failedJobs}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'pending_approval', label: `${t.pendingApprovalTab} (${pendingApprovalOrders.length})`, icon: CheckCircle2 },
          { id: 'pending_cash', label: `${t.tabPendingCash} (${pendingCashOrders.length})`, icon: Banknote },
          { id: 'all_orders', label: t.tabAllOrders, icon: ClipboardList },
          { id: 'printers', label: t.tabPrinters, icon: Printer },
          { id: 'audit', label: t.tabAuditLog, icon: AlertTriangle },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer transition ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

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
                className="bg-white rounded-2xl border border-amber-300 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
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
                className="bg-white rounded-2xl border border-orange-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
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

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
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
                          {t.reprintBtn}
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
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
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
                window.location.hostname === 'localhost' &&
                systemInfo?.lanIp &&
                systemInfo.lanIp !== 'localhost'
                  ? `${window.location.protocol}//${systemInfo.lanIp}:${window.location.port}`
                  : window.location.origin;
              const kioskUrl = `${origin}/kiosk/${kiosk.id}`;
              return (
                <div
                  key={kiosk.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col sm:flex-row gap-5 justify-between"
                >
                  <div className="space-y-3 flex-1">
                    <div>
                      <div className="text-xs font-mono text-slate-400">{kiosk.id}</div>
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

                  <div className="flex flex-col items-center justify-center bg-slate-50 p-3 rounded-xl border border-slate-200 shrink-0 gap-2">
                    <QRCodeSVG value={kioskUrl} size={116} />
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
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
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

      {/* Tab 4: Audit Log */}
      {tab === 'audit' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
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
  );
}
