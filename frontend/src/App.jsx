import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { LanguageProvider } from './i18n/LanguageContext';
import { api } from './services/api';
import Header from './components/Header';
import LandingPage from './pages/LandingPage';
import KioskOrderPage from './pages/KioskOrderPage';
import OrderStatusPage from './pages/OrderStatusPage';
import AdminLoginPage from './pages/AdminLoginPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import WallPosterPage from './pages/WallPosterPage';

export default function App() {
  const [systemInfo, setSystemInfo] = useState(null);

  useEffect(() => {
    api.getSystemInfo().then(setSystemInfo).catch(() => {});
  }, []);

  return (
    <LanguageProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col bg-slate-50">
          <Header systemInfo={systemInfo} />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/kiosk/:kioskId" element={<KioskOrderPage systemInfo={systemInfo} />} />
              <Route path="/order/:orderNumber" element={<OrderStatusPage />} />
              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route path="/admin" element={<AdminDashboardPage systemInfo={systemInfo} />} />
              <Route path="/poster/:kioskId" element={<WallPosterPage systemInfo={systemInfo} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </BrowserRouter>
    </LanguageProvider>
  );
}
