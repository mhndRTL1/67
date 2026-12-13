import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Crown,
  Edit3,
  Link2,
  MessageSquarePlus,
  Plus,
  Power,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  LivePollState,
  SessionAnalytics,
  SmartGuardConfig,
  SmartGuardEventLog,
} from '../types/live.ts';

interface SmartGuardPanelProps {
  isConnected: boolean;
  isLive: boolean;
  currentTitle: string;
  smartGuard: SmartGuardConfig;
  smartLogs: SmartGuardEventLog[];
  activePoll: LivePollState | null;
  analytics: SessionAnalytics;
  onUpdateSmartGuard: (patch: Partial<SmartGuardConfig>) => Promise<void>;
  onKeywordChange: (action: 'add' | 'delete', word: string) => Promise<void>;
  onUpdateTitle: (title: string) => Promise<boolean>;
  onManagePoll: (
    params: { action: 'start'; question: string; options: string[] } | { action: 'end' },
  ) => Promise<boolean>;
  onSendChat: (text: string) => Promise<void>;
  onEndLive: () => Promise<void>;
}

const HOST_PRESETS = [
  'حياكم الله جميعاً في البث! لا تنسوا التكبيس والمتابعة ❤️',
  'التعليقات الآن لأعضاء نادي المعجبين بعملة واحدة فقط 👑',
  'تم فتح التعليقات للجميع — أهلاً بالكل!',
  'نلتزم بالاحترام في الشات يا أبطال، أي سب أو روابط كتم تلقائي.',
];

export const SmartGuardPanel: React.FC<SmartGuardPanelProps> = ({
  isConnected,
  isLive,
  currentTitle,
  smartGuard,
  smartLogs,
  activePoll,
  analytics,
  onUpdateSmartGuard,
  onKeywordChange,
  onUpdateTitle,
  onManagePoll,
  onSendChat,
  onEndLive,
}) => {
  const [newKeyword, setNewKeyword] = useState('');
  const [titleDraft, setTitleDraft] = useState(currentTitle || '');
  const [savingTitle, setSavingTitle] = useState(false);

  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOption1, setPollOption1] = useState('');
  const [pollOption2, setPollOption2] = useState('');
  const [pollOption3, setPollOption3] = useState('');
  const [busyPoll, setBusyPoll] = useState(false);

  const [confirmEndStep, setConfirmEndStep] = useState(false);
  const [endingLive, setEndingLive] = useState(false);

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    const w = newKeyword.trim();
    if (!w) return;
    await onKeywordChange('add', w);
    setNewKeyword('');
  };

  const handleSaveTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleDraft.trim() || savingTitle) return;
    setSavingTitle(true);
    await onUpdateTitle(titleDraft.trim());
    setSavingTitle(false);
  };

  const handleStartPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const opts = [pollOption1, pollOption2, pollOption3]
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pollQuestion.trim() || opts.length < 2 || busyPoll) return;
    setBusyPoll(true);
    const ok = await onManagePoll({
      action: 'start',
      question: pollQuestion.trim(),
      options: opts,
    });
    setBusyPoll(false);
    if (ok) {
      setPollQuestion('');
      setPollOption1('');
      setPollOption2('');
      setPollOption3('');
    }
  };

  const handleStopPoll = async () => {
    if (busyPoll) return;
    setBusyPoll(true);
    await onManagePoll({ action: 'end' });
    setBusyPoll(false);
  };

  const handleEmergencyEnd = async () => {
    if (!confirmEndStep) {
      setConfirmEndStep(true);
      return;
    }
    setEndingLive(true);
    await onEndLive();
    setEndingLive(false);
    setConfirmEndStep(false);
  };

  if (!isConnected) {
    return (
      <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-8 text-center space-y-2">
        <Bot className="w-10 h-10 text-slate-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          النظام الذكي والتحكم الشامل
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          اتصل بالبث أو شغّل وضع المحاكاة لتفعيل الحارس الذكي للشات، التصويت المباشر، وتحليلات الجلسة.
        </p>
      </div>
    );
  }

  const totalVotes =
    activePoll?.options.reduce((acc, o) => acc + o.votes, 0) || 0;

  return (
    <div className="space-y-5">
      {/* Live Session Analytics Strip (Unboxed 4-metric grid, tabular-nums) */}
      <section className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-rose-500 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              إحصائيات الجلسة المباشرة
            </h2>
          </div>
          {analytics.topSupporter && (
            <div className="text-xs text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1.5">
              <Crown className="w-3.5 h-3.5" />
              <span>
                أبرز داعم: {analytics.topSupporter.nickname} (
                <span className="font-mono-tabular">
                  {analytics.topSupporter.diamonds}
                </span>{' '}
                ماسة)
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 dark:divide-white/10 pt-1">
          <div className="py-2 sm:px-3 first:pr-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              رسائل الشات
            </div>
            <div className="text-xl font-bold font-mono-tabular text-slate-900 dark:text-white mt-0.5">
              {analytics.totalMessages.toLocaleString('en-US')}
            </div>
          </div>
          <div className="py-2 sm:px-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              إجمالي الماسات
            </div>
            <div className="text-xl font-bold font-mono-tabular text-amber-500 mt-0.5">
              {analytics.totalDiamonds.toLocaleString('en-US')}
            </div>
          </div>
          <div className="py-2 sm:px-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              سرعة الشات / د
            </div>
            <div className="text-xl font-bold font-mono-tabular text-sky-500 mt-0.5">
              {analytics.messagesPerMinute}
            </div>
          </div>
          <div className="py-2 sm:px-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              ذروة المشاهدين
            </div>
            <div className="text-xl font-bold font-mono-tabular text-emerald-500 mt-0.5">
              {analytics.peakViewers.toLocaleString('en-US')}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Smart Auto-Moderator Engine */}
        <section className="lg:col-span-7 bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  النظام الذكي لإدارة البث تلقائياً
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  يراقب الشات لحظياً وينفذ الكتم، منع الروابط، والوضع البطيء تلقائياً
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onUpdateSmartGuard({ enabled: !smartGuard.enabled })
              }
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                smartGuard.enabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 dark:bg-[#0B0D12] text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-white/10'
              }`}
            >
              {smartGuard.enabled ? 'مفعّل' : 'متوقف'}
            </button>
          </div>

          {/* Rule Toggles */}
          <div className="divide-y divide-slate-100 dark:divide-white/5 border-t border-slate-100 dark:divide-white/5 dark:border-white/10">
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>درع منع قفل المشاهدة المدفوع تلقائياً</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  إذا تغيرت الغرفة لقفل المشاهدة بفلوس يفكها تلقائياً فوراً
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSmartGuard({
                    autoPaywallUnlock: !smartGuard.autoPaywallUnlock,
                  })
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  smartGuard.autoPaywallUnlock
                    ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-[#0B0D12] text-slate-500'
                }`}
              >
                {smartGuard.autoPaywallUnlock ? 'نشط' : 'معطّل'}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>مكافحة التكرار والإسبام</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  كتم أي حساب يرسل أكثر من {smartGuard.spamMaxMessages} رسائل خلال{' '}
                  {smartGuard.spamWindowSeconds} ثوانٍ
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSmartGuard({
                    antiSpamEnabled: !smartGuard.antiSpamEnabled,
                  })
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  smartGuard.antiSpamEnabled
                    ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-[#0B0D12] text-slate-500'
                }`}
              >
                {smartGuard.antiSpamEnabled ? 'نشط' : 'معطّل'}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>حظر الروابط والإعلانات المزعجة</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  يتصدى للروابط والدعوات الخارجية داخل الشات تلقائياً
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSmartGuard({
                    antiLinkEnabled: !smartGuard.antiLinkEnabled,
                  })
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  smartGuard.antiLinkEnabled
                    ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-[#0B0D12] text-slate-500'
                }`}
              >
                {smartGuard.antiLinkEnabled ? 'نشط' : 'معطّل'}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>وضع بطيء تلقائي عند تسارع الشات</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  يفعّل التهدئة (5ث) تلقائياً إذا تجاوز الشات{' '}
                  {smartGuard.surgeThresholdPer10s} رسالة/10ث
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSmartGuard({
                    autoSlowModeOnSurge: !smartGuard.autoSlowModeOnSurge,
                  })
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  smartGuard.autoSlowModeOnSurge
                    ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-[#0B0D12] text-slate-500'
                }`}
              >
                {smartGuard.autoSlowModeOnSurge ? 'نشط' : 'معطّل'}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  استثناء المشرفين وأعضاء نادي المعجبين
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  حماية الداعمين والمشتركين من الكتم التلقائي
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSmartGuard({
                    exemptSupporters: !smartGuard.exemptSupporters,
                  })
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  smartGuard.exemptSupporters
                    ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-[#0B0D12] text-slate-500'
                }`}
              >
                {smartGuard.exemptSupporters ? 'مستثنون' : 'الكل'}
              </button>
            </div>
          </div>

          {/* Punishment Action & Spam Sensitivity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label
                htmlFor="smart-action-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                إجراء النظام الذكي عند المخالفة
              </label>
              <select
                id="smart-action-select"
                value={smartGuard.autoAction}
                onChange={(e) =>
                  onUpdateSmartGuard({
                    autoAction: e.target.value as SmartGuardConfig['autoAction'],
                  })
                }
                className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="mute_60">كتم 60 ثانية</option>
                <option value="mute_300">كتم 5 دقائق</option>
                <option value="mute_live">كتم طوال البث</option>
                <option value="kick">طرد وحظر من البث</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="smart-spam-count"
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                حد رسائل الإسبام (خلال {smartGuard.spamWindowSeconds}ث)
              </label>
              <select
                id="smart-spam-count"
                value={smartGuard.spamMaxMessages}
                onChange={(e) =>
                  onUpdateSmartGuard({ spamMaxMessages: Number(e.target.value) })
                }
                className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
              >
                {[3, 4, 5, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} رسائل متكررة
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Blocked Keywords Filter (synced with TikTok mute_rule) */}
          <div className="pt-2 border-t border-slate-100 dark:border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                فلتر الكلمات الممنوعة (متزامن مع تيك توك)
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSmartGuard({
                    keywordFilterEnabled: !smartGuard.keywordFilterEnabled,
                  })
                }
                className={`text-xs font-semibold ${
                  smartGuard.keywordFilterEnabled
                    ? 'text-emerald-500'
                    : 'text-slate-400'
                }`}
              >
                {smartGuard.keywordFilterEnabled ? 'مفعّل' : 'متوقف'}
              </button>
            </div>

            <form onSubmit={handleAddWord} className="flex items-center gap-2">
              <input
                type="text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                placeholder="أضف كلمة ممنوعة للكتم الفوري..."
                className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={!newKeyword.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة</span>
              </button>
            </form>

            {smartGuard.blockedKeywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {smartGuard.blockedKeywords.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => onKeywordChange('delete', word)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:border-rose-500/40"
                  >
                    <span>{word}</span>
                    <X className="w-3 h-3 text-rose-500" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live Smart Guard Activity Log */}
          <div className="pt-2 border-t border-slate-100 dark:border-white/10 space-y-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              سجل تدخلات النظام الذكي ({smartLogs.length})
            </h3>
            {smartLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                النظام يراقب الشات بصمت — سيظهر هنا كل كتم أو حماية تلقائية فور حدوثها.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
                {smartLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/5 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {log.nickname}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">
                        · {log.reason}
                      </span>
                    </div>
                    <span className="text-rose-500 font-semibold whitespace-nowrap shrink-0">
                      {log.actionTaken}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Complete Stream Tools (Title, Live Poll, Quick Presets, Emergency Stop) */}
        <section className="lg:col-span-5 space-y-5">
          {/* Edit Live Title */}
          <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Edit3 className="w-4 h-4 text-sky-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                تغيير عنوان البث المباشر
              </h3>
            </div>
            <form onSubmit={handleSaveTitle} className="flex items-center gap-2">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="اكتب عنواناً جذاباً للبث..."
                maxLength={80}
                className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!titleDraft.trim() || savingTitle}
                className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {savingTitle ? 'جاري...' : 'تحديث'}
              </button>
            </form>
          </div>

          {/* Live Poll Launcher */}
          <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-amber-500 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  التصويت المباشر في الشات
                </h3>
              </div>
              {activePoll?.active && (
                <span className="text-xs font-semibold text-emerald-500">
                  شغّال الآن
                </span>
              )}
            </div>

            {activePoll?.active ? (
              <div className="space-y-3">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {activePoll.question}
                </div>
                <div className="space-y-2">
                  {activePoll.options.map((opt) => {
                    const pct =
                      totalVotes > 0
                        ? Math.round((opt.votes / totalVotes) * 100)
                        : 0;
                    return (
                      <div key={opt.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700 dark:text-slate-200">
                            {opt.text}
                          </span>
                          <span className="font-mono-tabular text-slate-500">
                            {opt.votes} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-[#0B0D12] overflow-hidden">
                          <div
                            className="h-full bg-amber-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={busyPoll}
                  onClick={handleStopPoll}
                  className="w-full min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  إنهاء التصويت وعرض النتيجة
                </button>
              </div>
            ) : (
              <form onSubmit={handleStartPoll} className="space-y-2.5">
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder="سؤال التصويت (مثال: وش نلعب القيم الجاي؟)"
                  className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={pollOption1}
                    onChange={(e) => setPollOption1(e.target.value)}
                    placeholder="الخيار الأول"
                    className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={pollOption2}
                    onChange={(e) => setPollOption2(e.target.value)}
                    placeholder="الخيار الثاني"
                    className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <input
                  type="text"
                  value={pollOption3}
                  onChange={(e) => setPollOption3(e.target.value)}
                  placeholder="خيار ثالث (اختياري)"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={
                    !pollQuestion.trim() ||
                    !pollOption1.trim() ||
                    !pollOption2.trim() ||
                    busyPoll
                  }
                  className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-40"
                >
                  إطلاق التصويت في الشات
                </button>
              </form>
            )}
          </div>

          {/* 1-Tap Host Announcements */}
          <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-emerald-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                رسائل سريعة للشات بضغطة واحدة
              </h3>
            </div>
            <div className="space-y-2">
              {HOST_PRESETS.map((msg) => (
                <button
                  key={msg}
                  type="button"
                  onClick={() => onSendChat(msg)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 hover:border-emerald-500/40 text-right text-xs text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="leading-snug">{msg}</span>
                  <Send className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          {/* Safe 2-Step Emergency End LIVE */}
          <div className="bg-white dark:bg-[#141821] border border-rose-500/20 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-500">
                <Power className="w-4 h-4 shrink-0" />
                <h3 className="text-sm font-semibold">إغلاق البث المباشر (طوارئ)</h3>
              </div>
              {confirmEndStep && (
                <button
                  type="button"
                  onClick={() => setConfirmEndStep(false)}
                  className="text-xs text-slate-500 hover:underline"
                >
                  إلغاء
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ينهي غرفة البث على خوادم تيك توك فوراً عن بُعد (مفيد لو تعطل الكمبيوتر أو Restream).
            </p>
            <button
              type="button"
              disabled={!isLive || endingLive}
              onClick={handleEmergencyEnd}
              className={`w-full min-h-[48px] rounded-xl text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-40 ${
                confirmEndStep
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-600/15 border border-rose-500/30 text-rose-600 dark:text-rose-400'
              }`}
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {!isLive
                  ? 'البث متوقف بالفعل'
                  : endingLive
                    ? 'جاري إنهاء البث...'
                    : confirmEndStep
                      ? 'اضغط مرة ثانية لتأكيد إنهاء البث نهائياً!'
                      : 'إنهاء البث عن بُعد'}
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
