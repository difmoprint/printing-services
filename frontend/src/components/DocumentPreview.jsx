import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function DocumentPreview({ file, order, onChangeFile }) {
  const { t } = useLanguage();
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const filename = order?.original_filename || file?.name || '';
  const pageCount = order?.page_count ?? 1;
  const sizeBytes = order?.file_size_bytes || file?.size || 0;
  const sizeLabel =
    sizeBytes > 1024 * 1024
      ? `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  const mime = order?.mime_type || file?.type || '';
  const isImage = mime.startsWith('image/');

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h3 className="font-bold text-slate-900 text-base sm:text-lg">{t.previewTitle}</h3>
        {onChangeFile && (
          <button
            type="button"
            onClick={onChangeFile}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 hover:text-emerald-700 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t.changeFile}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
        <div className="sm:col-span-1 bg-slate-100 rounded-xl border border-slate-200 overflow-hidden flex items-center justify-center min-h-[150px] max-h-[220px]">
          {isImage && previewUrl ? (
            <img
              src={previewUrl}
              alt={filename}
              className="max-h-[210px] w-auto object-contain"
            />
          ) : mime === 'application/pdf' && previewUrl ? (
            <iframe
              src={`${previewUrl}#toolbar=0&navpanes=0`}
              title={filename}
              className="w-full h-[200px] border-0"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-slate-500 p-4">
              {isImage ? <ImageIcon className="w-10 h-10" /> : <FileText className="w-10 h-10 text-red-500" />}
              <span className="text-xs font-medium text-center">{filename}</span>
            </div>
          )}
        </div>

        <div className="sm:col-span-2 grid grid-cols-1 gap-2.5 text-sm">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">{t.fileName}</div>
            <div className="font-semibold text-slate-900 break-all">{filename}</div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-xs text-emerald-700">{t.pageCount}</div>
              <div className="text-lg font-bold text-emerald-900">{pageCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">{t.fileSize}</div>
              <div className="text-lg font-bold text-slate-900">{sizeLabel}</div>
            </div>
          </div>
          {!isImage && (
            <p className="text-xs text-emerald-700 font-medium">{t.pdfPreviewNote}</p>
          )}
        </div>
      </div>
    </div>
  );
}
