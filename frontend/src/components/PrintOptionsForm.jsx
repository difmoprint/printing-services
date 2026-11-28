import React from 'react';
import { Minus, Plus, Clock, IndianRupee, ArrowRight, ArrowLeft } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function PrintOptionsForm({
  options,
  setOptions,
  quote,
  onBack,
  onNext,
  loading,
}) {
  const { t } = useLanguage();

  const OptionButton = ({ active, onClick, title, subtitle }) => (
    <button
      type="button"
      onClick={onClick}
      className={`p-3.5 sm:p-4 rounded-xl border-2 text-left transition cursor-pointer ${
        active
          ? 'border-emerald-600 bg-emerald-50 text-emerald-950 shadow-xs'
          : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800'
      }`}
    >
      <div className="font-bold text-sm sm:text-base">{title}</div>
      {subtitle && <div className="text-xs text-slate-500 mt-0.5">{subtitle}</div>}
    </button>
  );

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
        <h2 className="text-lg sm:text-xl font-bold text-slate-900">{t.optionsTitle}</h2>

        {/* Color Mode */}
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-2">
            {t.colorModeLabel}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <OptionButton
              active={options.colorMode === 'bw'}
              onClick={() => setOptions({ ...options, colorMode: 'bw' })}
              title={t.bwOption}
              subtitle={t.bwPriceHint}
            />
            <OptionButton
              active={options.colorMode === 'color'}
              onClick={() => setOptions({ ...options, colorMode: 'color' })}
              title={t.colorOption}
              subtitle={t.colorPriceHint}
            />
          </div>
        </div>

        {/* Paper Size */}
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-2">
            {t.paperSizeLabel}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <OptionButton
              active={options.paperSize === 'a4'}
              onClick={() => setOptions({ ...options, paperSize: 'a4' })}
              title={t.a4Option}
            />
            <OptionButton
              active={options.paperSize === 'a3'}
              onClick={() => setOptions({ ...options, paperSize: 'a3' })}
              title={t.a3Option}
            />
          </div>
        </div>

        {/* Sides */}
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-2">
            {t.sidesLabel}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <OptionButton
              active={options.sides === 'single'}
              onClick={() => setOptions({ ...options, sides: 'single' })}
              title={t.singleSided}
            />
            <OptionButton
              active={options.sides === 'double'}
              onClick={() => setOptions({ ...options, sides: 'double' })}
              title={t.doubleSided}
            />
          </div>
        </div>

        {/* Copies */}
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-2">
            {t.copiesLabel}
          </label>
          <div className="inline-flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl p-1.5">
            <button
              type="button"
              onClick={() =>
                setOptions({ ...options, copies: Math.max(1, options.copies - 1) })
              }
              className="w-11 h-11 rounded-lg bg-white border border-slate-300 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
              aria-label="Decrease copies"
            >
              <Minus className="w-5 h-5" />
            </button>
            <span className="w-12 text-center text-xl font-bold text-slate-900">
              {options.copies}
            </span>
            <button
              type="button"
              onClick={() =>
                setOptions({ ...options, copies: Math.min(100, options.copies + 1) })
              }
              className="w-11 h-11 rounded-lg bg-white border border-slate-300 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
              aria-label="Increase copies"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live Quote Summary */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-3">
          {t.summaryTitle}
        </div>
        <div className="grid grid-cols-3 gap-3 mb-5">
          <div>
            <div className="text-xs text-slate-300">{t.totalPagesToPrint}</div>
            <div className="text-lg sm:text-xl font-bold">
              {quote.pageCount * quote.copies}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-300 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              <span>{t.estimatedTime}</span>
            </div>
            <div className="text-lg sm:text-xl font-bold">
              ~{quote.estimatedSeconds} {t.secondsUnit}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-300">{t.totalPrice}</div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-400 flex items-center">
              <IndianRupee className="w-5 h-5" />
              <span>{quote.totalPriceInr}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onBack}
            className="sm:w-1/3 py-3.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 font-semibold flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.backBtn}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onNext}
            className="sm:w-2/3 py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-base flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
          >
            <span>{t.proceedToPayment}</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
