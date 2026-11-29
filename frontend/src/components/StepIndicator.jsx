import React from 'react';
import { Check } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function StepIndicator({ currentStep }) {
  const { t } = useLanguage();
  const steps = [
    { id: 1, label: t.stepService },
    { id: 2, label: t.stepUpload },
    { id: 3, label: t.stepOptions },
    { id: 4, label: t.stepPay },
    { id: 5, label: t.stepStatus },
  ];

  const activeStep = steps.find((s) => s.id === currentStep);

  return (
    <nav aria-label="Progress" className="mb-4 sm:mb-6">
      {/* Compact mobile stepper */}
      <div className="sm:hidden bg-white rounded-xl border border-slate-200 px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1">
          {steps.map((step, idx) => {
            const isDone = currentStep > step.id;
            const isActive = currentStep === step.id;
            return (
              <React.Fragment key={step.id}>
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition ${
                    isActive
                      ? 'bg-emerald-600 text-white'
                      : isDone
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {isDone ? <Check className="w-3.5 h-3.5" /> : step.id}
                </div>
                {idx < steps.length - 1 && (
                  <div className={`h-0.5 flex-1 rounded-full ${isDone ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                )}
              </React.Fragment>
            );
          })}
        </div>
        {activeStep && (
          <div className="text-xs font-bold text-emerald-700 text-center">
            {activeStep.label}
          </div>
        )}
      </div>

      {/* Desktop stepper */}
      <ol className="hidden sm:grid grid-cols-5 gap-2">
        {steps.map((step) => {
          const isDone = currentStep > step.id;
          const isActive = currentStep === step.id;
          return (
            <li
              key={step.id}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold border transition ${
                isActive
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : isDone
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-white text-slate-400 border-slate-200'
              }`}
            >
              {isDone && <Check className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{step.label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
