import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon, RefreshCw, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export default function DocumentPreview({ file, files = [], order, onChangeFile, onRemoveFile }) {
  const { t } = useLanguage();
  const [previewItems, setPreviewItems] = useState([]);

  const fileList = files.length > 0 ? files : file ? [file] : [];

  useEffect(() => {
    if (fileList.length === 0) {
      setPreviewItems([]);
      return undefined;
    }
    const items = fileList.map((f) => ({
      name: f.name,
      type: f.type || '',
      url: URL.createObjectURL(f),
    }));
    setPreviewItems(items);
    return () => {
      items.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [files, file]);

  const filename = order?.original_filename || fileList[0]?.name || '';
  const pageCount = order?.page_count ?? 1;
  const sizeBytes = order?.file_size_bytes || fileList.reduce((s, f) => s + (f.size || 0), 0);
  const sizeLabel =
    sizeBytes > 1024 * 1024
      ? `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  const mime = order?.mime_type || fileList[0]?.type || '';
  const isImage = mime.startsWith('image/');
  const singlePreviewUrl = previewItems[0]?.url || '';

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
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
        <div className="sm:col-span-1 bg-slate-100 rounded-xl border border-slate-200 overflow-hidden flex items-center justify-center min-h-[150px] p-2">
          {previewItems.length > 1 ? (
            <div className="grid grid-cols-2 gap-2 w-full max-h-[240px] overflow-y-auto">
              {previewItems.map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  className="relative rounded-lg border border-slate-200 bg-white overflow-hidden aspect-square flex items-center justify-center"
                >
                  {item.type.startsWith('image/') ? (
                    <img
                      src={item.url}
                      alt={item.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 p-1 text-center">
                      <FileText className="w-6 h-6 text-red-500" />
                      <span className="text-[10px] text-slate-600 line-clamp-2 break-all">{item.name}</span>
                    </div>
                  )}
                  {onRemoveFile && (
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => onRemoveFile(idx)}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-red-600 text-white flex items-center justify-center shadow cursor-pointer transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : isImage && singlePreviewUrl ? (
            <div className="relative w-full flex items-center justify-center">
              <img
                src={singlePreviewUrl}
                alt={filename}
                className="max-h-[210px] w-auto object-contain rounded-lg"
              />
              {onRemoveFile && (
                <button
                  type="button"
                  aria-label={`Remove ${filename}`}
                  onClick={() => onRemoveFile(0)}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-red-600 text-white flex items-center justify-center shadow cursor-pointer transition"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : mime === 'application/pdf' && singlePreviewUrl ? (
            <iframe
              src={`${singlePreviewUrl}#toolbar=0&navpanes=0`}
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
