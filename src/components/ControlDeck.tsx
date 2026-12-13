import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crown,
  Gift,
  Lock,
  LockOpen,
  MessageCircleOff,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  ControlActionType,
  RoomAuthSnapshot,
  RoomSettingsState,
} from '../types/live.ts';

interface ControlDeckProps {
  settings: RoomSettingsState;
  roomAuth?: RoomAuthSnapshot;
  busyAction: ControlActionType | null;
  lastError?: string | null;
  onTrigger: (action: ControlActionType, value: boolean | number) => void;
  onOpenSettings: () => void;
}

const SLOW_MODE_STEPS = [0, 5, 15, 30, 60];

export const ControlDeck: React.FC<ControlDeckProps> = ({
  settings,
  roomAuth,
  busyAction,
  lastError,
  onTrigger,
  onOpenSettings,
}) => {
  const nextSlowMode = () => {
    const idx = SLOW_MODE_STEPS.indexOf(settings.slowModeSeconds);
    const next = SLOW_MODE_STEPS[(idx + 1) % SLOW_MODE_STEPS.length];
    onTrigger('slow_mode', next);
  };

  const isPaywallLocked =
    settings.liveSubOnlyLocked || roomAuth?.liveSubOnly === 1;

  const isPublicActive =
    !settings.fanClubOnly &&
    !settings.subOnlyChat &&
    !settings.chatPaused &&
    !isPaywallLocked;

  const liveAuthText = roomAuth
    ? roomAuth.liveSubOnly === 1
      ? 'تنبيه: مشاهدة البث مقفلة للمشتركين بفلوس (live_sub_only)'
      : !roomAuth.chat
        ? 'الدردشة متوقفة مؤقتاً على تيك توك'
        : roomAuth.chatSubOnly
          ? 'التعليقات للمشتركين فقط (المشاهدة مجانية)'
          : roomAuth.chatL2
            ? 'التعليقات لنادي المعجبين فقط'
            : 'عام للجميع على تيك توك'
    : null;

  return (
    <section
      aria-label="أزرار التحكم السريع بالدردشة"
      className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            التحكم الفوري في التعليقات
          </h2>
          {liveAuthText && (
            <div
              className={`text-[11px] mt-0.5 truncate ${
                isPaywallLocked
                  ? 'text-rose-500 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              الحالة الفعلية: {liveAuthText}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 min-h-[38px] px-1.5"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>المكتومين والإعدادات</span>
        </button>
      </div>

      {lastError && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-500/40 text-xs text-amber-800 dark:text-amber-200 flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span className="leading-relaxed break-words">{lastError}</span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-[11px] font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 mt-0.5"
          >
            سجل الاستجابة
          </button>
        </div>
      )}

      {/* Emergency Rescue Banner if TikTok live_sub_only=1 paywall is active */}
      {isPaywallLocked && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 space-y-2.5">
          <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <div className="leading-relaxed">
              <strong>مشاهدة البث مقفلة للمشتركين بفلوس حالياً!</strong>
              <span className="block text-[11px] opacity-90">
                اضغط الزر التالي فوراً لإلغاء قفل المشاهدة وإعادة البث مجاناً للجميع.
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onTrigger('unlock_live_paywall', true)}
            className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
          >
            <LockOpen className="w-4 h-4 shrink-0" />
            <span>
              {busyAction === 'unlock_live_paywall'
                ? 'جاري إلغاء قفل البث...'
                : 'إلغاء قفل مشاهدة البث (فتح للجميع فوراً)'}
            </span>
          </button>
        </div>
      )}

      {/* 1. Everyone (Public Reset) */}
      <button
        type="button"
        disabled={busyAction !== null}
        onClick={() => onTrigger('everyone', true)}
        className={`w-full min-h-[58px] p-3.5 rounded-xl border text-right flex items-center justify-between gap-3 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
          isPublicActive
            ? 'bg-emerald-600 border-emerald-500 text-white shadow-sm'
            : 'bg-slate-50 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 hover:border-emerald-500/50'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Users className="w-5 h-5 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight">
              {busyAction === 'everyone'
                ? 'جاري فتح التعليقات للجميع...'
                : 'الجميع (عام)'}
            </div>
            <div
              className={`text-[11px] mt-0.5 truncate ${
                isPublicActive
                  ? 'text-emerald-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              فتح التعليقات والمشاهدة للكل بدون أي قيود
            </div>
          </div>
        </div>
        {isPublicActive && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-4 h-4" />
            نشط
          </span>
        )}
      </button>

      {/* 2. Fan Club Only (1 Coin) */}
      <button
        type="button"
        disabled={busyAction !== null}
        onClick={() => onTrigger('fan_club_only', !settings.fanClubOnly)}
        className={`w-full min-h-[58px] p-3.5 rounded-xl border text-right flex items-center justify-between gap-3 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
          settings.fanClubOnly
            ? 'bg-amber-500 border-amber-400 text-slate-950 shadow-sm'
            : 'bg-slate-50 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 hover:border-amber-500/40'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Crown className="w-5 h-5 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight">
              {busyAction === 'fan_club_only'
                ? 'جاري تطبيق نادي المعجبين...'
                : 'نادي المعجبين بعملة واحدة'}
            </div>
            <div
              className={`text-[11px] mt-0.5 truncate ${
                settings.fanClubOnly
                  ? 'text-amber-950/80 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              قصر التعليقات على المنضمين للنادي بعملة فقط
            </div>
          </div>
        </div>
        <span
          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
            settings.fanClubOnly
              ? 'text-amber-950'
              : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {settings.fanClubOnly ? 'نشط' : 'تفعيل'}
        </span>
      </button>

      {/* 3. Paid Subscriber Comments ONLY (Never Paywalls Stream Viewing!) */}
      <button
        type="button"
        disabled={busyAction !== null}
        onClick={() => onTrigger('sub_only_chat', !settings.subOnlyChat)}
        className={`w-full min-h-[58px] p-3.5 rounded-xl border text-right flex items-center justify-between gap-3 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          settings.subOnlyChat
            ? 'bg-sky-600 border-sky-500 text-white shadow-sm'
            : 'bg-slate-50 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 hover:border-sky-500/40'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Sparkles className="w-5 h-5 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight">
              {busyAction === 'sub_only_chat'
                ? 'جاري تطبيق تعليقات المشتركين...'
                : 'المشتركين بفلوس (تعليقات فقط)'}
            </div>
            <div
              className={`text-[11px] mt-0.5 truncate ${
                settings.subOnlyChat
                  ? 'text-sky-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              يقصر الشات على المشتركين وتبقى المشاهدة مجانية للكل
            </div>
          </div>
        </div>
        <span
          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
            settings.subOnlyChat
              ? 'text-white'
              : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {settings.subOnlyChat ? 'نشط' : 'تفعيل'}
        </span>
      </button>

      <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 px-0.5">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>حماية تلقائية: مشاهدة البث تبقى مجانية ولن تُقفل بالخطأ أبداً.</span>
      </div>

      {/* Secondary Quick Controls */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => onTrigger('chat_paused', !settings.chatPaused)}
          className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors active:scale-[0.98] ${
            settings.chatPaused
              ? 'bg-rose-600 border-rose-500 text-white'
              : 'bg-slate-50 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
          }`}
        >
          <MessageCircleOff className="w-4 h-4 shrink-0" />
          <span className="whitespace-nowrap truncate">
            {settings.chatPaused ? 'استئناف الشات' : 'إيقاف التعليقات'}
          </span>
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={nextSlowMode}
          className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors active:scale-[0.98] ${
            settings.slowModeSeconds > 0
              ? 'bg-sky-600 border-sky-500 text-white'
              : 'bg-slate-50 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span className="whitespace-nowrap truncate font-mono-tabular">
            {settings.slowModeSeconds > 0
              ? `بطيء ${settings.slowModeSeconds}ث`
              : 'الوضع البطيء'}
          </span>
        </button>
      </div>

      {/* Gift Toggle Row */}
      <div className="pt-1 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-white/5">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <Gift className="w-4 h-4 text-rose-500 shrink-0" />
          <span>استقبال الهدايا أثناء البث</span>
        </div>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => onTrigger('gifts_enabled', !settings.giftsEnabled)}
          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 border ${
            settings.giftsEnabled
              ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
              : 'bg-slate-200 dark:bg-[#0B0D12] text-slate-600 dark:text-slate-400 border-slate-300 dark:border-white/10'
          }`}
        >
          {!settings.giftsEnabled && <Lock className="w-3.5 h-3.5" />}
          <span>{settings.giftsEnabled ? 'مفعّلة' : 'متوقفة'}</span>
        </button>
      </div>
    </section>
  );
};
