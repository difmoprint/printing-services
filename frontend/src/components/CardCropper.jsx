import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';

/**
 * Interactive pointer-based crop + tilt straighten overlay for an ID card photo.
 * Stores normalized crop coordinates { x, y, w, h } in [0..1] and tilt in degrees.
 */
export default function CardCropper({ file, label, initialCrop, initialTilt = 0, onApply, onCancel }) {
  const [imgUrl, setImgUrl] = useState('');
  const [crop, setCrop] = useState(initialCrop || { x: 0.08, y: 0.2, w: 0.84, h: 0.6 });
  const [tilt, setTilt] = useState(initialTilt);
  const boxRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    if (!file) return undefined;
    const url = URL.createObjectURL(file);
    setImgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const startDrag = (mode, e) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      rect,
      startCrop: { ...crop },
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', endDrag);
  };

  const onMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.rect.width;
    const dy = (e.clientY - d.startY) / d.rect.height;
    const s = d.startCrop;
    const minSize = 0.12;

    if (d.mode === 'move') {
      const nx = Math.max(0, Math.min(1 - s.w, s.x + dx));
      const ny = Math.max(0, Math.min(1 - s.h, s.y + dy));
      setCrop({ ...s, x: nx, y: ny });
      return;
    }

    let { x, y, w, h } = s;
    if (d.mode.includes('w')) {
      const nx = Math.max(0, Math.min(s.x + s.w - minSize, s.x + dx));
      w = s.x + s.w - nx;
      x = nx;
    }
    if (d.mode.includes('e')) {
      w = Math.max(minSize, Math.min(1 - s.x, s.w + dx));
    }
    if (d.mode.includes('n')) {
      const ny = Math.max(0, Math.min(s.y + s.h - minSize, s.y + dy));
      h = s.y + s.h - ny;
      y = ny;
    }
    if (d.mode.includes('s')) {
      h = Math.max(minSize, Math.min(1 - s.y, s.h + dy));
    }
    setCrop({ x, y, w, h });
  };

  const endDrag = () => {
    dragRef.current = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', endDrag);
  };

  useEffect(() => () => endDrag(), []);

  return (
    <div className="p-3.5 rounded-xl border-2 border-emerald-400 bg-slate-900 text-white space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold">
          Crop & Align: <span className="text-emerald-400">{label}</span>
          <span className="text-slate-400 font-normal ml-2">(कोनों को खींचकर कार्ड क्रॉप करें)</span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-1 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex justify-center bg-black/40 rounded-xl p-2">
        <div
          ref={boxRef}
          className="relative inline-block select-none touch-none overflow-hidden rounded-lg max-h-[300px]"
        >
          {imgUrl && (
            <img
              src={imgUrl}
              alt={label}
              draggable={false}
              style={{ transform: `rotate(${tilt}deg)` }}
              className="max-h-[300px] w-auto object-contain block pointer-events-none transition-transform duration-75"
            />
          )}

          {/* Darkened outer mask using box-shadow */}
          <div
            onPointerDown={(e) => startDrag('move', e)}
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.w * 100}%`,
              height: `${crop.h * 100}%`,
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
            }}
            className="absolute border-2 border-emerald-400 cursor-move"
          >
            {/* 4 Corner Resize Handles */}
            {[
              { id: 'nw', pos: '-top-2 -left-2 cursor-nwse-resize' },
              { id: 'ne', pos: '-top-2 -right-2 cursor-nesw-resize' },
              { id: 'sw', pos: '-bottom-2 -left-2 cursor-nesw-resize' },
              { id: 'se', pos: '-bottom-2 -right-2 cursor-nwse-resize' },
            ].map((h) => (
              <div
                key={h.id}
                onPointerDown={(e) => startDrag(h.id, e)}
                className={`absolute w-4 h-4 rounded-full bg-emerald-400 border-2 border-white shadow ${h.pos}`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <label className="flex items-center gap-2 flex-1">
          <span className="text-slate-300 font-semibold whitespace-nowrap">Tilt (सीधा करें):</span>
          <input
            type="range"
            min={-15}
            max={15}
            step={0.5}
            value={tilt}
            onChange={(e) => setTilt(Number(e.target.value))}
            className="flex-1 accent-emerald-400 cursor-pointer"
          />
          <span className="text-emerald-400 font-bold w-12 text-right">{tilt}°</span>
        </label>

        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            onClick={() => {
              setCrop({ x: 0, y: 0, w: 1, h: 1 });
              setTilt(0);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button
            type="button"
            onClick={() => onApply({ crop, tilt })}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Apply Crop
          </button>
        </div>
      </div>
    </div>
  );
}
