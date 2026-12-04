import React, { useEffect, useRef, useState } from 'react';
import { CreditCard, Upload, RotateCw, Sparkles, X, CheckCircle2, Loader2, ArrowLeftRight, Crop } from 'lucide-react';
import CardCropper from './CardCropper';

// Standard CR80 / Aadhaar / PAN / DL aspect ratio (85.6mm x 54mm)
const CARD_ASPECT = 85.6 / 54;
// A4 canvas at 150 DPI: 1240 x 1754 px
const A4_W = 1240;
const A4_H = 1754;
// Real-world card size at 150 DPI: ~506 x 319 px
const CARD_W = 510;
const CARD_H = Math.round(CARD_W / CARD_ASPECT); // 322 px

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

/**
 * Detects and trims outer uniform background margins (e.g. white paper or table)
 * around an Aadhaar / PAN / DL card photo using an offscreen downscaled scan.
 */
function detectCardBounds(img) {
  const maxDim = 240;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const sw = Math.max(16, Math.round(img.width * scale));
  const sh = Math.max(16, Math.round(img.height * scale));

  const off = document.createElement('canvas');
  off.width = sw;
  off.height = sh;
  const octx = off.getContext('2d', { willReadFrequently: true });
  octx.drawImage(img, 0, 0, sw, sh);
  const { data } = octx.getImageData(0, 0, sw, sh);

  const px = (x, y) => {
    const i = (y * sw + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };

  // Average the 4 corners as the outer background reference
  const corners = [px(1, 1), px(sw - 2, 1), px(1, sh - 2), px(sw - 2, sh - 2)];
  const bg = [
    corners.reduce((s, c) => s + c[0], 0) / 4,
    corners.reduce((s, c) => s + c[1], 0) / 4,
    corners.reduce((s, c) => s + c[2], 0) / 4,
  ];

  const isForeground = (x, y) => {
    const [r, g, b] = px(x, y);
    const diff = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
    return diff > 55;
  };

  let top = 0;
  let bottom = sh - 1;
  let left = 0;
  let right = sw - 1;

  for (let y = 0; y < sh; y += 1) {
    let hits = 0;
    for (let x = 0; x < sw; x += 2) {
      if (isForeground(x, y)) hits += 1;
    }
    if (hits > sw * 0.06) {
      top = y;
      break;
    }
  }

  for (let y = sh - 1; y >= top; y -= 1) {
    let hits = 0;
    for (let x = 0; x < sw; x += 2) {
      if (isForeground(x, y)) hits += 1;
    }
    if (hits > sw * 0.06) {
      bottom = y;
      break;
    }
  }

  for (let x = 0; x < sw; x += 1) {
    let hits = 0;
    for (let y = top; y <= bottom; y += 2) {
      if (isForeground(x, y)) hits += 1;
    }
    if (hits > (bottom - top + 1) * 0.06) {
      left = x;
      break;
    }
  }

  for (let x = sw - 1; x >= left; x -= 1) {
    let hits = 0;
    for (let y = top; y <= bottom; y += 2) {
      if (isForeground(x, y)) hits += 1;
    }
    if (hits > (bottom - top + 1) * 0.06) {
      right = x;
      break;
    }
  }

  const cw = right - left + 1;
  const ch = bottom - top + 1;
  // Sanity check: only apply if detected card is at least 35% of image dimensions
  if (cw < sw * 0.35 || ch < sh * 0.35) {
    return { sx: 0, sy: 0, sw: img.width, sh: img.height };
  }

  const padX = Math.round(cw * 0.015);
  const padY = Math.round(ch * 0.015);
  const rx = Math.max(0, left - padX) / sw;
  const ry = Math.max(0, top - padY) / sh;
  const rw = Math.min(sw, right + padX) / sw - rx;
  const rh = Math.min(sh, bottom + padY) / sh - ry;

  return {
    sx: Math.round(rx * img.width),
    sy: Math.round(ry * img.height),
    sw: Math.max(1, Math.round(rw * img.width)),
    sh: Math.max(1, Math.round(rh * img.height)),
  };
}

/**
 * Draws an image auto-cropped, rotated & aligned inside the target card box,
 * optionally applying brightness/contrast enhancement for phone camera photos.
 */
function drawAlignedCard(
  ctx,
  img,
  x,
  y,
  w,
  h,
  { rotation = 0, tilt = 0, crop = null, enhance = true, autoCrop = true, fitMode = 'fit' } = {}
) {
  const bounds = crop
    ? {
        sx: Math.round(crop.x * img.width),
        sy: Math.round(crop.y * img.height),
        sw: Math.max(1, Math.round(crop.w * img.width)),
        sh: Math.max(1, Math.round(crop.h * img.height)),
      }
    : autoCrop
    ? detectCardBounds(img)
    : { sx: 0, sy: 0, sw: img.width, sh: img.height };

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (enhance) {
    ctx.filter = 'contrast(1.12) brightness(1.04)';
  }

  const rad = ((rotation + tilt) * Math.PI) / 180;
  const isRotated90 = rotation % 180 !== 0;
  const srcW = isRotated90 ? bounds.sh : bounds.sw;
  const srcH = isRotated90 ? bounds.sw : bounds.sh;

  const scale = fitMode === 'fill' ? Math.max(w / srcW, h / srcH) : Math.min(w / srcW, h / srcH);
  const drawW = bounds.sw * scale;
  const drawH = bounds.sh * scale;

  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(rad);
  ctx.drawImage(
    img,
    bounds.sx,
    bounds.sy,
    bounds.sw,
    bounds.sh,
    -drawW / 2,
    -drawH / 2,
    drawW,
    drawH
  );
  ctx.restore();
}

export default function IdCardModal({ open, onClose, onSubmitIdSheet, submitting }) {
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [frontRot, setFrontRot] = useState(0);
  const [backRot, setBackRot] = useState(0);
  const [frontCrop, setFrontCrop] = useState(null);
  const [backCrop, setBackCrop] = useState(null);
  const [frontTilt, setFrontTilt] = useState(0);
  const [backTilt, setBackTilt] = useState(0);
  const [croppingSide, setCroppingSide] = useState(null); // 'front' | 'back' | null
  const [enhance, setEnhance] = useState(true);
  const [autoCrop, setAutoCrop] = useState(true);
  const [fitMode, setFitMode] = useState('fit'); // 'fit' | 'fill'
  const [layout, setLayout] = useState('stacked'); // 'side' | 'stacked'
  const [sizePercent, setSizePercent] = useState(150); // 70% - 150%
  const [gapPx, setGapPx] = useState(250); // 10 - 250 px
  const [frontThumbUrl, setFrontThumbUrl] = useState('');
  const [backThumbUrl, setBackThumbUrl] = useState('');
  const [error, setError] = useState('');
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!frontFile) {
      setFrontThumbUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(frontFile);
    setFrontThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [frontFile]);

  useEffect(() => {
    if (!backFile) {
      setBackThumbUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(backFile);
    setBackThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [backFile]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    async function renderPreview() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, A4_W, A4_H);
      ctx.textAlign = 'center';

      const frontImg = frontFile ? await loadImage(frontFile).catch(() => null) : null;
      const backImg = backFile ? await loadImage(backFile).catch(() => null) : null;
      if (cancelled) return;

      const rawW = Math.round(CARD_W * (sizePercent / 100));
      const maxW = layout === 'side' ? Math.floor((A4_W - 60 - gapPx) / 2) : A4_W - 80;
      const w = Math.max(240, Math.min(rawW, maxW));
      const h = Math.round(w / CARD_ASPECT);

      let fx;
      let fy;
      let bx;
      let by;
      if (layout === 'side') {
        const startX = (A4_W - (w * 2 + gapPx)) / 2;
        fx = startX;
        fy = 150;
        bx = startX + w + gapPx;
        by = 150;
      } else {
        fx = (A4_W - w) / 2;
        fy = 150;
        bx = (A4_W - w) / 2;
        by = 150 + h + gapPx;
      }

      if (frontImg) {
        drawAlignedCard(ctx, frontImg, fx, fy, w, h, {
          rotation: frontRot,
          tilt: frontTilt,
          crop: frontCrop,
          enhance,
          autoCrop,
          fitMode,
        });
      } else if (!backImg) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(fx, fy, w, h);
        ctx.setLineDash([]);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 24px sans-serif';
        ctx.fillText('FRONT SIDE', fx + w / 2, fy + h / 2);
      }

      if (backImg) {
        drawAlignedCard(ctx, backImg, bx, by, w, h, {
          rotation: backRot,
          tilt: backTilt,
          crop: backCrop,
          enhance,
          autoCrop,
          fitMode,
        });
      } else if (!frontImg) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(bx, by, w, h);
        ctx.setLineDash([]);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 24px sans-serif';
        ctx.fillText('BACK SIDE', bx + w / 2, by + h / 2);
      }
    }

    renderPreview();
    return () => {
      cancelled = true;
    };
  }, [open, frontFile, backFile, frontRot, backRot, frontTilt, backTilt, frontCrop, backCrop, enhance, autoCrop, fitMode, layout, sizePercent, gapPx]);

  if (!open) return null;

  const handleConfirm = () => {
    setError('');
    if (!frontFile && !backFile) {
      setError('कृपया कम से कम Front या Back फ़ोटो चुनें।');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('ID sheet generation failed.');
          return;
        }
        const mergedFile = new File([blob], `id-card-${Date.now()}.png`, { type: 'image/png' });
        onSubmitIdSheet(mergedFile);
      },
      'image/png',
      0.95
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl p-4 sm:p-6 space-y-4 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-emerald-600" />
              <span>Aadhaar / PAN / DL — 1-Page Auto Align</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Front और Back फ़ोटो अपलोड करें — दोनों अपने-आप क्रॉप और अलाइन होकर 1 A4 पेज पर प्रिंट होंगे।
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="flex flex-col items-center justify-center gap-1.5 py-4 px-4 rounded-xl bg-emerald-50/60 border-2 border-dashed border-emerald-300 hover:border-emerald-500 hover:bg-emerald-50 text-emerald-900 cursor-pointer transition text-center">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>Select Front & Back Photos Together (1 या 2 फ़ोटो चुनें)</span>
            </div>
            <span className="text-[11px] text-slate-600">
              पहली फ़ोटो = Front, दूसरी फ़ोटो = Back (एक साथ दोनों चुन सकते हैं)
            </span>
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                if (picked.length === 0) return;
                setError('');
                if (picked.length >= 2) {
                  setFrontFile(picked[0]);
                  setBackFile(picked[1]);
                  setFrontCrop(null);
                  setBackCrop(null);
                  setFrontTilt(0);
                  setBackTilt(0);
                } else if (!frontFile) {
                  setFrontFile(picked[0]);
                  setFrontCrop(null);
                  setFrontTilt(0);
                } else if (!backFile) {
                  setBackFile(picked[0]);
                  setBackCrop(null);
                  setBackTilt(0);
                } else {
                  setFrontFile(picked[0]);
                  setFrontCrop(null);
                  setFrontTilt(0);
                }
                e.target.value = '';
              }}
            />
          </label>

          {(frontFile || backFile) && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                {frontFile && (
                  <div className="relative rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex flex-col items-center gap-1">
                    <div className="flex items-center justify-between w-full pr-6 px-1">
                      <span className="text-[10px] font-bold uppercase text-emerald-700">
                        Front
                      </span>
                      <button
                        type="button"
                        onClick={() => setCroppingSide('front')}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer"
                      >
                        <Crop className="w-3 h-3" /> Crop / Align
                      </button>
                    </div>
                    {frontThumbUrl && (
                      <img
                        src={frontThumbUrl}
                        alt="Front"
                        className="w-full h-24 object-contain rounded-lg bg-white"
                      />
                    )}
                    <button
                      type="button"
                      aria-label="Remove Front image"
                      onClick={() => {
                        setFrontFile(null);
                        setFrontRot(0);
                        setFrontCrop(null);
                        setFrontTilt(0);
                        if (croppingSide === 'front') setCroppingSide(null);
                      }}
                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-red-600 text-white flex items-center justify-center shadow cursor-pointer transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {backFile && (
                  <div className="relative rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex flex-col items-center gap-1">
                    <div className="flex items-center justify-between w-full pr-6 px-1">
                      <span className="text-[10px] font-bold uppercase text-teal-700">
                        Back
                      </span>
                      <button
                        type="button"
                        onClick={() => setCroppingSide('back')}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer"
                      >
                        <Crop className="w-3 h-3" /> Crop / Align
                      </button>
                    </div>
                    {backThumbUrl && (
                      <img
                        src={backThumbUrl}
                        alt="Back"
                        className="w-full h-24 object-contain rounded-lg bg-white"
                      />
                    )}
                    <button
                      type="button"
                      aria-label="Remove Back image"
                      onClick={() => {
                        setBackFile(null);
                        setBackRot(0);
                        setBackCrop(null);
                        setBackTilt(0);
                        if (croppingSide === 'back') setCroppingSide(null);
                      }}
                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-red-600 text-white flex items-center justify-center shadow cursor-pointer transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="flex items-center gap-3 flex-wrap">
                  {frontFile && (
                    <button
                      type="button"
                      onClick={() => setFrontRot((r) => (r + 90) % 360)}
                      className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" /> Rotate Front
                    </button>
                  )}
                  {frontFile && backFile && <span className="text-slate-300">|</span>}
                  {backFile && (
                    <button
                      type="button"
                      onClick={() => setBackRot((r) => (r + 90) % 360)}
                      className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" /> Rotate Back
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {frontFile && backFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setFrontFile(backFile);
                        setBackFile(frontFile);
                        setFrontRot(backRot);
                        setBackRot(frontRot);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3 h-3" /> Swap
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setFrontFile(null);
                      setBackFile(null);
                      setFrontRot(0);
                      setBackRot(0);
                    }}
                    className="px-2 py-1 rounded-lg bg-white border border-red-200 hover:bg-red-50 font-semibold text-red-600 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            </div>
          )}

          {(frontFile || backFile) && croppingSide && (
            <CardCropper
              file={croppingSide === 'front' ? frontFile : backFile}
              label={croppingSide === 'front' ? 'Front Side' : 'Back Side'}
              initialCrop={croppingSide === 'front' ? frontCrop : backCrop}
              initialTilt={croppingSide === 'front' ? frontTilt : backTilt}
              onCancel={() => setCroppingSide(null)}
              onApply={({ crop, tilt }) => {
                if (croppingSide === 'front') {
                  setFrontCrop(crop);
                  setFrontTilt(tilt);
                } else {
                  setBackCrop(crop);
                  setBackTilt(tilt);
                }
                setCroppingSide(null);
              }}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLayout('stacked')}
              className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${layout === 'stacked' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'
                }`}
            >
              Top-Bottom
            </button>
            <button
              type="button"
              onClick={() => setLayout('side')}
              className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${layout === 'side' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'
                }`}
            >
              Side-by-Side
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEnhance((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                enhance ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-white text-slate-600 border-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto Clear: {enhance ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {/* Size & Spacing Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <label className="space-y-1">
            <div className="flex items-center justify-between font-semibold text-slate-700">
              <span>Card Size (साइज़)</span>
              <span className="text-emerald-700 font-bold">{sizePercent}%</span>
            </div>
            <input
              type="range"
              min={70}
              max={150}
              step={5}
              value={sizePercent}
              onChange={(e) => setSizePercent(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer"
            />
          </label>

          <label className="space-y-1">
            <div className="flex items-center justify-between font-semibold text-slate-700">
              <span>Spacing / Gap (दूरी)</span>
              <span className="text-emerald-700 font-bold">{gapPx} px</span>
            </div>
            <input
              type="range"
              min={10}
              max={250}
              step={5}
              value={gapPx}
              onChange={(e) => setGapPx(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer"
            />
          </label>
        </div>

        {/* Live A4 Preview */}
        <div className="bg-slate-100 rounded-xl border border-slate-200 p-2 flex justify-center">
          <canvas
            ref={canvasRef}
            width={A4_W}
            height={A4_H}
            className="w-full max-w-[260px] h-auto rounded-lg shadow bg-white border border-slate-200"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || (!frontFile && !backFile)}
            onClick={handleConfirm}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>1 पेज पर प्रिंट के लिए आगे बढ़ें</span>
          </button>
        </div>
      </div>
    </div>
  );
}
