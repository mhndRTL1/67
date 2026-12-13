import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Code2,
  Crown,
  Gift,
  LockOpen,
  MessageCircleOff,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
  UserX,
  Users,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  ControlActionType,
  CustomEndpointMapping,
  DispatchAttemptTrace,
  ModerationActionType,
  ModerationListsResponse,
  MuteDurationSeconds,
  RoomSettingsState,
  SessionStatusResponse,
} from '../types/live.ts';

interface ModerateParams {
  action: ModerationActionType;
  userId?: string;
  secUserId?: string;
  uniqueId?: string;
  nickname?: string;
  duration?: MuteDurationSeconds;
}

interface SettingsAndInspectorProps {
  status: SessionStatusResponse;
  settings: RoomSettingsState;
  busyAction: ControlActionType | null;
  busyModeration: boolean;
  lastAttempts: DispatchAttemptTrace[];
  customMapping: CustomEndpointMapping | null;
  moderationLists: ModerationListsResponse | null;
  loadingLists: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onTrigger: (
    action: ControlActionType,
    value: boolean | number,
    options?: { customMapping?: CustomEndpointMapping },
  ) => Promise<void>;
  onModerate: (params: ModerateParams) => Promise<boolean>;
  onRefreshModerationLists: () => Promise<void>;
  onSaveCustomMapping: (mapping: CustomEndpointMapping | null) => void;
  onParseCurl: (curlText: string) => Promise<CustomEndpointMapping | null>;
  onRefreshRoom: () => Promise<void>;
}

export const SettingsAndInspector: React.FC<SettingsAndInspectorProps> = ({
  status,
  settings,
  busyAction,
  busyModeration,
  lastAttempts,
  customMapping,
  moderationLists,
  loadingLists,
  isDark,
  onToggleTheme,
  onTrigger,
  onModerate,
  onRefreshModerationLists,
  onSaveCustomMapping,
  onParseCurl,
  onRefreshRoom,
}) => {
  const [curlInput, setCurlInput] = useState('');
  const [curlError, setCurlError] = useState<string | null>(null);
  const [parsingCurl, setParsingCurl] = useState(false);
  const [showAdvancedCurl, setShowAdvancedCurl] = useState(Boolean(customMapping));

  const [payloadOnDraft, setPayloadOnDraft] = useState(
    customMapping?.payloadOn || '',
  );
  const [payloadOffDraft, setPayloadOffDraft] = useState(
    customMapping?.payloadOff || '',
  );
  const [payloadSavedMsg, setPayloadSavedMsg] = useState<string | null>(null);

  const [listTab, setListTab] = useState<
    'muted' | 'kicked' | 'admins' | 'audience'
  >('muted');
  const [manualUser, setManualUser] = useState('');
  const [manualDuration, setManualDuration] = useState<MuteDurationSeconds>(0);

  useEffect(() => {
    setPayloadOnDraft(customMapping?.payloadOn || '');
    setPayloadOffDraft(customMapping?.payloadOff || '');
  }, [customMapping]);

  const handleImportCurl = async (e: React.FormEvent) => {
    e.preventDefault();
    setCurlError(null);
    setParsingCurl(true);
    try {
      const parsed = await onParseCurl(curlInput);
      if (parsed) {
        onSaveCustomMapping(parsed);
        setCurlInput('');
      }
    } catch (err: any) {
      setCurlError(String(err?.message || 'تعذر تحليل الأمر.'));
    } finally {
      setParsingCurl(false);
    }
  };

  const handleUpdatePayloads = () => {
    if (!customMapping) return;
    onSaveCustomMapping({
      ...customMapping,
      payloadOn: payloadOnDraft,
      payloadOff: payloadOffDraft,
    });
    setPayloadSavedMsg('تم حفظ قوالب التشغيل والإيقاف.');
    window.setTimeout(() => setPayloadSavedMsg(null), 2500);
  };

  const handleManualModeration = async (action: 'mute' | 'kick' | 'set_admin') => {
    const clean = manualUser.trim().replace(/^@/, '');
    if (!clean || busyModeration) return;
    const ok = await onModerate({
      action,
      uniqueId: clean,
      duration: action === 'mute' ? manualDuration : undefined,
    });
    if (ok) {
      setManualUser('');
    }
  };

  const roomAuth = status.room?.roomAuth;
  const isPaywallLocked =
    settings.liveSubOnlyLocked || roomAuth?.liveSubOnly === 1;
  const mutedList = moderationLists?.mutedUsers || [];
  const kickedList = moderationLists?.kickedUsers || [];
  const adminList = moderationLists?.adminUsers || [];
  const audienceList = moderationLists?.audienceUsers || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: All Room Controls */}
      <section className="lg:col-span-6 bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              إعدادات غرفة البث
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تُرسل الأوامر مباشرة مع حماية إبقاء المشاهدة مجانية للجميع
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshRoom}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-200 dark:hover:bg-[#1C222E]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>مزامنة</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/5">
          {/* Emergency / Safety Unlock Row */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onTrigger('unlock_live_paywall', true)}
            className={`w-full px-5 py-4 flex items-center justify-between gap-4 text-right transition-colors min-h-[68px] ${
              isPaywallLocked
                ? 'bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/70 dark:hover:bg-rose-950/40'
                : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <LockOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  إلغاء قفل مشاهدة البث (فتح المشاهدة مجاناً)
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  يوقف قفل المشتركين بفلوس ويعيد مشاهدة البث مجانية للجميع
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                isPaywallLocked
                  ? 'text-rose-500'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isPaywallLocked ? 'مقفل — افتح الآن' : 'مفتوح للجميع'}
            </span>
          </button>

          {/* Everyone Public Reset */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              onTrigger('everyone', true, {
                customMapping: customMapping || undefined,
              })
            }
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors min-h-[68px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  فتح التعليقات للجميع (عام)
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  يلغي أي تقييد ويعيد التعليقات والمشاهدة للجميع فوراً
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                !settings.fanClubOnly &&
                !settings.subOnlyChat &&
                !settings.chatPaused &&
                !isPaywallLocked
                  ? 'text-emerald-500'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {!settings.fanClubOnly &&
              !settings.subOnlyChat &&
              !settings.chatPaused &&
              !isPaywallLocked
                ? 'عام'
                : 'تفعيل'}
            </span>
          </button>

          {/* Regular Fan Club Only (1 Coin) */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              onTrigger('fan_club_only', !settings.fanClubOnly, {
                customMapping: customMapping || undefined,
              })
            }
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors min-h-[68px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <Crown className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  نادي المعجبين بعملة واحدة
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  قصر التعليقات على المنضمين للنادي بعملة فقط
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                settings.fanClubOnly
                  ? 'text-amber-500'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {settings.fanClubOnly ? 'مفعّل' : 'متوقف'}
            </span>
          </button>

          {/* Paid Subscriber Comments ONLY */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              onTrigger('sub_only_chat', !settings.subOnlyChat, {
                customMapping: customMapping || undefined,
              })
            }
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors min-h-[68px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  المشتركين بفلوس (تعليقات فقط)
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  يقصر الدردشة على المشتركين وتبقى المشاهدة مجانية للجميع
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                settings.subOnlyChat
                  ? 'text-sky-500'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {settings.subOnlyChat ? 'مفعّل' : 'متوقف'}
            </span>
          </button>

          {/* Pause Chat */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onTrigger('chat_paused', !settings.chatPaused)}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors min-h-[68px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <MessageCircleOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  إيقاف الدردشة مؤقتاً
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  منع جميع التعليقات مؤقتاً وقت التركيز
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                settings.chatPaused
                  ? 'text-rose-500'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {settings.chatPaused ? 'مكتومة' : 'مفتوحة'}
            </span>
          </button>

          {/* Slow Mode Selector */}
          <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 min-h-[68px]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  الوضع البطيء للتعليقات
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  الفاصل الزمني بين تعليقات المشاهد
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B0D12] rounded-xl">
              {[0, 5, 15, 30, 60].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onTrigger('slow_mode', sec)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg font-mono-tabular min-h-[34px] transition-colors ${
                    settings.slowModeSeconds === sec
                      ? 'bg-white dark:bg-[#1E2430] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {sec === 0 ? 'إيقاف' : `${sec}ث`}
                </button>
              ))}
            </div>
          </div>

          {/* Gifts */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onTrigger('gifts_enabled', !settings.giftsEnabled)}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors min-h-[68px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  استقبال الهدايا
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  تفعيل أو إيقاف إرسال الهدايا في الغرفة
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                settings.giftsEnabled
                  ? 'text-emerald-500'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {settings.giftsEnabled ? 'مفعّلة' : 'متوقفة'}
            </span>
          </button>

          {/* Appearance */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors min-h-[64px]"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  مظهر الواجهة
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  التبديل بين الوضع الليلي المريح للألعاب والوضع النهاري
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
              <span>{isDark ? 'ليلي' : 'نهاري'}</span>
              <ChevronLeft className="w-4 h-4" />
            </span>
          </button>
        </div>
      </section>

      {/* Right Column: Muted/Kicked Manager, Live Room Auth Inspector, Dispatch Trace */}
      <section className="lg:col-span-6 space-y-5">
        {/* Muted & Kicked Users Manager */}
        <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserX className="w-4 h-4 text-rose-500 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                إدارة المكتومين والمحظورين
              </h2>
            </div>
            <button
              type="button"
              disabled={loadingLists}
              onClick={onRefreshModerationLists}
              className="min-h-[38px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingLists ? 'animate-spin' : ''}`}
              />
              <span>جلب القائمة</span>
            </button>
          </div>

          {/* Manual Mute/Kick/Mod Input */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={manualUser}
                onChange={(e) => setManualUser(e.target.value)}
                placeholder="@username أو رقم المستخدم"
                className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              <select
                value={manualDuration}
                onChange={(e) =>
                  setManualDuration(Number(e.target.value) as MuteDurationSeconds)
                }
                aria-label="مدة الكتم"
                className="h-11 px-2.5 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-slate-100"
              >
                <option value={30}>30 ثانية</option>
                <option value={60}>1 دقيقة</option>
                <option value={300}>5 دقائق</option>
                <option value={0}>طوال البث</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!manualUser.trim() || busyModeration}
                onClick={() => handleManualModeration('mute')}
                className="min-h-[42px] px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-40 whitespace-nowrap"
              >
                <VolumeX className="w-3.5 h-3.5 shrink-0" />
                <span>كتم</span>
              </button>
              <button
                type="button"
                disabled={!manualUser.trim() || busyModeration}
                onClick={() => handleManualModeration('kick')}
                className="min-h-[42px] px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-40 whitespace-nowrap"
              >
                <Ban className="w-3.5 h-3.5 shrink-0" />
                <span>حظر</span>
              </button>
              <button
                type="button"
                disabled={!manualUser.trim() || busyModeration}
                onClick={() => handleManualModeration('set_admin')}
                className="min-h-[42px] px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-40 whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>مشرف</span>
              </button>
            </div>
          </div>

          {/* Segmented List Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-[#0B0D12] rounded-xl">
            <button
              type="button"
              onClick={() => setListTab('muted')}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors font-mono-tabular whitespace-nowrap ${
                listTab === 'muted'
                  ? 'bg-white dark:bg-[#1E2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              المكتومين ({mutedList.length})
            </button>
            <button
              type="button"
              onClick={() => setListTab('kicked')}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors font-mono-tabular whitespace-nowrap ${
                listTab === 'kicked'
                  ? 'bg-white dark:bg-[#1E2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              المحظورين ({kickedList.length})
            </button>
            <button
              type="button"
              onClick={() => setListTab('admins')}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors font-mono-tabular whitespace-nowrap ${
                listTab === 'admins'
                  ? 'bg-white dark:bg-[#1E2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              المشرفين ({adminList.length})
            </button>
            <button
              type="button"
              onClick={() => setListTab('audience')}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors font-mono-tabular whitespace-nowrap ${
                listTab === 'audience'
                  ? 'bg-white dark:bg-[#1E2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              المتواجدين ({audienceList.length})
            </button>
          </div>

          {/* People Entries */}
          <div className="divide-y divide-slate-100 dark:divide-white/5 max-h-[260px] overflow-y-auto">
            {(() => {
              const activeItems =
                listTab === 'muted'
                  ? mutedList
                  : listTab === 'kicked'
                    ? kickedList
                    : listTab === 'admins'
                      ? adminList
                      : audienceList;

              if (activeItems.length === 0) {
                const emptyText =
                  listTab === 'muted'
                    ? 'لا يوجد مشاهدون مكتومون حالياً.'
                    : listTab === 'kicked'
                      ? 'لا يوجد مشاهدون محظورون حالياً.'
                      : listTab === 'admins'
                        ? 'لا يوجد مشرفون معينون في الغرفة حالياً.'
                        : 'قائمة المتواجدين غير متاحة أو فارغة حالياً.';
                return (
                  <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    {emptyText}
                  </div>
                );
              }

              return activeItems.map((u) => (
                <div
                  key={`${listTab}-${u.userId}`}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {u.nickname}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular truncate">
                      {u.uniqueId ? `@${u.uniqueId}` : u.userId}
                      {listTab === 'muted' && u.durationSeconds
                        ? ` · ${u.durationSeconds}ث`
                        : ''}
                      {listTab === 'audience' && typeof u.score === 'number'
                        ? ` · ${u.score} نقطة`
                        : ''}
                    </div>
                  </div>

                  {listTab === 'muted' || listTab === 'kicked' ? (
                    <button
                      type="button"
                      disabled={busyModeration}
                      onClick={() =>
                        onModerate({
                          action: listTab === 'muted' ? 'unmute' : 'unkick',
                          userId: u.userId,
                          secUserId: u.secUserId,
                          uniqueId: u.uniqueId,
                          nickname: u.nickname,
                        })
                      }
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{listTab === 'muted' ? 'فك الكتم' : 'فك الحظر'}</span>
                    </button>
                  ) : listTab === 'admins' ? (
                    <button
                      type="button"
                      disabled={busyModeration}
                      onClick={() =>
                        onModerate({
                          action: 'unset_admin',
                          userId: u.userId,
                          secUserId: u.secUserId,
                          uniqueId: u.uniqueId,
                          nickname: u.nickname,
                        })
                      }
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      إزالة إشراف
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyModeration}
                        onClick={() =>
                          onModerate({
                            action: 'mute',
                            userId: u.userId,
                            secUserId: u.secUserId,
                            uniqueId: u.uniqueId,
                            nickname: u.nickname,
                            duration: 60,
                          })
                        }
                        className="min-h-[38px] px-2.5 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 text-xs font-semibold whitespace-nowrap"
                      >
                        كتم
                      </button>
                      <button
                        type="button"
                        disabled={busyModeration}
                        onClick={() =>
                          onModerate({
                            action: 'kick',
                            userId: u.userId,
                            secUserId: u.secUserId,
                            uniqueId: u.uniqueId,
                            nickname: u.nickname,
                          })
                        }
                        className="min-h-[38px] px-2.5 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold whitespace-nowrap"
                      >
                        طرد
                      </button>
                    </div>
                  )}
                </div>
              ));
            })()}
          </div>
        </div>

        {/* Live Room Auth Status */}
        <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                حالة صلاحيات البث الفعلية (room/info)
              </h2>
            </div>
            {isPaywallLocked && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-500">
                <AlertTriangle className="w-3.5 h-3.5" />
                قفل المشاهدة نشط
              </span>
            )}
          </div>

          {roomAuth ? (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono-tabular">
              <div>
                <span className="text-slate-400">live_sub_only: </span>
                <span
                  className={
                    roomAuth.liveSubOnly === 1
                      ? 'text-rose-500 font-bold'
                      : 'text-emerald-500 font-semibold'
                  }
                >
                  {roomAuth.liveSubOnly ?? 0}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Chat: </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {String(roomAuth.chat)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">ChatL2: </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {String(roomAuth.chatL2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">ChatSubOnly: </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {String(roomAuth.chatSubOnly)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Gift: </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {String(roomAuth.gift)}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              اضغط «مزامنة» لعرض حالة الغرفة المباشرة من خادم تيك توك.
            </div>
          )}
        </div>

        {/* Last TikTok API Dispatch Trace */}
        <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              سجل الاستجابة المباشر مع خادم تيك توك
            </h3>
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              {status.cookieSummary.targetIdc}
            </span>
          </div>

          {lastAttempts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
              اضغط أي زر تحكم لعرض استجابة خادم تيك توك الفعلية هنا (دون إظهار الكوكيز).
            </p>
          ) : (
            <div className="space-y-2">
              {lastAttempts.map((attempt, i) => (
                <div
                  key={`${attempt.endpoint}-${i}`}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                      {attempt.succeeded ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      )}
                      <span
                        dir="ltr"
                        className="font-mono-tabular text-[11px] truncate max-w-[200px]"
                      >
                        {attempt.endpoint}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-slate-500 shrink-0">
                      {attempt.httpStatus ?? 'ERR'} · {attempt.durationMs}ms
                    </span>
                  </div>
                  {attempt.payloadSummary && (
                    <div
                      dir="ltr"
                      className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400"
                    >
                      {attempt.payloadSummary}
                    </div>
                  )}
                  <div className="text-slate-600 dark:text-slate-300">
                    {attempt.promptMessage}
                    {attempt.tiktokStatusCode !== null
                      ? ` (code: ${attempt.tiktokStatusCode})`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Optional Collapsible Advanced cURL Binding */}
        <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvancedCurl((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-2 text-right min-h-[52px]"
          >
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                تخصيص متقدم (اختياري)
              </span>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${
                showAdvancedCurl ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showAdvancedCurl && (
            <div className="px-5 pb-5 space-y-3 border-t border-slate-100 dark:border-white/5 pt-3">
              {customMapping ? (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      مسار مخصص محفوظ
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaveCustomMapping(null)}
                      className="text-xs text-rose-500 hover:underline"
                    >
                      إلغاء الربط
                    </button>
                  </div>
                  <div
                    dir="ltr"
                    className="font-mono-tabular text-[11px] text-slate-700 dark:text-slate-300 break-all"
                  >
                    {customMapping.url}
                  </div>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={payloadOnDraft}
                    onChange={(e) => setPayloadOnDraft(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-[11px] font-mono-tabular"
                  />
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={payloadOffDraft}
                    onChange={(e) => setPayloadOffDraft(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-[11px] font-mono-tabular"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleUpdatePayloads}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
                    >
                      حفظ التعديلات
                    </button>
                    {payloadSavedMsg && (
                      <span className="text-[11px] text-emerald-500">
                        {payloadSavedMsg}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleImportCurl} className="space-y-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    لا يلزم استخدام هذا الخيار لأن الأزرار تعمل مباشرة. استخدمه فقط إذا أردت تجربة مسار طلب مخصص.
                  </p>
                  <textarea
                    rows={3}
                    dir="ltr"
                    value={curlInput}
                    onChange={(e) => setCurlInput(e.target.value)}
                    placeholder="curl 'https://webcast.tiktok.com/webcast/...' -X POST --data-raw '...'"
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {curlError && (
                    <p className="text-xs text-rose-500">{curlError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={!curlInput.trim() || parsingCurl}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold disabled:opacity-40"
                  >
                    {parsingCurl ? 'جاري التحليل...' : 'حفظ المسار المخصص'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
