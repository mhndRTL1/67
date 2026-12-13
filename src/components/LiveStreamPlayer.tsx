import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LiveRoomSummary } from '../types/live.ts';

interface LiveStreamPlayerProps {
  sessionToken: string | null;
  isDemo: boolean;
  room: LiveRoomSummary | null;
  onRefreshRoom: () => void;
}

export const LiveStreamPlayer: React.FC<LiveStreamPlayerProps> = ({
  sessionToken,
  isDemo,
  room,
  onRefreshRoom,
}) => {
  const [expanded, setExpanded] = useState<boolean>(true);
  const [muted, setMuted] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(true);
  const [selectedQuality, setSelectedQuality] = useState<string>('auto');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const qualityOptions = useMemo(() => {
    const entries = Object.entries(room?.streamUrls?.qualities || {});
    return entries;
  }, [room?.streamUrls?.qualities]);

  const activeHlsTarget = useMemo(() => {
    if (selectedQuality !== 'auto' && room?.streamUrls?.qualities?.[selectedQuality]) {
      return room.streamUrls.qualities[selectedQuality];
    }
    return room?.streamUrls?.hlsUrl || '';
  }, [room?.streamUrls?.hlsUrl, room?.streamUrls?.qualities, selectedQuality]);

  // Real HLS playback via hls.js with Authorization header (token never placed in URL)
  useEffect(() => {
    if (!expanded || isDemo || !sessionToken || !activeHlsTarget) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    setPlayerError(null);
    const proxyEndpoint = `/api/tiktok/stream/hls?u=${encodeURIComponent(activeHlsTarget)}`;

    if (Hls.isSupported()) {
      const hls = new Hls({
        lowLatencyMode: true,
        backBufferLength: 15,
        xhrSetup: (xhr) => {
          xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
        },
      });
      hls.loadSource(proxyEndpoint);
      hls.attachMedia(videoEl);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (playing) {
          videoEl.play().catch(() => undefined);
        }
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setPlayerError('تعذر تشغيل بث الفيديو المباشر حالياً — تأكد أن البث شغال واضغط إعادة التحميل.');
        }
      });

      return () => {
        hls.destroy();
      };
    }

    setPlayerError('المتصفح الحالي لا يدعم تشغيل البث الموثق (MSE HLS). جرّب Chrome أو تحديث المتصفح.');
    return undefined;
  }, [expanded, isDemo, sessionToken, activeHlsTarget, reloadNonce, playing]);

  // Sync mute & play/pause state on video element
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
    if (playing) {
      v.play().catch(() => undefined);
    } else {
      v.pause();
    }
  }, [muted, playing]);

  // Interactive simulated live broadcast canvas when in Demo mode
  useEffect(() => {
    if (!expanded || !isDemo) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let frame = 0;

    const render = () => {
      if (playing) frame += 1;
      const w = canvas.width;
      const h = canvas.height;

      // Dark tactical gaming gradient background
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#0F1624');
      grad.addColorStop(0.5, '#171C2B');
      grad.addColorStop(1, '#090C12');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Animated horizon grid lines
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      const offset = (frame * 1.4) % 40;
      for (let y = h * 0.45; y < h; y += 26) {
        ctx.beginPath();
        ctx.moveTo(0, y + (offset % 26));
        ctx.lineTo(w, y + (offset % 26));
        ctx.stroke();
      }
      for (let x = -w * 0.4; x < w * 1.4; x += 64) {
        ctx.beginPath();
        ctx.moveTo(w / 2 + (x - w / 2) * 0.25, h * 0.45);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      // Crosshair + pulse ring
      const cx = w / 2 + Math.sin(frame * 0.03) * 32;
      const cy = h * 0.48 + Math.cos(frame * 0.025) * 14;
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 18 + Math.sin(frame * 0.1) * 3, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - 26, cy);
      ctx.lineTo(cx - 8, cy);
      ctx.moveTo(cx + 8, cy);
      ctx.lineTo(cx + 26, cy);
      ctx.moveTo(cx, cy - 26);
      ctx.lineTo(cx, cy - 8);
      ctx.moveTo(cx, cy + 8);
      ctx.lineTo(cx, cy + 26);
      ctx.stroke();

      // Top HUD telemetry
      ctx.fillStyle = 'rgba(11, 13, 18, 0.72)';
      ctx.fillRect(14, 14, 215, 28);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 12px monospace';
      ctx.fillText(
        `FPS: 60  |  BITRATE: ${(5800 + ((frame * 13) % 340)).toString()} kbps`,
        22,
        32,
      );

      if (!playing) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(0, 0, w, h);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [expanded, isDemo, playing]);

  const handleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      el.requestFullscreen?.().catch(() => undefined);
    }
  };

  return (
    <section
      aria-label="مشغل البث المباشر"
      className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <Tv className="w-4 h-4 text-rose-500 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {room?.title || 'معاينة البث المباشر'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isDemo
                ? 'بث تجريبي تفاعلي (60 FPS)'
                : activeHlsTarget
                  ? 'بث مباشر متزامن من تيك توك'
                  : 'بانتظار رابط بث الفيديو من تيك توك'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <span>{expanded ? 'طيّ المشغل' : 'عرض البث'}</span>
          {expanded ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="p-3 space-y-2.5">
          {/* 16:9 Stage */}
          <div
            ref={containerRef}
            className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800"
          >
            {isDemo ? (
              <canvas
                ref={canvasRef}
                width={640}
                height={360}
                className="w-full h-full object-cover"
              />
            ) : activeHlsTarget ? (
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted={muted}
                poster={room?.streamUrls?.coverUrl}
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-4 text-center">
                {room?.streamUrls?.coverUrl && (
                  <img
                    src={room.streamUrls.coverUrl}
                    alt="غلاف البث"
                    className="absolute inset-0 w-full h-full object-cover opacity-25"
                  />
                )}
                <div className="relative z-10 space-y-2 max-w-xs">
                  <Tv className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-300 leading-relaxed">
                    لم يصل رابط الفيديو المباشر بعد. تأكد أن البث شغال على Restream ثم اضغط تحديث.
                  </p>
                  <button
                    type="button"
                    onClick={onRefreshRoom}
                    className="min-h-[40px] px-4 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>جلب رابط البث</span>
                  </button>
                </div>
              </div>
            )}

            {/* Top Live Watermark */}
            {room?.isLive && (
              <div className="absolute top-2.5 right-2.5 z-10 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-sm text-[11px] font-semibold text-white inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                <span>LIVE</span>
              </div>
            )}

            {/* Error Overlay */}
            {playerError && !isDemo && (
              <div className="absolute inset-0 z-20 bg-black/75 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                <p className="text-xs text-rose-200 max-w-xs">{playerError}</p>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة محاولة التشغيل</span>
                </button>
              </div>
            )}
          </div>

          {/* Player Controls Strip (44px touch targets) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? 'إيقاف مؤقت' : 'تشغيل'}
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 text-xs font-medium"
              >
                {playing ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {playing ? 'إيقاف' : 'تشغيل'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-medium ${
                  muted
                    ? 'bg-slate-100 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                    : 'bg-emerald-600/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {muted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
                <span>{muted ? 'صامت' : 'الصوت نشط'}</span>
              </button>

              {!isDemo && (
                <button
                  type="button"
                  onClick={() => {
                    onRefreshRoom();
                    setReloadNonce((n) => n + 1);
                  }}
                  aria-label="تحديث البث"
                  className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {qualityOptions.length > 0 && !isDemo && (
                <select
                  value={selectedQuality}
                  onChange={(e) => setSelectedQuality(e.target.value)}
                  aria-label="جودة البث"
                  className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs font-mono-tabular text-slate-700 dark:text-slate-200"
                >
                  <option value="auto">جودة تلقائية</option>
                  {qualityOptions.map(([label]) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={handleFullscreen}
                aria-label="ملء الشاشة"
                className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
