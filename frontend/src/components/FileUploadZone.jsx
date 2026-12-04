import React, { useRef } from 'react';
import { UploadCloud, FileText, AlertCircle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

const ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

export default function FileUploadZone({ maxFileSizeMb = 20, onFileSelected, error, setError, loading }) {
  const { t } = useLanguage();
  const inputRef = useRef(null);

  const handleFiles = (fileList) => {
    setError('');
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    if (files.length > 20) {
      setError('Maximum 20 files allowed at once.');
      return;
    }
    for (const file of files) {
      if (!ALLOWED_TYPES.has(file.type)) {
        setError(t.invalidFileType);
        return;
      }
      if (file.size > maxFileSizeMb * 1024 * 1024) {
        setError(t.fileTooLarge);
        return;
      }
    }
    onFileSelected(files);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
      <h2 className="text-lg sm:text-xl font-bold text-slate-900 mb-1">{t.uploadTitle}</h2>
      <p className="text-sm text-slate-600 mb-4">{t.uploadDesc}</p>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <button
        type="button"
        disabled={loading}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFiles(e.dataTransfer.files);
        }}
        className="w-full border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 rounded-2xl p-8 sm:p-10 flex flex-col items-center justify-center text-center gap-3 cursor-pointer transition disabled:opacity-60"
      >
        <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
          <UploadCloud className="w-8 h-8" />
        </div>
        <div className="text-base sm:text-lg font-semibold text-slate-800">
          {t.dragDropOrClick}
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-slate-500 bg-white px-3 py-1 rounded-full border border-slate-200">
          <FileText className="w-3.5 h-3.5" />
          <span>PDF, JPG, PNG • Max {maxFileSizeMb} MB</span>
        </div>
      </button>

      {error && (
        <div className="mt-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
