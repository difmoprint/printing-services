const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

let io = null;

function initSocket(httpServer, jwtSecret) {
  io = new Server(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    socket.on('join:order', (orderNumber) => {
      if (typeof orderNumber === 'string' && orderNumber.trim()) {
        socket.join(`order:${orderNumber.trim()}`);
      }
    });

    socket.on('leave:order', (orderNumber) => {
      if (typeof orderNumber === 'string' && orderNumber.trim()) {
        socket.leave(`order:${orderNumber.trim()}`);
      }
    });

    socket.on('join:admin', (token) => {
      if (!token) return;
      try {
        jwt.verify(token, jwtSecret);
        socket.join('admin');
      } catch {
        // Invalid token; ignore
      }
    });
  });

  return io;
}

function emitOrderUpdate(order) {
  if (!io || !order) return;
  io.to(`order:${order.order_number}`).emit('order:updated', { order });
  io.to('admin').emit('order:updated', { order });
}

function emitKioskUpdate(kiosk) {
  if (!io || !kiosk) return;
  io.emit('kiosk:updated', { kiosk });
}

function emitSettingsUpdate(settings) {
  if (!io || !settings) return;
  io.to('admin').emit('settings:updated', settings);
}

module.exports = {
  initSocket,
  emitOrderUpdate,
  emitKioskUpdate,
  emitSettingsUpdate,
};
