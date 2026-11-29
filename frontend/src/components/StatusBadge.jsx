import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

const STATUS_STYLES = {
  Uploaded: 'bg-slate-100 text-slate-700 border-slate-300',
  'Awaiting payment': 'bg-amber-50 text-amber-800 border-amber-300',
  'Pending cash confirmation': 'bg-orange-50 text-orange-800 border-orange-300',
  'Pending admin approval': 'bg-amber-50 text-amber-900 border-amber-300',
  Paid: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  Printing: 'bg-teal-50 text-teal-800 border-teal-300 animate-pulse',
  Ready: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  Failed: 'bg-red-50 text-red-800 border-red-300',
  Cancelled: 'bg-slate-200 text-slate-600 border-slate-300',
};

export default function StatusBadge({ status }) {
  const { t } = useLanguage();
  const style = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-300';
  const label = t.statuses?.[status] || status;

  return (
    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs sm:text-sm font-semibold border ${style}`}>
      {label}
    </span>
  );
}
