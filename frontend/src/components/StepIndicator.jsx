import React from 'react';
import { Check } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function StepIndicator({ currentStep }) {
  const { t } = useLanguage();
  const steps = [
    { id: 1, label: t.stepUpload },
    { id: 2, label: t.stepOptions },
    { id: 3, label: t.stepPay },
    { id: 4, label: t.stepStatus },
  ];

  return (
    <nav aria-label="Progress" className="mb-6">
      <ol className="grid grid-cols-4 gap-2">
        {steps.map((step) => {
          const isDone = currentStep > step.id;
          const isActive = currentStep === step.id;
          return (
            <li
              key={step.id}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs sm:text-sm font-semibold border transition ${
                isActive
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : isDone
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-white text-slate-400 border-slate-200'
              }`}
            >
              {isDone && <Check className="w-4 h-4 shrink-0" />}
              <span className="truncate">{step.label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
