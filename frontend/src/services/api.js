// API client with automatic fallback to clearly labeled Frontend Preview Mode
// when the backend server (:4000) is not running yet.

const STORAGE_KEY = 'csc_kiosk_preview_db_v1';

let DEFAULT_PRICING = {
  bw: { a4: 5, a3: 5 },
  color: { a4: 10, a3: 20 },
};

export function setClientPricing(pricing) {
  if (pricing?.bw && pricing?.color) {
    DEFAULT_PRICING = pricing;
  }
}

function loadPreviewDb() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // fall through
    }
  }
  const initial = {
    kiosks: [
      {
        id: 'kiosk-1',
        name: 'CSC Main Counter #1',
        location: 'Ground Floor, Main Hall',
        printer_name: 'HP LaserJet Pro M404dn',
        printer_status: 'online',
        printer_error_message: '',
        is_active: 1,
      },
      {
        id: 'kiosk-2',
        name: 'CSC Express Kiosk #2',
        location: 'Near Ration & Aadhaar Desk',
        printer_name: 'Epson EcoTank L6490',
        printer_status: 'online',
        printer_error_message: '',
        is_active: 1,
      },
    ],
    orders: [],
    auditLogs: [
      {
        id: 1,
        actor: 'system',
        action: 'PREVIEW_INIT',
        target_type: 'system',
        target_id: 'frontend',
        details: 'Initialized local preview store',
        created_at: new Date().toISOString(),
      },
    ],
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
  return initial;
}

function savePreviewDb(db) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export function computeQuoteClientPreview({ pageCount, colorMode, paperSize, sides, copies }) {
  const safePages = Math.max(1, Math.floor(Number(pageCount) || 1));
  const safeCopies = Math.min(100, Math.max(1, Math.floor(Number(copies) || 1)));
  const mode = colorMode === 'color' ? 'color' : 'bw';
  const size = paperSize === 'a3' ? 'a3' : 'a4';
  const sideMode = sides === 'double' ? 'double' : 'single';

  const unitPriceInr = DEFAULT_PRICING[mode][size];
  const totalPagesToPrint = safePages * safeCopies;
  const totalPriceInr = Number((totalPagesToPrint * unitPriceInr).toFixed(2));
  const secondsPerPage = mode === 'color' ? 8 : 4;
  const duplexOverhead = sideMode === 'double' ? Math.ceil(totalPagesToPrint / 2) * 1.5 : 0;
  const estimatedSeconds = Math.max(8, Math.round(5 + totalPagesToPrint * secondsPerPage + duplexOverhead));

  return {
    pageCount: safePages,
    colorMode: mode,
    paperSize: size,
    sides: sideMode,
    copies: safeCopies,
    unitPriceInr,
    totalPriceInr,
    estimatedSeconds,
  };
}

async function detectPdfPageCountInBrowser(file) {
  if (file.type !== 'application/pdf') return 1;
  try {
    const buf = await file.arrayBuffer();
    const text = new TextDecoder('latin1').decode(buf);
    const matches = text.match(/\/Type\s*\/Page[^s]/g);
    return matches && matches.length > 0 ? matches.length : 1;
  } catch {
    return 1;
  }
}

function getAuthToken() {
  return localStorage.getItem('csc_admin_token') || '';
}

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function tryFetch(url, options = {}) {
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (API_BASE) headers['ngrok-skip-browser-warning'] = 'true';

  const fullUrl = url.startsWith('http') ? url : `${API_BASE}${url}`;
  const res = await fetch(fullUrl, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.hasJsonBody = Boolean(data);
    throw err;
  }
  return data;
}

function isNetworkFailure(err) {
  return (
    err instanceof TypeError ||
    err?.status === 502 ||
    err?.status === 503 ||
    err?.status === 504 ||
    (err?.status === 500 && !err?.hasJsonBody)
  );
}

/**
 * Compresses large phone camera images (max 1600px, JPEG 0.84) before upload
 * so multi-photo orders upload 8-10x faster while staying crisp for A4 print.
 */
async function compressImageForPrint(file) {
  if (!file || !/^image\/(jpeg|jpg|png)$/i.test(file.type) || file.size <= 150 * 1024) {
    return file;
  }
  try {
    const img = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      image.src = url;
    });
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export const api = {
  async getSystemInfo() {
    try {
      const data = await tryFetch('/api/health');
      return { ...data, isPreviewFallback: false };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return {
        ok: true,
        paymentMode: 'demo',
        printerMode: 'demo',
        maxFileSizeMb: 20,
        isPreviewFallback: true,
      };
    }
  },

  async listKiosks() {
    try {
      return await tryFetch('/api/kiosks');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      return { kiosks: db.kiosks, isPreviewFallback: true };
    }
  },

  async getKiosk(kioskId) {
    try {
      return await tryFetch(`/api/kiosks/${encodeURIComponent(kioskId)}`);
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const kiosk = db.kiosks.find((k) => k.id === kioskId);
      if (!kiosk) throw new Error('Kiosk not found');
      return { kiosk, isPreviewFallback: true };
    }
  },

  async checkKioskPrinter(kioskId) {
    try {
      return await tryFetch(`/api/kiosks/${encodeURIComponent(kioskId)}/printer-check`);
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const kiosk = db.kiosks.find((k) => k.id === kioskId);
      if (!kiosk) return { available: false, status: 'offline', reason: 'Kiosk not found', isPreviewFallback: true };
      const available = kiosk.printer_status === 'online';
      return {
        available,
        status: kiosk.printer_status,
        reason: available ? '' : `Printer is ${kiosk.printer_status}`,
        kiosk,
        isPreviewFallback: true,
      };
    }
  },

  async createOrderUpload({ kioskId, file, files, copyCounts, colorMode, paperSize, sides, copies }) {
    const rawList = Array.isArray(files) && files.length > 0 ? files : file ? [file] : [];
    const compressedCache = new Map();
    const fileList = await Promise.all(
      rawList.map(async (f) => {
        if (compressedCache.has(f)) return compressedCache.get(f);
        const c = await compressImageForPrint(f);
        compressedCache.set(f, c);
        return c;
      })
    );
    const formData = new FormData();
    formData.append('kioskId', kioskId);
    for (const f of fileList) {
      formData.append('document', f);
    }
    if (Array.isArray(copyCounts) && copyCounts.length === fileList.length) {
      formData.append('copyCounts', JSON.stringify(copyCounts));
    }
    formData.append('colorMode', colorMode);
    formData.append('paperSize', paperSize);
    formData.append('sides', sides);
    formData.append('copies', String(copies));

    try {
      return await tryFetch('/api/orders', { method: 'POST', body: formData });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const primaryFile = fileList[0];
      const db = loadPreviewDb();
      let pageCount = 0;
      for (const f of fileList) {
        pageCount += await detectPdfPageCountInBrowser(f);
      }
      const quote = computeQuoteClientPreview({ pageCount: pageCount || 1, colorMode, paperSize, sides, copies });
      const orderNumber = `CSC-${new Date().getFullYear()}-${String(1001 + db.orders.length)}`;
      const totalSize = fileList.reduce((sum, f) => sum + (f.size || 0), 0);
      const order = {
        order_number: orderNumber,
        kiosk_id: kioskId,
        original_filename: fileList.length > 1 ? `${fileList.length} files (${fileList.map((f) => f.name).join(', ')})` : primaryFile.name,
        mime_type: fileList.length > 1 ? 'application/pdf' : primaryFile.type,
        file_size_bytes: totalSize,
        page_count: quote.pageCount,
        color_mode: quote.colorMode,
        paper_size: quote.paperSize,
        sides: quote.sides,
        copies: quote.copies,
        unit_price_inr: quote.unitPriceInr,
        total_price_inr: quote.totalPriceInr,
        estimated_seconds: quote.estimatedSeconds,
        payment_method: null,
        payment_status: 'unpaid',
        status: 'Uploaded',
        failure_reason: '',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      db.orders.unshift(order);
      savePreviewDb(db);
      return { order, isPreviewFallback: true };
    }
  },

  async updateOrderOptions(orderNumber, { colorMode, paperSize, sides, copies }) {
    try {
      return await tryFetch(`/api/orders/${encodeURIComponent(orderNumber)}/options`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ colorMode, paperSize, sides, copies }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const idx = db.orders.findIndex((o) => o.order_number === orderNumber);
      if (idx === -1) throw new Error('Order not found');
      const existing = db.orders[idx];
      const quote = computeQuoteClientPreview({
        pageCount: existing.page_count,
        colorMode,
        paperSize,
        sides,
        copies,
      });
      db.orders[idx] = {
        ...existing,
        color_mode: quote.colorMode,
        paper_size: quote.paperSize,
        sides: quote.sides,
        copies: quote.copies,
        unit_price_inr: quote.unitPriceInr,
        total_price_inr: quote.totalPriceInr,
        estimated_seconds: quote.estimatedSeconds,
        updated_at: new Date().toISOString(),
      };
      savePreviewDb(db);
      return { order: db.orders[idx], isPreviewFallback: true };
    }
  },

  async initiateOnlinePayment(orderNumber) {
    try {
      return await tryFetch(`/api/orders/${encodeURIComponent(orderNumber)}/pay/online`, {
        method: 'POST',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      order.payment_method = 'online_upi';
      order.payment_status = 'pending_verification';
      order.status = 'Awaiting payment';
      order.updated_at = new Date().toISOString();
      savePreviewDb(db);
      return {
        mode: 'demo',
        isDemo: true,
        gatewayOrderId: `demo_order_${Date.now()}`,
        serverChallenge: 'preview_challenge_token',
        amountPaise: Math.round(order.total_price_inr * 100),
        currency: 'INR',
        isPreviewFallback: true,
      };
    }
  },

  async verifyOnlinePayment(orderNumber, payload) {
    try {
      return await tryFetch(`/api/orders/${encodeURIComponent(orderNumber)}/pay/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      if (payload.simulateOutcome === 'fail') {
        order.payment_status = 'failed';
        order.status = 'Awaiting payment';
        savePreviewDb(db);
        throw new Error('Simulated UPI payment failure.');
      }
      const kiosk = db.kiosks.find((k) => k.id === order.kiosk_id);
      const approvalMode = db.printApprovalMode || 'manual';
      order.payment_status = 'paid';
      order.gateway_payment_id = `demo_pay_${Date.now()}`;
      if (approvalMode === 'manual') {
        order.status = 'Pending admin approval';
      } else if (kiosk && kiosk.printer_status !== 'online') {
        order.status = 'Failed';
        order.failure_reason = `Printer ${kiosk.printer_status}`;
      } else {
        order.status = 'Printing';
        setTimeout(() => {
          const latest = loadPreviewDb();
          const target = latest.orders.find((o) => o.order_number === orderNumber);
          if (target && target.status === 'Printing') {
            target.status = 'Ready';
            target.updated_at = new Date().toISOString();
            savePreviewDb(latest);
          }
        }, 4000);
      }
      order.updated_at = new Date().toISOString();
      savePreviewDb(db);
      return { verified: true, order, isPreviewFallback: true };
    }
  },

  async selectCashPayment(orderNumber) {
    try {
      return await tryFetch(`/api/orders/${encodeURIComponent(orderNumber)}/pay/cash`, {
        method: 'POST',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      order.payment_method = 'cash_counter';
      order.payment_status = 'pending_cash';
      order.status = 'Pending cash confirmation';
      order.updated_at = new Date().toISOString();
      savePreviewDb(db);
      return { order, isPreviewFallback: true };
    }
  },

  async getOrder(orderNumber) {
    try {
      return await tryFetch(`/api/orders/${encodeURIComponent(orderNumber)}`);
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      const kiosk = db.kiosks.find((k) => k.id === order.kiosk_id);
      return { order, kiosk, isPreviewFallback: true };
    }
  },

  // Admin APIs
  async adminLogin(username, password) {
    try {
      const res = await tryFetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      localStorage.setItem('csc_admin_token', res.token);
      return res;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      if (username === 'operator' && password === 'csc-operator-123') {
        const token = 'preview_admin_token';
        localStorage.setItem('csc_admin_token', token);
        const db = loadPreviewDb();
        db.auditLogs.unshift({
          id: Date.now(),
          actor: username,
          action: 'ADMIN_LOGIN',
          target_type: 'operator',
          target_id: username,
          details: 'Logged in (Preview Mode)',
          created_at: new Date().toISOString(),
        });
        savePreviewDb(db);
        return { token, username, role: 'admin', isPreviewFallback: true };
      }
      throw new Error('Invalid credentials (Preview demo: operator / csc-operator-123)');
    }
  },

  async getAdminNotes() {
    try {
      return await tryFetch('/api/admin/notes');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      try {
        const saved = localStorage.getItem('csc_admin_notes_v1');
        return { notes: saved ? JSON.parse(saved) : [] };
      } catch {
        return { notes: [] };
      }
    }
  },

  async addAdminNote({ date, text }) {
    try {
      return await tryFetch('/api/admin/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, text }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const saved = localStorage.getItem('csc_admin_notes_v1');
      const existing = saved ? JSON.parse(saved) : [];
      const next = [{ id: String(Date.now()), date, text, createdAt: new Date().toLocaleString('en-IN') }, ...existing];
      localStorage.setItem('csc_admin_notes_v1', JSON.stringify(next));
      return { notes: next };
    }
  },

  async deleteAdminNote(id) {
    try {
      return await tryFetch(`/api/admin/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const saved = localStorage.getItem('csc_admin_notes_v1');
      const existing = saved ? JSON.parse(saved) : [];
      const next = existing.filter((n) => String(n.id) !== String(id));
      localStorage.setItem('csc_admin_notes_v1', JSON.stringify(next));
      return { notes: next };
    }
  },

  async getAdminSummary() {
    try {
      return await tryFetch('/api/admin/summary');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const today = new Date().toISOString().slice(0, 10);
      const todayOrders = db.orders.filter((o) => (o.created_at || '').startsWith(today));
      return {
        todayOrders: todayOrders.filter((o) => ['Completed', 'Printed', 'Collected'].includes(o.status)).length,
        todayRevenue: todayOrders
          .filter((o) => o.payment_status === 'paid')
          .reduce((acc, o) => acc + Number(o.total_price_inr || 0), 0),
        pendingCash: db.orders.filter((o) => o.status === 'Pending cash confirmation').length,
        pendingApproval: db.orders.filter((o) => o.status === 'Pending admin approval').length,
        failedJobs: db.orders.filter((o) => o.status === 'Failed').length,
        printApprovalMode: db.printApprovalMode || 'manual',
        isPreviewFallback: true,
      };
    }
  },

  async getAdminOrders(filters = {}) {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    try {
      return await tryFetch(`/api/admin/orders?${params.toString()}`);
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      let orders = [...db.orders];
      if (filters.status) orders = orders.filter((o) => o.status === filters.status);
      if (filters.paymentMethod) orders = orders.filter((o) => o.payment_method === filters.paymentMethod);
      if (filters.kioskId) orders = orders.filter((o) => o.kiosk_id === filters.kioskId);
      if (filters.date) orders = orders.filter((o) => (o.created_at || '').startsWith(filters.date));
      return { orders, isPreviewFallback: true };
    }
  },

  async updateAdminSettings(printApprovalMode) {
    try {
      return await tryFetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printApprovalMode }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      db.printApprovalMode = printApprovalMode === 'automatic' ? 'automatic' : 'manual';
      savePreviewDb(db);
      return { printApprovalMode: db.printApprovalMode, isPreviewFallback: true };
    }
  },

  async approvePrintOrder(orderNumber) {
    try {
      return await tryFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}/approve-print`, {
        method: 'POST',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      const kiosk = db.kiosks.find((k) => k.id === order.kiosk_id);
      if (kiosk && kiosk.printer_status !== 'online') {
        order.status = 'Failed';
        order.failure_reason = `Printer ${kiosk.printer_status}`;
      } else {
        order.status = 'Printing';
        setTimeout(() => {
          const latest = loadPreviewDb();
          const target = latest.orders.find((o) => o.order_number === orderNumber);
          if (target && target.status === 'Printing') {
            target.status = 'Ready';
            target.updated_at = new Date().toISOString();
            savePreviewDb(latest);
          }
        }, 4000);
      }
      order.updated_at = new Date().toISOString();
      savePreviewDb(db);
      return { order, isPreviewFallback: true };
    }
  },

  async confirmCashOrder(orderNumber) {
    try {
      return await tryFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}/confirm-cash`, {
        method: 'POST',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      order.payment_status = 'paid';
      order.cash_confirmed_by = 'operator';
      order.cash_confirmed_at = new Date().toISOString();
      const kiosk = db.kiosks.find((k) => k.id === order.kiosk_id);
      if (kiosk && kiosk.printer_status !== 'online') {
        order.status = 'Failed';
        order.failure_reason = `Printer ${kiosk.printer_status}`;
      } else {
        order.status = 'Printing';
        setTimeout(() => {
          const latest = loadPreviewDb();
          const target = latest.orders.find((o) => o.order_number === orderNumber);
          if (target && target.status === 'Printing') {
            target.status = 'Ready';
            target.updated_at = new Date().toISOString();
            savePreviewDb(latest);
          }
        }, 4000);
      }
      db.auditLogs.unshift({
        id: Date.now(),
        actor: 'operator',
        action: 'CONFIRM_CASH',
        target_type: 'order',
        target_id: orderNumber,
        details: `Confirmed ₹${order.total_price_inr}`,
        created_at: new Date().toISOString(),
      });
      savePreviewDb(db);
      return { order, isPreviewFallback: true };
    }
  },

  async reprintOrder(orderNumber) {
    try {
      return await tryFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}/reprint`, {
        method: 'POST',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      order.status = 'Printing';
      order.failure_reason = '';
      setTimeout(() => {
        const latest = loadPreviewDb();
        const target = latest.orders.find((o) => o.order_number === orderNumber);
        if (target && target.status === 'Printing') {
          target.status = 'Ready';
          target.updated_at = new Date().toISOString();
          savePreviewDb(latest);
        }
      }, 3500);
      db.auditLogs.unshift({
        id: Date.now(),
        actor: 'operator',
        action: 'REPRINT_ORDER',
        target_type: 'order',
        target_id: orderNumber,
        details: 'Reprint triggered',
        created_at: new Date().toISOString(),
      });
      savePreviewDb(db);
      return { order, isPreviewFallback: true };
    }
  },

  async cancelOrder(orderNumber, reason = 'Cancelled by operator') {
    try {
      return await tryFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const order = db.orders.find((o) => o.order_number === orderNumber);
      if (!order) throw new Error('Order not found');
      order.status = 'Cancelled';
      if (order.payment_status === 'paid') order.payment_status = 'refunded';
      order.failure_reason = reason;
      db.auditLogs.unshift({
        id: Date.now(),
        actor: 'operator',
        action: 'CANCEL_ORDER',
        target_type: 'order',
        target_id: orderNumber,
        details: reason,
        created_at: new Date().toISOString(),
      });
      savePreviewDb(db);
      return { order, isPreviewFallback: true };
    }
  },

  async updatePrinterStatus(kioskId, printerStatus, printerErrorMessage = '') {
    try {
      return await tryFetch(`/api/admin/kiosks/${encodeURIComponent(kioskId)}/printer-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printerStatus, printerErrorMessage }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const kiosk = db.kiosks.find((k) => k.id === kioskId);
      if (!kiosk) throw new Error('Kiosk not found');
      kiosk.printer_status = printerStatus;
      kiosk.printer_error_message = printerErrorMessage;
      db.auditLogs.unshift({
        id: Date.now(),
        actor: 'operator',
        action: 'PRINTER_STATUS_CHANGE',
        target_type: 'kiosk',
        target_id: kioskId,
        details: `${printerStatus} ${printerErrorMessage}`.trim(),
        created_at: new Date().toISOString(),
      });
      savePreviewDb(db);
      return { kiosk, isPreviewFallback: true };
    }
  },

  async createKiosk({ name, location, printerName }) {
    try {
      return await tryFetch('/api/admin/kiosks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, location, printerName }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      const id = `kiosk-${db.kiosks.length + 1}`;
      const kiosk = {
        id,
        name,
        location,
        printer_name: printerName,
        printer_status: 'online',
        printer_error_message: '',
        is_active: 1,
      };
      db.kiosks.push(kiosk);
      db.auditLogs.unshift({
        id: Date.now(),
        actor: 'operator',
        action: 'CREATE_KIOSK',
        target_type: 'kiosk',
        target_id: id,
        details: name,
        created_at: new Date().toISOString(),
      });
      savePreviewDb(db);
      return { kiosk, isPreviewFallback: true };
    }
  },

  async getAuditLogs() {
    try {
      return await tryFetch('/api/admin/audit-logs');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const db = loadPreviewDb();
      return { logs: db.auditLogs, isPreviewFallback: true };
    }
  },

  async getSystemPrinters() {
    try {
      return await tryFetch('/api/admin/system-printers');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return { printers: [], printerMode: 'demo', isPreviewFallback: true };
    }
  },

  async testPrintToPrinter(printerName) {
    return tryFetch('/api/admin/system-printers/test-print', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ printerName }),
    });
  },

  async setPrinterMode(mode) {
    return tryFetch('/api/admin/printer-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
  },

  async bindKioskPrinter(kioskId, printerName) {
    return tryFetch(`/api/admin/kiosks/${encodeURIComponent(kioskId)}/printer-name`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ printerName }),
    });
  },

  async printKioskPoster(kioskId, kioskUrl, imageDataUrl) {
    return tryFetch(`/api/admin/kiosks/${encodeURIComponent(kioskId)}/print-poster`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kioskUrl, imageDataUrl }),
    });
  },

  async updatePricing(pricing) {
    const res = await tryFetch('/api/admin/pricing', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pricing),
    });
    if (res?.pricing) setClientPricing(res.pricing);
    return res;
  },
};
