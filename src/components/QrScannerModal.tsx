import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImagePlus, RefreshCw, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { triggerHaptic } from '../utils/telegram';

interface QrScannerModalProps {
  open: boolean;
  assetLabel?: string;
  onClose: () => void;
  onScanText: (rawText: string) => { accepted: boolean; error?: string };
}

type CameraStatus = 'starting' | 'active' | 'denied' | 'unavailable';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  assetLabel,
  onClose,
  onScanText,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedOpenRef = useRef(false);
  const lastRejectedRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const onScanTextRef = useRef(onScanText);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onScanTextRef.current = onScanText;
  }, [onScanText]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('starting');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [scanError, setScanError] = useState('');

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedPayload = useCallback(
    (rawValue: string): boolean => {
      const clean = rawValue.trim();
      if (!clean) return false;

      const now = Date.now();
      if (
        lastRejectedRef.current.text === clean &&
        now - lastRejectedRef.current.time < 1800
      ) {
        return false;
      }

      const result = onScanTextRef.current(clean);
      if (result.accepted) {
        triggerHaptic('success');
        stopCamera();
        onCloseRef.current();
        return true;
      }

      lastRejectedRef.current = { text: clean, time: now };
      setScanError(result.error || 'QR code is not a valid wallet address.');
      triggerHaptic('warning');
      return false;
    },
    [stopCamera]
  );

  useEffect(() => {
    mountedOpenRef.current = open;
    if (!open) {
      stopCamera();
      setScanError('');
      return;
    }

    if (typeof window !== 'undefined' && window.BarcodeDetector && !detectorRef.current) {
      try {
        detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        detectorRef.current = null;
      }
    }

    let cancelled = false;

    const startCamera = async () => {
      stopCamera();
      setScanError('');

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraStatus('unavailable');
        return;
      }

      setCameraStatus('starting');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled || !mountedOpenRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        if (navigator.mediaDevices.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              if (!cancelled) {
                const videoInputs = devices.filter((d) => d.kind === 'videoinput');
                setHasMultipleCameras(videoInputs.length > 1);
              }
            })
            .catch(() => {
              // Ignore enumerateDevices errors
            });
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play().catch(() => undefined);

        if (cancelled || !mountedOpenRef.current) return;
        setCameraStatus('active');

        let lastScanTime = 0;
        let nativeBusy = false;

        const scanFrame = (timestamp: number) => {
          if (cancelled || !mountedOpenRef.current) return;

          if (
            timestamp - lastScanTime >= 90 &&
            video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            lastScanTime = timestamp;

            if (!canvasRef.current) {
              canvasRef.current = document.createElement('canvas');
            }
            const canvas = canvasRef.current;
            const maxDim = 720;
            const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
            const targetW = Math.max(1, Math.round(video.videoWidth * scale));
            const targetH = Math.max(1, Math.round(video.videoHeight * scale));

            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }

            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, targetW, targetH);
              const imageData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imageData.data, targetW, targetH, {
                inversionAttempts: 'attemptBoth',
              });

              if (decoded?.data) {
                if (handleDecodedPayload(decoded.data)) {
                  return;
                }
              } else if (detectorRef.current && !nativeBusy) {
                nativeBusy = true;
                detectorRef.current
                  .detect(canvas)
                  .then((codes) => {
                    nativeBusy = false;
                    if (!cancelled && mountedOpenRef.current && codes.length > 0) {
                      const raw = codes[0]?.rawValue;
                      if (raw) handleDecodedPayload(raw);
                    }
                  })
                  .catch(() => {
                    nativeBusy = false;
                  });
              }
            }
          }

          rafRef.current = window.requestAnimationFrame(scanFrame);
        };

        rafRef.current = window.requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraStatus('denied');
        } else {
          setCameraStatus('unavailable');
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [facingMode, handleDecodedPayload, open, stopCamera]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  const decodeImageFile = async (file: File) => {
    setScanError('');
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load image'));
        img.src = objectUrl;
      });
      URL.revokeObjectURL(objectUrl);

      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const drawW = Math.max(1, Math.round((img.naturalWidth || 400) * scale));
      const drawH = Math.max(1, Math.round((img.naturalHeight || 400) * scale));
      const quietPad = 24;

      const canvas = document.createElement('canvas');
      canvas.width = drawW + quietPad * 2;
      canvas.height = drawH + quietPad * 2;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setScanError('Unable to process image in this browser.');
        return;
      }

      // White quiet zone around cropped QR images improves finder-pattern detection
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, quietPad, quietPad, drawW, drawH);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });

      if (decoded?.data) {
        handleDecodedPayload(decoded.data);
        return;
      }

      if (detectorRef.current) {
        try {
          const codes = await detectorRef.current.detect(canvas);
          if (codes.length > 0 && codes[0]?.rawValue) {
            handleDecodedPayload(codes[0].rawValue);
            return;
          }
        } catch {
          // Fall through to not-found message
        }
      }

      setScanError('No QR code found in that image. Try a clearer photo.');
      triggerHaptic('warning');
    } catch {
      setScanError('Could not read the selected image file.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void decodeImageFile(file);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-[#0B0F17]/95 backdrop-blur-sm flex flex-col justify-between text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Scan wallet QR code"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between px-4 pt-4 pb-3 max-w-lg w-full mx-auto">
            <div className="min-w-0">
              <h2 className="font-display text-[18px] font-bold tracking-tight text-white">
                Scan QR code
              </h2>
              <p className="text-[13px] text-white/65 truncate">
                {assetLabel
                  ? `Scan ${assetLabel} or any supported wallet QR`
                  : 'Point camera at a recipient QR code'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {hasMultipleCameras && cameraStatus === 'active' && (
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                  }
                  className="w-11 h-11 rounded-full bg-white/12 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
                  aria-label="Switch camera"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-11 h-11 rounded-full bg-white/12 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close scanner"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Camera Viewfinder */}
          <div className="flex-1 flex flex-col items-center justify-center px-5 min-h-0">
            <div className="relative w-full max-w-[340px] aspect-square rounded-[28px] overflow-hidden bg-[#121826] border border-white/12 shadow-2xl flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
                  cameraStatus === 'active' ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {cameraStatus === 'active' && (
                <>
                  {/* Soft vignette */}
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      boxShadow: 'inset 0 0 0 42px rgba(11, 15, 23, 0.45)',
                    }}
                  />

                  {/* Reticle corner brackets */}
                  <div className="relative w-[224px] h-[224px] pointer-events-none overflow-hidden rounded-2xl">
                    <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#38BDF8] rounded-tl-xl" />
                    <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#38BDF8] rounded-tr-xl" />
                    <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#38BDF8] rounded-bl-xl" />
                    <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#38BDF8] rounded-br-xl" />

                    <motion.div
                      animate={{ y: [12, 204, 12] }}
                      transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                      className="w-full h-[2px] bg-gradient-to-r from-transparent via-[#38BDF8] to-transparent opacity-85"
                    />
                  </div>
                </>
              )}

              {cameraStatus === 'starting' && (
                <div className="relative z-10 flex flex-col items-center gap-3 px-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center">
                    <Camera className="w-6 h-6 text-[#38BDF8]" />
                  </div>
                  <p className="text-[14px] font-medium text-white/85">Starting camera...</p>
                </div>
              )}

              {(cameraStatus === 'denied' || cameraStatus === 'unavailable') && (
                <div className="relative z-10 flex flex-col items-center gap-3 px-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center">
                    <Camera className="w-6 h-6 text-white/70" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-[15px] font-semibold text-white">
                      {cameraStatus === 'denied'
                        ? 'Camera permission blocked'
                        : 'Camera unavailable'}
                    </p>
                    <p className="text-[13px] text-white/65 leading-snug">
                      {cameraStatus === 'denied'
                        ? 'Allow camera access in your browser settings, or upload a QR photo below.'
                        : 'No live camera detected here. Choose a QR screenshot or photo to scan.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-1 h-11 px-5 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-[14px] font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>Choose QR photo</span>
                  </button>
                </div>
              )}
            </div>

            {scanError && (
              <div className="mt-4 max-w-[340px] w-full rounded-2xl bg-amber-500/15 border border-amber-400/30 px-4 py-2.5 text-center text-[13px] font-medium text-amber-200">
                {scanError}
              </div>
            )}
          </div>

          {/* Bottom Thumb Zone Actions */}
          <div className="px-5 pt-3 pb-7 max-w-lg w-full mx-auto space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-12 rounded-[14px] bg-white/12 hover:bg-white/18 active:scale-[0.99] text-white font-semibold text-[15px] flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Scan from photo</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
