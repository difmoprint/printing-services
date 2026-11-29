import React from 'react';

export default function PrintingIllustration({ variant = 'printing' }) {
  if (variant === 'printing') {
    return (
      <div className="flex justify-center animate-pop-in" aria-hidden="true">
        <svg viewBox="0 0 180 140" className="w-40 h-32">
          {/* Top input paper */}
          <rect x="52" y="10" width="76" height="32" rx="4" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
          <line x1="64" y1="20" x2="116" y2="20" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
          <line x1="64" y1="28" x2="104" y2="28" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />

          {/* Printer body */}
          <rect x="24" y="36" width="132" height="54" rx="12" fill="#0f172a" />
          <rect x="34" y="44" width="112" height="14" rx="4" fill="#1e293b" />

          {/* Moving print head */}
          <g className="animate-print-head">
            <rect x="82" y="46" width="16" height="10" rx="2" fill="#10b981" />
          </g>

          {/* Status LED */}
          <circle cx="140" cy="70" r="4" fill="#10b981" className="animate-pulse" />
          <circle cx="128" cy="70" r="3" fill="#334155" />

          {/* Output slot */}
          <rect x="44" y="76" width="92" height="8" rx="3" fill="#020617" />

          {/* Animated printed sheet emerging */}
          <g className="animate-paper-feed">
            <rect x="50" y="78" width="80" height="46" rx="4" fill="#ffffff" stroke="#10b981" strokeWidth="2" />
            <line x1="62" y1="90" x2="118" y2="90" stroke="#10b981" strokeWidth="3" strokeLinecap="round" />
            <line x1="62" y1="100" x2="112" y2="100" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
            <line x1="62" y1="110" x2="98" y2="110" stroke="#cbd5e1" strokeWidth="3" strokeLinecap="round" />
          </g>
        </svg>
      </div>
    );
  }

  if (variant === 'pending') {
    return (
      <div className="flex justify-center animate-pop-in" aria-hidden="true">
        <svg viewBox="0 0 160 120" className="w-36 h-28 animate-float-soft">
          <rect x="42" y="16" width="68" height="86" rx="8" fill="#ffffff" stroke="#f59e0b" strokeWidth="2.5" />
          <line x1="56" y1="36" x2="96" y2="36" stroke="#fde68a" strokeWidth="4" strokeLinecap="round" />
          <line x1="56" y1="50" x2="90" y2="50" stroke="#e2e8f0" strokeWidth="4" strokeLinecap="round" />
          <line x1="56" y1="64" x2="82" y2="64" stroke="#e2e8f0" strokeWidth="4" strokeLinecap="round" />
          <circle cx="108" cy="84" r="18" fill="#f59e0b" />
          <path d="M108 75v10l6 4" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  if (variant === 'ready') {
    return (
      <div className="flex justify-center animate-pop-in" aria-hidden="true">
        <svg viewBox="0 0 160 120" className="w-36 h-28 animate-float-soft">
          <rect x="42" y="16" width="68" height="86" rx="8" fill="#ffffff" stroke="#10b981" strokeWidth="2.5" />
          <line x1="56" y1="36" x2="96" y2="36" stroke="#a7f3d0" strokeWidth="4" strokeLinecap="round" />
          <line x1="56" y1="50" x2="90" y2="50" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
          <line x1="56" y1="64" x2="82" y2="64" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
          <circle cx="108" cy="84" r="18" fill="#10b981" />
          <path d="M100 84l5 5 11-11" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  return null;
}
