import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Network,
  Pause,
  Play,
  PlayCircle,
  Send as SendIcon,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { getTelegramWebApp, triggerHaptic } from '../utils/telegram';

type VideoSource =
  | { kind: 'youtube'; embedUrl: string; rawUrl: string }
  | { kind: 'vimeo'; embedUrl: string; rawUrl: string }
  | { kind: 'direct'; src: string; rawUrl: string }
  | { kind: 'external'; rawUrl: string }
  | { kind: 'none' };

function resolveVideoSource(rawUrl?: string): VideoSource {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { kind: 'none' };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'none' };
  }
  if (parsed.protocol !== 'https:') return { kind: 'none' };

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname;

  // YouTube
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = path.split('/').filter(Boolean)[0] || '';
    } else if (path.startsWith('/embed/')) {
      videoId = path.split('/')[2] || '';
    } else if (path.startsWith('/shorts/')) {
      videoId = path.split('/')[2] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }
    if (/^[A-Za-z0-9_-]{6,15}$/.test(videoId)) {
      return {
        kind: 'youtube',
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1`,
        rawUrl: trimmed,
      };
    }
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const match = path.match(/\/(?:video\/)?(\d{5,15})/);
    if (match?.[1]) {
      return {
        kind: 'vimeo',
        embedUrl: `https://player.vimeo.com/video/${match[1]}?title=0&byline=0&portrait=0`,
        rawUrl: trimmed,
      };
    }
  }

  // Direct HTML5 video
  if (/\.(mp4|webm|m4v|mov)(\?|$)/i.test(path)) {
    return { kind: 'direct', src: trimmed, rawUrl: trimmed };
  }

  return { kind: 'external', rawUrl: trimmed };
}

interface UsdtTutorialModalProps {
  open: boolean;
  videoUrl?: string;
  watched: boolean;
  onClose: () => void;
  onMarkWatched: () => void;
  onWithdrawUsdt?: () => void;
}

export const UsdtTutorialModal: React.FC<UsdtTutorialModalProps> = ({
  open,
  videoUrl,
  watched,
  onClose,
  onMarkWatched,
  onWithdrawUsdt,
}) => {
  const { t } = useI18n();
  const [stepIndex, setStepIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);

  const source = useMemo(() => resolveVideoSource(videoUrl), [videoUrl]);

  const steps = useMemo(
    () => [
      {
        title: t('tutorial.step1Title'),
        desc: t('tutorial.step1Desc'),
        accent: 'from-[#2393F8] to-[#0EA5E9]',
        badge: '01',
        Icon: SendIcon,
        visual: (
          <div className="flex items-center gap-2.5 bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl px-4 py-3">
            <div className="w-9 h-9 rounded-full bg-[#26A17B] text-white font-bold text-sm flex items-center justify-center shrink-0">
              ₮
            </div>
            <div className="text-start">
              <div className="text-xs font-semibold text-white">Tether (USDT)</div>
              <div className="text-[11px] text-white/70">Send → USDT</div>
            </div>
            <ArrowRight className="w-4 h-4 text-white/80 ms-2 rtl:rotate-180" />
          </div>
        ),
      },
      {
        title: t('tutorial.step2Title'),
        desc: t('tutorial.step2Desc'),
        accent: 'from-[#6366F1] to-[#2393F8]',
        badge: '02',
        Icon: Network,
        visual: (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="px-3.5 py-2 rounded-xl bg-white/15 border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-300" />
              <span>TON</span>
              <span className="font-mono text-[10px] text-white/75" dir="ltr">UQ / EQ</span>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-white/15 border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-300" />
              <span>BEP-20</span>
              <span className="font-mono text-[10px] text-white/75" dir="ltr">0x...</span>
            </div>
          </div>
        ),
      },
      {
        title: t('tutorial.step3Title'),
        desc: t('tutorial.step3Desc'),
        accent: 'from-[#0EA5E9] to-[#10B981]',
        badge: '03',
        Icon: Wallet,
        visual: (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="px-3 py-2 rounded-xl bg-white/15 border border-white/20 text-white text-xs font-semibold tabular-nums">
              TON · $10 GRAM
            </div>
            <div className="px-3 py-2 rounded-xl bg-white/15 border border-white/20 text-white text-xs font-semibold tabular-nums">
              BEP-20 · $10 BNB
            </div>
          </div>
        ),
      },
      {
        title: t('tutorial.step4Title'),
        desc: t('tutorial.step4Desc'),
        accent: 'from-[#10B981] to-[#059669]',
        badge: '04',
        Icon: ShieldCheck,
        visual: (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-400/20 border border-emerald-300/35 text-white text-xs font-semibold">
            <Check className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>{t('earn.withdrawUsdtBtn')}</span>
          </div>
        ),
      },
    ],
    [t]
  );

  useEffect(() => {
    if (!open) {
      setIsAutoPlaying(false);
      return;
    }
    setStepIndex(0);
    setIsAutoPlaying(source.kind === 'none');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, source.kind]);

  useEffect(() => {
    if (!open || !isAutoPlaying || source.kind !== 'none') return;
    const timer = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= steps.length - 1) {
          setIsAutoPlaying(false);
          onMarkWatched();
          return prev;
        }
        return prev + 1;
      });
    }, 4500);
    return () => window.clearInterval(timer);
  }, [open, isAutoPlaying, source.kind, steps.length, onMarkWatched]);

  if (!open) return null;

  const activeStep = steps[stepIndex] || steps[0];
  const progressPct = ((stepIndex + 1) / steps.length) * 100;

  const handleOpenExternal = (e: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    triggerHaptic('light');
    onMarkWatched();
    const tg = getTelegramWebApp();
    if (tg?.initData) {
      if (/^https:\/\/t\.me\//i.test(url) && tg.openTelegramLink) {
        e.preventDefault();
        tg.openTelegramLink(url);
        return;
      }
      if (tg.openLink) {
        e.preventDefault();
        tg.openLink(url);
      }
    }
  };

  const handleNext = () => {
    setIsAutoPlaying(false);
    triggerHaptic('light');
    if (stepIndex >= steps.length - 1) {
      onMarkWatched();
      return;
    }
    const next = stepIndex + 1;
    setStepIndex(next);
    if (next === steps.length - 1) {
      onMarkWatched();
    }
  };

  const handlePrev = () => {
    setIsAutoPlaying(false);
    triggerHaptic('light');
    setStepIndex((prev) => Math.max(0, prev - 1));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="usdt-tutorial-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-[500px] max-h-[92vh] overflow-y-auto rounded-t-[24px] sm:rounded-[24px] bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.08] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-3.5 bg-white/95 dark:bg-[#151B26]/95 backdrop-blur-md border-b border-black/[0.05] dark:border-white/[0.07]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0">
              <PlayCircle className="w-4 h-4" />
            </div>
            <h2
              id="usdt-tutorial-title"
              className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 truncate"
            >
              {t('earn.watchTutorialTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-9 h-9 rounded-full bg-black/[0.05] hover:bg-black/[0.09] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Video Player / Interactive Guide Stage */}
          {source.kind === 'youtube' || source.kind === 'vimeo' ? (
            <div className="relative w-full aspect-video rounded-[18px] overflow-hidden bg-black border border-black/10 dark:border-white/10">
              <iframe
                src={source.embedUrl}
                title={t('earn.watchTutorialTitle')}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
              />
            </div>
          ) : source.kind === 'direct' ? (
            <div className="relative w-full aspect-video rounded-[18px] overflow-hidden bg-black border border-black/10 dark:border-white/10">
              <video
                src={source.src}
                controls
                playsInline
                preload="metadata"
                onEnded={onMarkWatched}
                className="w-full h-full object-contain"
              />
            </div>
          ) : source.kind === 'external' ? (
            <div className="rounded-[18px] bg-gradient-to-br from-[#162033] via-[#1C2A45] to-[#0F172A] p-6 text-center text-white space-y-3 border border-white/10">
              <div className="w-14 h-14 mx-auto rounded-full bg-[#2393F8]/20 border border-[#2393F8]/40 flex items-center justify-center">
                <Play className="w-6 h-6 text-[#60B4FF] fill-[#60B4FF]" />
              </div>
              <div className="text-[15px] font-semibold">{t('earn.watchTutorialTitle')}</div>
              <a
                href={source.rawUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => handleOpenExternal(e, source.rawUrl)}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-sm font-semibold transition-colors"
              >
                <span>{t('earn.openVideoExternal')}</span>
                <ExternalLink className="w-4 h-4 shrink-0" />
              </a>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div
                className={`relative rounded-[18px] bg-gradient-to-br ${activeStep.accent} p-5 min-h-[210px] flex flex-col justify-between text-white overflow-hidden shadow-inner`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider bg-black/20 backdrop-blur-sm px-2.5 py-1 rounded-full tabular-nums">
                    {activeStep.badge} / 0{steps.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setIsAutoPlaying((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/20 hover:bg-black/30 backdrop-blur-sm text-[11.5px] font-semibold transition-colors cursor-pointer"
                  >
                    {isAutoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isAutoPlaying ? t('tutorial.pause') : t('tutorial.play')}</span>
                  </button>
                </div>

                <div className="my-4 flex flex-col items-center text-center gap-3">
                  {activeStep.visual}
                  <div>
                    <div className="text-[17px] font-bold leading-snug">{activeStep.title}</div>
                    <p className="text-[13px] text-white/90 mt-1 max-w-[380px] leading-relaxed">
                      {activeStep.desc}
                    </p>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Player Controls */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={stepIndex === 0}
                  className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] hover:bg-[#E5E9F0] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-40 text-[#111827] dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                  <span>{t('tutorial.prev')}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  {steps.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setIsAutoPlaying(false);
                        setStepIndex(idx);
                        if (idx === steps.length - 1) onMarkWatched();
                      }}
                      aria-label={`${idx + 1}`}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        idx === stepIndex
                          ? 'w-6 bg-[#2393F8]'
                          : 'w-2 bg-black/15 dark:bg-white/20 hover:bg-black/30 dark:hover:bg-white/35'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[38px] px-3 rounded-xl bg-[#EBF5FF] hover:bg-[#DBEAFE] dark:bg-[#2393F8]/15 dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>{stepIndex === steps.length - 1 ? t('earn.markWatched') : t('tutorial.next')}</span>
                  {stepIndex === steps.length - 1 ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Compact Step Summary Checklist */}
          <div className="rounded-[18px] bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] p-3.5 space-y-2.5">
            {steps.map((step, idx) => {
              const isActive = source.kind === 'none' && idx === stepIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (source.kind === 'none') {
                      setIsAutoPlaying(false);
                      setStepIndex(idx);
                      if (idx === steps.length - 1) onMarkWatched();
                    }
                  }}
                  className={`w-full text-start flex items-start gap-2.5 rounded-xl p-2 transition-colors ${
                    source.kind === 'none' ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isActive
                      ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/15'
                      : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                      watched || (source.kind === 'none' && idx < stepIndex)
                        ? 'bg-emerald-500 text-white'
                        : isActive
                          ? 'bg-[#2393F8] text-white'
                          : 'bg-black/[0.08] dark:bg-white/[0.1] text-[#374151] dark:text-slate-300'
                    }`}
                  >
                    {watched || (source.kind === 'none' && idx < stepIndex) ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#111827] dark:text-slate-100 leading-snug">
                      {step.title}
                    </div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400 leading-relaxed mt-0.5">
                      {step.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {source.kind === 'none' && (
            <p className="text-[11.5px] text-center text-[#6B7280] dark:text-slate-400">
              {t('tutorial.noVideoNote')}
            </p>
          )}

          {/* Action Buttons */}
          <div className={`grid gap-2.5 ${onWithdrawUsdt ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('success');
                onMarkWatched();
              }}
              className={`min-h-[46px] px-4 rounded-xl text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                watched
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/25'
                  : 'bg-[#F1F5F9] hover:bg-[#E2E8F0] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100'
              }`}
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{watched ? t('earn.completed') : t('earn.markWatched')}</span>
            </button>
            {onWithdrawUsdt && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  onMarkWatched();
                  onClose();
                  onWithdrawUsdt();
                }}
                className="min-h-[46px] px-4 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>{t('earn.withdrawUsdtBtn')}</span>
                <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
