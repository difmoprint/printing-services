const crypto = require('crypto');
const config = require('../config');

async function createPaymentOrder(order) {
  if (config.paymentMode === 'razorpay') {
    if (!config.razorpayKeyId || !config.razorpayKeySecret) {
      throw new Error('Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.');
    }

    const amountPaise = Math.max(100, Math.round(Number(order.total_price_inr) * 100));
    const auth = Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64');

    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: String(order.order_number).slice(0, 40),
        notes: {
        order_number: order.order_number,
        kiosk_id: order.kiosk_id,
      },
      }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.id) {
    throw new Error(data?.error?.description || `Razorpay order creation failed (${resp.status}).`);
  }

  return {
    mode: 'razorpay',
    keyId: config.razorpayKeyId,
    gatewayOrderId: data.id,
    amountInr: order.total_price_inr,
    amountPaise: data.amount,
    currency: data.currency || 'INR',
    orderNumber: order.order_number,
  };
}

const gatewayOrderId = `demo_ord_${order.order_number}_${crypto.randomBytes(4).toString('hex')}`;
const serverChallenge = crypto
  .createHmac('sha256', config.jwtSecret)
  .update(`${gatewayOrderId}:${order.order_number}:${order.total_price_inr}`)
  .digest('hex');

return {
  mode: config.paymentMode,
  gatewayOrderId,
  amountInr: order.total_price_inr,
  currency: 'INR',
  serverChallenge,
  orderNumber: order.order_number,
};
}

function verifyPaymentServerSide({ order, gatewayOrderId, gatewayPaymentId, signature, simulateOutcome }) {
  if (simulateOutcome === 'fail') {
    return { verified: false, reason: 'Payment declined or cancelled by user.' };
  }

  if (config.paymentMode === 'razorpay') {
    if (!config.razorpayKeySecret) {
      return { verified: false, reason: 'Razorpay key secret is not configured.' };
    }
    if (!gatewayOrderId || gatewayOrderId !== order.gateway_order_id) {
      return { verified: false, reason: 'Mismatched Razorpay order ID.' };
    }
    if (!gatewayPaymentId || !signature) {
      return { verified: false, reason: 'Missing Razorpay payment ID or signature.' };
    }
    const expected = crypto
      .createHmac('sha256', config.razorpayKeySecret)
      .update(`${gatewayOrderId}|${gatewayPaymentId}`)
      .digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const sigBuf = Buffer.from(String(signature), 'utf8');
    if (expectedBuf.length !== sigBuf.length || !crypto.timingSafeEqual(expectedBuf, sigBuf)) {
      return { verified: false, reason: 'Invalid Razorpay payment signature.' };
    }
    return { verified: true, gatewayPaymentId };
  }

  if (config.paymentMode === 'demo') {
    if (!gatewayOrderId || gatewayOrderId !== order.gateway_order_id) {
      return { verified: false, reason: 'Mismatched gateway order ID.' };
    }
    const expected = crypto
      .createHmac('sha256', config.jwtSecret)
      .update(`${gatewayOrderId}:${order.order_number}:${order.total_price_inr}`)
      .digest('hex');
    if (signature && signature !== expected) {
      return { verified: false, reason: 'Invalid payment signature.' };
    }
    return {
      verified: true,
      gatewayPaymentId: gatewayPaymentId || `demo_pay_${crypto.randomBytes(5).toString('hex')}`,
    };
  }

  return { verified: false, reason: 'Live payment gateway credentials not configured.' };
}

module.exports = { createPaymentOrder, verifyPaymentServerSide };
