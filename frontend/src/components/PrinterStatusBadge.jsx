import React from 'react';

export default function PrinterStatusBadge({ status = 'online', label, compact = false, printerMode }) {
  const isDemo = printerMode === 'demo';
  const isOnline = status === 'online' && !isDemo;
  const isWarn = status === 'paper_jam';

  const pillTone = isDemo
    ? 'bg-violet-50 border-violet-200 text-violet-800'
    : isOnline
      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
      : isWarn
        ? 'bg-amber-50 border-amber-200 text-amber-800'
        : 'bg-red-50 border-red-200 text-red-800';

  const pingTone = isDemo
    ? 'bg-violet-400'
    : isOnline ? 'bg-emerald-400' : isWarn ? 'bg-amber-400' : 'bg-red-400';
  const dotTone = isDemo
    ? 'bg-violet-600'
    : isOnline ? 'bg-emerald-600' : isWarn ? 'bg-amber-600' : 'bg-red-600';

  const text = isDemo
    ? (label || 'Demo Mode')
    : label ||
      (isOnline ? 'Online' : status === 'paper_jam' ? 'Paper Jam' : status === 'error' ? 'Error' : 'Offline');

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-bold whitespace-nowrap ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${pillTone}`}
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {!isDemo && (
          <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${pingTone}`} />
        )}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${dotTone}`} />
      </span>
      <span>{text}</span>
    </span>
  );
}
