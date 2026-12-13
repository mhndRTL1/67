import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Ban,
  CheckCircle2,
  Crown,
  Gift,
  MessageSquare,
  Pin,
  PinOff,
  Send,
  Shield,
  ShieldOff,
  UserCheck,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  LiveChatItem,
  ModerationActionType,
  MuteDurationSeconds,
  PinnedCommentInfo,
  RoomSettingsState,
} from '../types/live.ts';

interface ModerateParams {
  action: ModerationActionType;
  userId?: string;
  secUserId?: string;
  uniqueId?: string;
  nickname?: string;
  duration?: MuteDurationSeconds;
  msgId?: string;
  messageText?: string;
}

interface LiveChatPanelProps {
  messages: LiveChatItem[];
  settings: RoomSettingsState;
  pinnedMessage?: PinnedCommentInfo | null;
  isLive: boolean;
  busyModeration: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onModerate: (params: ModerateParams) => Promise<boolean>;
}

type ChatFilter = 'all' | 'fan_club' | 'gifts';

const MUTE_DURATIONS: Array<{ value: MuteDurationSeconds; label: string }> = [
  { value: 30, label: 'كتم 30 ثانية' },
  { value: 60, label: 'كتم 1 دقيقة' },
  { value: 300, label: 'كتم 5 دقائق' },
  { value: 0, label: 'كتم طوال البث' },
];

export const LiveChatPanel: React.FC<LiveChatPanelProps> = ({
  messages,
  settings,
  pinnedMessage,
  isLive,
  busyModeration,
  onSendMessage,
  onModerate,
}) => {
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [selectedItem, setSelectedItem] = useState<LiveChatItem | null>(null);
  const [showManualMute, setShowManualMute] = useState(false);
  const [manualUsername, setManualUsername] = useState('');
  const [manualDuration, setManualDuration] = useState<MuteDurationSeconds>(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filteredMessages = messages.filter((item) => {
    if (filter === 'fan_club') return item.isFanClub || item.type === 'system';
    if (filter === 'gifts') return item.type === 'gift';
    return true;
  });

  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [filteredMessages.length, autoScroll]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
    setAutoScroll(nearBottom);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await onSendMessage(draft);
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const handleDrawerAction = async (
    action: ModerationActionType,
    duration?: MuteDurationSeconds,
  ) => {
    if (!selectedItem || busyModeration) return;
    const ok = await onModerate({
      action,
      userId: selectedItem.userId,
      secUserId: selectedItem.secUserId,
      uniqueId: selectedItem.uniqueId,
      nickname: selectedItem.nickname,
      duration,
      msgId: selectedItem.msgId,
      messageText: selectedItem.message,
    });
    if (ok) {
      setSelectedItem(null);
    }
  };

  const handleManualMuteSubmit = async (
    e: React.FormEvent,
    action: 'mute' | 'kick',
  ) => {
    e.preventDefault();
    if (!manualUsername.trim() || busyModeration) return;
    const ok = await onModerate({
      action,
      uniqueId: manualUsername.trim().replace(/^@/, ''),
      duration: action === 'mute' ? manualDuration : undefined,
    });
    if (ok) {
      setManualUsername('');
      setShowManualMute(false);
    }
  };

  return (
    <section
      aria-label="محادثة البث المباشر"
      className="flex flex-col h-full min-h-[280px] bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden"
    >
      {/* Header & Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            الدردشة المباشرة
          </h2>
          {settings.subOnlyChat && (
            <span className="text-xs font-medium text-sky-600 dark:text-sky-400 whitespace-nowrap shrink-0">
              · المشتركين فقط
            </span>
          )}
          {settings.fanClubOnly && (
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
              · نادي المعجبين
            </span>
          )}
          {settings.liveSubOnlyLocked && (
            <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0">
              · المشاهدة مقفلة
            </span>
          )}
          {settings.chatPaused && (
            <span className="text-xs font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0">
              · متوقفة
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowManualMute((v) => !v)}
            aria-label="كتم أو حظر بالاسم"
            className={`min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 ${
              showManualMute
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'bg-slate-100 dark:bg-[#0B0D12] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
            }`}
          >
            <UserX className="w-3.5 h-3.5" />
            <span>كتم شخص</span>
          </button>

          {/* Interactive Filter Segmented Tabs */}
          <div
            role="tablist"
            aria-label="تصفية الشات"
            className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B0D12] rounded-xl shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[32px] ${
                filter === 'all'
                  ? 'bg-white dark:bg-[#1E2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              الكل
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'fan_club'}
              onClick={() => setFilter('fan_club')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[32px] ${
                filter === 'fan_club'
                  ? 'bg-white dark:bg-[#1E2430] text-amber-600 dark:text-amber-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              المعجبين
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'gifts'}
              onClick={() => setFilter('gifts')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[32px] ${
                filter === 'gifts'
                  ? 'bg-white dark:bg-[#1E2430] text-rose-600 dark:text-rose-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              الهدايا
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Quick Manual Mute/Kick Bar */}
      {showManualMute && (
        <form
          onSubmit={(e) => handleManualMuteSubmit(e, 'mute')}
          className="px-4 py-3 bg-slate-50 dark:bg-[#0F131A] border-b border-slate-200 dark:border-white/10 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              dir="ltr"
              value={manualUsername}
              onChange={(e) => setManualUsername(e.target.value)}
              placeholder="@username"
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
            <select
              value={manualDuration}
              onChange={(e) =>
                setManualDuration(Number(e.target.value) as MuteDurationSeconds)
              }
              aria-label="مدة الكتم"
              className="h-10 px-2.5 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value={30}>30ث</option>
              <option value={60}>1د</option>
              <option value={300}>5د</option>
              <option value={0}>طوال البث</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="submit"
              disabled={!manualUsername.trim() || busyModeration}
              className="min-h-[42px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>كتم اليوزر</span>
            </button>
            <button
              type="button"
              disabled={!manualUsername.trim() || busyModeration}
              onClick={(e) => handleManualMuteSubmit(e, 'kick')}
              className="min-h-[42px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>طرد وحظر</span>
            </button>
          </div>
        </form>
      )}

      {/* Pinned Message Banner */}
      {pinnedMessage && (
        <div className="flex items-center justify-between gap-2 px-4 py-2 bg-amber-50/90 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-500/20 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Pin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-semibold text-amber-900 dark:text-amber-200 shrink-0">
              {pinnedMessage.nickname}:
            </span>
            <span className="text-amber-800 dark:text-amber-100 truncate">
              {pinnedMessage.message}
            </span>
          </div>
          <button
            type="button"
            disabled={busyModeration}
            onClick={() =>
              onModerate({
                action: 'unpin_comment',
                msgId: pinnedMessage.msgId,
              })
            }
            aria-label="إلغاء تثبيت التعليق"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-200/40 shrink-0"
          >
            <PinOff className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Chat Stream Body */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={listRef}
          onScroll={handleScroll}
          className="h-full max-h-[340px] lg:max-h-[520px] overflow-y-auto px-3 py-2 space-y-1"
        >
          {filteredMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center px-3">
              <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isLive
                  ? 'بانتظار رسائل المشاهدين... اضغط على أي رسالة لكتم أو حظر صاحبها فوراً.'
                  : 'لم تبدأ رسائل البث بعد — تأكد من بدء البث أو جرب وضع المحاكاة.'}
              </p>
            </div>
          ) : (
            filteredMessages.map((item) => {
              if (item.type === 'system') {
                return (
                  <div
                    key={item.id}
                    className="py-1.5 px-3 my-1 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#0B0D12] rounded-lg"
                  >
                    {item.message}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedItem(item)}
                  className="w-full text-right flex items-start gap-2.5 px-2.5 py-2 rounded-xl border-b border-slate-100 dark:border-white/5 last:border-b-0 hover:bg-slate-50 dark:hover:bg-white/[0.04] active:bg-slate-100 dark:active:bg-white/[0.07] transition-colors min-h-[48px]"
                >
                  <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-[#1F2533] flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0 mt-0.5">
                    {item.type === 'gift' ? (
                      <Gift className="w-3.5 h-3.5 text-rose-500" />
                    ) : item.isFanClub ? (
                      <Crown className="w-3.5 h-3.5 text-amber-500" />
                    ) : (
                      item.nickname.slice(0, 1)
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.nickname}
                      </span>
                      {item.isFanClub && (
                        <span className="text-amber-600 dark:text-amber-400 font-medium font-mono-tabular">
                          · معجبين {item.fanClubLevel || 1}
                        </span>
                      )}
                      {item.isSubscriber && (
                        <span className="text-sky-600 dark:text-sky-400 font-medium">
                          · مشترك
                        </span>
                      )}
                      {item.isModerator && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-medium">
                          · <Shield className="w-3 h-3" /> مشرف
                        </span>
                      )}
                      {item.type === 'gift' && item.diamondCount ? (
                        <span className="text-rose-600 dark:text-rose-400 font-medium font-mono-tabular">
                          · {item.diamondCount} عملة
                        </span>
                      ) : null}
                    </div>
                    <p
                      className={`text-sm leading-relaxed break-words mt-0.5 ${
                        item.type === 'gift'
                          ? 'text-rose-600 dark:text-rose-300 font-medium'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {item.message}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {!autoScroll && filteredMessages.length > 4 && (
          <button
            type="button"
            onClick={() => {
              setAutoScroll(true);
              if (listRef.current) {
                listRef.current.scrollTop = listRef.current.scrollHeight;
              }
            }}
            className="absolute bottom-3 left-3 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium shadow-lg min-h-[40px]"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>أحدث الرسائل</span>
          </button>
        )}
      </div>

      {/* Quick Host Message Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 p-3 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0F131A]"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="أرسل رسالة أو تنبيه في الشات..."
          maxLength={150}
          className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          aria-label="إرسال إلى الشات"
          className="min-w-[44px] h-11 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 active:scale-[0.98] transition-transform whitespace-nowrap shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">إرسال</span>
        </button>
      </form>

      {/* Mobile Bottom Action Sheet for Selected Viewer */}
      {selectedItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`إدارة ${selectedItem.nickname}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm"
          onClick={() => setSelectedItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-[#141821] border-t sm:border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-3xl p-5 pb-7 space-y-4 shadow-2xl"
          >
            {/* Grab Handle */}
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            {/* User Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {selectedItem.nickname}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <span dir="ltr" className="font-mono-tabular">
                    @{selectedItem.uniqueId}
                  </span>
                  {selectedItem.isFanClub && (
                    <span className="text-amber-600 dark:text-amber-400">
                      · معجبين {selectedItem.fanClubLevel || 1}
                    </span>
                  )}
                  {selectedItem.isSubscriber && (
                    <span className="text-sky-600 dark:text-sky-400">
                      · مشترك
                    </span>
                  )}
                  {selectedItem.isModerator && (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      · مشرف
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="إغلاق"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-slate-600 dark:text-slate-300 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Selected Message Quote */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/5 text-sm text-slate-700 dark:text-slate-200 break-words">
              {selectedItem.message}
            </div>

            {/* Mute Durations */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                كتم التعليقات عن هذا الشخص
              </div>
              <div className="grid grid-cols-2 gap-2">
                {MUTE_DURATIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={busyModeration}
                    onClick={() => handleDrawerAction('mute', opt.value)}
                    className="min-h-[46px] px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
                  >
                    <VolumeX className="w-4 h-4 shrink-0" />
                    <span className="whitespace-nowrap">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Additional Moderation Controls */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-white/5">
              <button
                type="button"
                disabled={busyModeration}
                onClick={() => handleDrawerAction('unmute')}
                className="min-h-[46px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Volume2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="whitespace-nowrap">فك الكتم</span>
              </button>

              <button
                type="button"
                disabled={busyModeration}
                onClick={() => handleDrawerAction('kick')}
                className="min-h-[46px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Ban className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">حظر من البث</span>
              </button>

              {selectedItem.type === 'chat' && (
                <button
                  type="button"
                  disabled={busyModeration}
                  onClick={() => handleDrawerAction('pin_comment')}
                  className="min-h-[46px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Pin className="w-4 h-4 text-sky-500 shrink-0" />
                  <span className="whitespace-nowrap">تثبيت التعليق</span>
                </button>
              )}

              <button
                type="button"
                disabled={busyModeration}
                onClick={() =>
                  handleDrawerAction(
                    selectedItem.isModerator ? 'unset_admin' : 'set_admin',
                  )
                }
                className="min-h-[46px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {selectedItem.isModerator ? (
                  <>
                    <ShieldOff className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="whitespace-nowrap">إزالة الإشراف</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="whitespace-nowrap">تعيين مشرف</span>
                  </>
                )}
              </button>
            </div>

            {busyModeration && (
              <div className="flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <CheckCircle2 className="w-3.5 h-3.5 animate-spin" />
                <span>جاري تنفيذ الإجراء على بثك...</span>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
