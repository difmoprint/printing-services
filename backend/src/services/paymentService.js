const crypto = require('crypto');
const config = require('../config');

async function createPaymentOrder(order) {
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
