import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Eye,
  Heart,
  KeyRound,
  LogOut,
  Play,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Wifi,
  XCircle,
} from 'lucide-react';
import { ControlDeck } from './components/ControlDeck.tsx';
import { CookieConnectView } from './components/CookieConnectView.tsx';
import { LiveChatPanel } from './components/LiveChatPanel.tsx';
import { LiveStreamPlayer } from './components/LiveStreamPlayer.tsx';
import { SettingsAndInspector } from './components/SettingsAndInspector.tsx';
import { SmartGuardPanel } from './components/SmartGuardPanel.tsx';
import type {
  ControlActionType,
  ControlResponse,
  CookieInspectionReport,
  CustomEndpointMapping,
  DispatchAttemptTrace,
  LiveChatItem,
  ModerationActionType,
  ModerationListsResponse,
  ModerationResponse,
  MuteDurationSeconds,
  RoomSettingsState,
  SessionAnalytics,
  SessionStatusResponse,
  SmartGuardConfig,
} from './types/live.ts';

type ActiveTab = 'control' | 'smart' | 'settings' | 'connect';

const LOCAL_COOKIE_KEY = 'tt_live_bridge_saved_prefs_v1';
const LOCAL_THEME_KEY = 'tt_live_bridge_theme_v1';
const LOCAL_CUSTOM_MAP_KEY = 'tt_live_bridge_custom_map_v1';

const DEFAULT_SETTINGS: RoomSettingsState = {
  commentMode: 'everyone',
  fanClubOnly: false,
  subOnlyChat: false,
  liveSubOnlyLocked: false,
  chatPaused: false,
  slowModeSeconds: 0,
  giftsEnabled: true,
  lastUpdatedAt: null,
};

const DEFAULT_SMART_GUARD: SmartGuardConfig = {
  enabled: true,
  autoPaywallUnlock: true,
  antiSpamEnabled: true,
  spamMaxMessages: 4,
  spamWindowSeconds: 10,
  antiLinkEnabled: true,
  keywordFilterEnabled: true,
  blockedKeywords: [],
  autoAction: 'mute_60',
  exemptSupporters: true,
  autoSlowModeOnSurge: true,
  surgeThresholdPer10s: 15,
};

const DEFAULT_ANALYTICS: SessionAnalytics = {
  totalMessages: 0,
  totalGifts: 0,
  totalDiamonds: 0,
  uniqueChatters: 0,
  peakViewers: 0,
  messagesPerMinute: 0,
  topSupporter: null,
};

interface SavedLocalPrefs {
  remember: boolean;
  username: string;
  cookieInput: string;
  targetIdc: string;
  roomIdOverride: string;
}

function loadSavedPrefs(): SavedLocalPrefs {
  try {
    const raw = localStorage.getItem(LOCAL_COOKIE_KEY);
    if (!raw) {
      return {
        remember: false,
        username: '',
        cookieInput: '',
        targetIdc: '',
        roomIdOverride: '',
      };
    }
    const parsed = JSON.parse(raw) as Partial<SavedLocalPrefs>;
    return {
      remember: Boolean(parsed.remember),
      username: typeof parsed.username === 'string' ? parsed.username : '',
      cookieInput:
        typeof parsed.cookieInput === 'string' ? parsed.cookieInput : '',
      targetIdc: typeof parsed.targetIdc === 'string' ? parsed.targetIdc : '',
      roomIdOverride:
        typeof parsed.roomIdOverride === 'string' ? parsed.roomIdOverride : '',
    };
  } catch {
    return {
      remember: false,
      username: '',
      cookieInput: '',
      targetIdc: '',
      roomIdOverride: '',
    };
  }
}

export default function App() {
  const [savedPrefs, setSavedPrefs] = useState<SavedLocalPrefs>(() =>
    loadSavedPrefs(),
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_THEME_KEY);
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });
  const [customMapping, setCustomMapping] =
    useState<CustomEndpointMapping | null>(() => {
      try {
        const raw = localStorage.getItem(LOCAL_CUSTOM_MAP_KEY);
        return raw ? (JSON.parse(raw) as CustomEndpointMapping) : null;
      } catch {
        return null;
      }
    });

  // Session bearer token kept strictly in React memory
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [status, setStatus] = useState<SessionStatusResponse | null>(null);
  const [chatMessages, setChatMessages] = useState<LiveChatItem[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('connect');

  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<ControlActionType | null>(null);
  const [busyModeration, setBusyModeration] = useState(false);
  const [moderationLists, setModerationLists] =
    useState<ModerationListsResponse | null>(null);
  const [loadingLists, setLoadingLists] = useState(false);
  const [lastAttempts, setLastAttempts] = useState<DispatchAttemptTrace[]>([]);
  const [lastControlError, setLastControlError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4500);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(LOCAL_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Authenticated SSE stream over fetch ReadableStream (no token in URL)
  useEffect(() => {
    if (!sessionToken) return;
    const controller = new AbortController();

    async function subscribeEvents() {
      try {
        const res = await fetch('/api/tiktok/events', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${sessionToken}`,
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            if (!block.trim() || block.startsWith(':')) continue;
            let eventName = 'message';
            let dataLine = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLine += line.slice(5).trim();
              }
            }
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(dataLine);
              if (eventName === 'status') {
                setStatus(payload as SessionStatusResponse);
              } else if (eventName === 'history' && Array.isArray(payload)) {
                setChatMessages(payload as LiveChatItem[]);
              } else if (eventName === 'chat_item') {
                setChatMessages((prev) =>
                  [...prev, payload as LiveChatItem].slice(-120),
                );
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }
      } catch {
        // aborted or disconnected
      }
    }

    subscribeEvents();
    return () => controller.abort();
  }, [sessionToken]);

  const handleConnect = async (payload: {
    username: string;
    cookieInput: string;
    targetIdc: string;
    roomIdOverride: string;
    demoMode: boolean;
  }) => {
    setConnecting(true);
    setConnectError(null);
    try {
      if (!payload.demoMode) {
        const nextPrefs: SavedLocalPrefs = {
          remember: savedPrefs.remember,
          username: payload.username,
          cookieInput: savedPrefs.remember ? payload.cookieInput : '',
          targetIdc: payload.targetIdc,
          roomIdOverride: payload.roomIdOverride,
        };
        setSavedPrefs(nextPrefs);
        try {
          if (savedPrefs.remember) {
            localStorage.setItem(LOCAL_COOKIE_KEY, JSON.stringify(nextPrefs));
          } else {
            localStorage.removeItem(LOCAL_COOKIE_KEY);
          }
        } catch {
          // ignore
        }
      }

      const res = await fetch('/api/tiktok/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setConnectError(json?.error || 'تعذر الاتصال بالبث.');
        return;
      }

      setSessionToken(json.token);
      setStatus(json.status as SessionStatusResponse);
      setChatMessages(
        Array.isArray(json.chatHistory) ? json.chatHistory : [],
      );
      setLastAttempts([]);
      setLastControlError(null);
      setActiveTab('control');
      showToast(
        true,
        payload.demoMode
          ? 'تم تشغيل وضع المحاكاة لتجربة التحكم والشات.'
          : 'تم ربط الجلسة بالبث بنجاح.',
      );
    } catch {
      setConnectError('حدث خطأ في الاتصال بالخادم.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (sessionToken) {
      await fetch('/api/tiktok/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => {});
    }
    setSessionToken(null);
    setStatus(null);
    setChatMessages([]);
    setLastAttempts([]);
    setLastControlError(null);
    setActiveTab('connect');
  };

  const handleRefreshStatus = async () => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/tiktok/status', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (res.ok) {
        const json = await res.json();
        setStatus(json.status);
        if (Array.isArray(json.chatHistory)) {
          setChatMessages(json.chatHistory);
        }
        showToast(true, 'تمت مزامنة حالة البث.');
      }
    } catch {
      showToast(false, 'تعذرت المزامنة.');
    }
  };

  const handleTriggerControl = async (
    action: ControlActionType,
    value: boolean | number,
    options?: {
      customMapping?: CustomEndpointMapping;
    },
  ) => {
    if (!sessionToken) {
      setActiveTab('connect');
      showToast(false, 'اتصل بالبث أو شغّل المحاكاة أولاً.');
      return;
    }

    setBusyAction(action);
    try {
      const mappingToUse =
        options?.customMapping ||
        ((action === 'fan_club_only' ||
          action === 'sub_only_chat' ||
          action === 'everyone' ||
          action === 'custom_command') &&
        customMapping
          ? customMapping
          : undefined);

      const res = await fetch('/api/tiktok/control', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          action,
          value,
          customMapping: mappingToUse,
        }),
      });
      const data = (await res.json()) as ControlResponse;
      if (Array.isArray(data.attempts)) {
        setLastAttempts(data.attempts);
      }
      if (data.settings || data.roomAuth) {
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                settings: data.settings || prev.settings,
                room: prev.room
                  ? {
                      ...prev.room,
                      roomAuth: data.roomAuth || prev.room.roomAuth,
                    }
                  : prev.room,
              }
            : prev,
        );
      }
      if (data.ok) {
        setLastControlError(null);
      } else {
        setLastControlError(data.message || 'تعذر تنفيذ الأمر على تيك توك.');
      }
      showToast(data.ok, data.message);
    } catch {
      setLastControlError('تعذر إرسال الأمر للخادم.');
      showToast(false, 'تعذر إرسال الأمر للخادم.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshModerationLists = useCallback(async () => {
    if (!sessionToken) return;
    setLoadingLists(true);
    try {
      const res = await fetch('/api/tiktok/moderation-lists', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (res.ok) {
        const json = (await res.json()) as ModerationListsResponse;
        setModerationLists(json);
      }
    } catch {
      // ignore list fetch failure
    } finally {
      setLoadingLists(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (activeTab === 'settings' && sessionToken) {
      handleRefreshModerationLists();
    }
  }, [activeTab, sessionToken, handleRefreshModerationLists]);

  const handleModerate = async (params: {
    action: ModerationActionType;
    userId?: string;
    secUserId?: string;
    uniqueId?: string;
    nickname?: string;
    duration?: MuteDurationSeconds;
    msgId?: string;
    messageText?: string;
  }): Promise<boolean> => {
    if (!sessionToken) {
      showToast(false, 'اتصل بالبث أولاً.');
      return false;
    }
    setBusyModeration(true);
    try {
      const res = await fetch('/api/tiktok/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as ModerationResponse;
      if (data.attempt) {
        setLastAttempts((prev) => [data.attempt!, ...prev].slice(0, 8));
      }
      if ('pinnedMessage' in data) {
        setStatus((prev) =>
          prev ? { ...prev, pinnedMessage: data.pinnedMessage ?? null } : prev,
        );
      }
      showToast(Boolean(res.ok && data.ok), data.message || 'تعذر تنفيذ الإجراء.');
      if (res.ok && data.ok) {
        handleRefreshModerationLists();
        return true;
      }
      return false;
    } catch {
      showToast(false, 'تعذر الاتصال بالخادم.');
      return false;
    } finally {
      setBusyModeration(false);
    }
  };

  const handleSendChat = async (text: string) => {
    if (!sessionToken) return;
    const res = await fetch('/api/tiktok/chat/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ text }),
    });
    const json = await res.json();
    showToast(Boolean(res.ok && json.ok), json.message || 'تم الإرسال');
  };

  const handleInspectCookies = async (
    cookieInput: string,
    targetIdc?: string,
  ): Promise<CookieInspectionReport | null> => {
    const res = await fetch('/api/tiktok/inspect-cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookieInput, targetIdc }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error || 'تعذر فحص الكوكيز.');
    }
    return (json.report as CookieInspectionReport) || null;
  };

  const handleUpdateSmartGuard = async (patch: Partial<SmartGuardConfig>) => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/tiktok/smart-guard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (res.ok && json.smartGuard) {
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                smartGuard: json.smartGuard,
                smartLogs: Array.isArray(json.smartLogs)
                  ? json.smartLogs
                  : prev.smartLogs,
              }
            : prev,
        );
        showToast(true, 'تم تحديث قواعد النظام الذكي.');
      }
    } catch {
      showToast(false, 'تعذر حفظ إعدادات النظام الذكي.');
    }
  };

  const handleKeywordChange = async (
    action: 'add' | 'delete',
    word: string,
  ) => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/tiktok/keywords', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ action, word }),
      });
      const json = await res.json();
      if (res.ok && Array.isArray(json.blockedKeywords)) {
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                smartGuard: {
                  ...prev.smartGuard,
                  blockedKeywords: json.blockedKeywords,
                },
              }
            : prev,
        );
        showToast(true, json.message || 'تم تحديث الكلمات الممنوعة.');
      } else {
        showToast(false, json?.error || 'تعذر تحديث الكلمة.');
      }
    } catch {
      showToast(false, 'تعذر الاتصال بالخادم.');
    }
  };

  const handleUpdateTitle = async (title: string): Promise<boolean> => {
    if (!sessionToken) return false;
    try {
      const res = await fetch('/api/tiktok/stream/title', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ title }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setStatus((prev) =>
          prev && prev.room
            ? { ...prev, room: { ...prev.room, title: json.title || title } }
            : prev,
        );
      }
      showToast(Boolean(res.ok && json.ok), json.message || 'تم التحديث');
      return Boolean(res.ok && json.ok);
    } catch {
      showToast(false, 'تعذر تحديث العنوان.');
      return false;
    }
  };

  const handleManagePoll = async (
    params:
      | { action: 'start'; question: string; options: string[] }
      | { action: 'end' },
  ): Promise<boolean> => {
    if (!sessionToken) return false;
    try {
      const res = await fetch('/api/tiktok/poll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(params),
      });
      const json = await res.json();
      if (res.ok) {
        setStatus((prev) =>
          prev ? { ...prev, activePoll: json.activePoll ?? null } : prev,
        );
      }
      showToast(Boolean(res.ok && json.ok), json.message || 'تم');
      return Boolean(res.ok && json.ok);
    } catch {
      showToast(false, 'تعذر تنفيذ إجراء التصويت.');
      return false;
    }
  };

  const handleEndLive = async () => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/tiktok/end-live', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ confirm: true }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setStatus((prev) =>
          prev && prev.room
            ? { ...prev, room: { ...prev.room, isLive: false } }
            : prev,
        );
      }
      showToast(Boolean(res.ok && json.ok), json.message || 'تم');
    } catch {
      showToast(false, 'تعذر إنهاء البث.');
    }
  };

  const handleParseCurl = async (
    curlText: string,
  ): Promise<CustomEndpointMapping | null> => {
    if (!sessionToken) {
      throw new Error('يجب بدء جلسة اتصال أولاً قبل تحليل الحزمة.');
    }
    const res = await fetch('/api/tiktok/parse-curl', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ curl: curlText }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error || 'تعذر تحليل أمر cURL.');
    }
    return json.mapping as CustomEndpointMapping;
  };

  const handleSaveCustomMapping = (mapping: CustomEndpointMapping | null) => {
    setCustomMapping(mapping);
    try {
      if (mapping) {
        localStorage.setItem(LOCAL_CUSTOM_MAP_KEY, JSON.stringify(mapping));
      } else {
        localStorage.removeItem(LOCAL_CUSTOM_MAP_KEY);
      }
    } catch {
      // ignore
    }
  };

  const handleClearSavedCookies = () => {
    const empty: SavedLocalPrefs = {
      remember: false,
      username: '',
      cookieInput: '',
      targetIdc: '',
      roomIdOverride: '',
    };
    setSavedPrefs(empty);
    try {
      localStorage.removeItem(LOCAL_COOKIE_KEY);
    } catch {
      // ignore
    }
    showToast(true, 'تم مسح الكوكيز المحفوظة من المتصفح.');
  };

  const settings = status?.settings || DEFAULT_SETTINGS;
  const isConnected = Boolean(sessionToken && status);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0D12] text-slate-900 dark:text-slate-100">
      {/* Sticky Top App Bar (52px, strict 3-zone contract) */}
      <header className="sticky top-0 z-30 h-[52px] bg-white/90 dark:bg-[#0B0D12]/90 backdrop-blur-md border-b border-slate-200 dark:border-white/10">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab(isConnected ? 'control' : 'connect')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            تحكم لايف
          </button>

          {/* Zone 2: Clean Desktop Navigation Links (No Pills) */}
          <nav
            aria-label="التنقل الرئيسي"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('control')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'control'
                  ? 'border-rose-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              البث والشات
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('smart')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'smart'
                  ? 'border-rose-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              النظام الذكي
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'border-rose-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              التحكم والإدارة
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('connect')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'connect'
                  ? 'border-rose-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              الربط والكوكيز
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            {isConnected ? (
              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#141821] border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-rose-500 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>قطع الاتصال</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={connecting}
                onClick={() =>
                  handleConnect({
                    username: savedPrefs.username || 'pro_gamer_sa',
                    cookieInput: '',
                    targetIdc: 'useast1a',
                    roomIdOverride: '',
                    demoMode: true,
                  })
                }
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>تشغيل المحاكاة</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-10">
        {/* Action Feedback Toast */}
        {toast && (
          <div
            role="status"
            className={`mb-4 px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-2.5 ${
              toast.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {toast.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="leading-snug">{toast.text}</span>
            </div>
            {!toast.ok && lastAttempts.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="text-xs font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 min-h-[32px] px-1"
              >
                سجل الرد
              </button>
            )}
          </div>
        )}

        {/* Live Telemetry Strip (when connected) */}
        {isConnected && status && activeTab !== 'connect' && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm min-w-0">
              {status.room?.isLive && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-500 whitespace-nowrap shrink-0">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <span>مباشر</span>
                </span>
              )}
              <span
                dir="ltr"
                className="font-semibold text-slate-900 dark:text-white truncate"
              >
                {status.account?.uniqueId
                  ? `@${status.account.uniqueId}`
                  : 'بث نشط'}
              </span>
              {status.isDemo && (
                <span className="text-sky-600 dark:text-sky-400 font-medium whitespace-nowrap">
                  · وضع المحاكاة
                </span>
              )}
              {!status.isDemo && (
                <span
                  className={`font-medium whitespace-nowrap ${
                    status.cookieSummary.liveStudioAuthenticated
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  ·{' '}
                  {status.cookieSummary.liveStudioAuthenticated
                    ? 'LIVE Studio موثق'
                    : 'LIVE Studio غير مسجل'}
                </span>
              )}
              {status.room && (
                <>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-mono-tabular whitespace-nowrap">
                    <Eye className="w-3.5 h-3.5 text-slate-400" />
                    {status.room.viewerCount.toLocaleString('en-US')}
                  </span>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-mono-tabular whitespace-nowrap">
                    <Heart className="w-3.5 h-3.5 text-rose-500" />
                    {status.room.likeCount.toLocaleString('en-US')}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {status.room?.roomId && (
                <span className="hidden sm:inline font-mono-tabular">
                  غرفة {status.room.roomId}
                </span>
              )}
              <button
                type="button"
                onClick={handleRefreshStatus}
                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white min-h-[36px] px-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setActiveTab(activeTab === 'control' ? 'settings' : 'control')
                }
                className="md:hidden inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white min-h-[36px] px-2"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{activeTab === 'control' ? 'الإعدادات' : 'الشات'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Warning banner if stream is offline or cookie verification partial */}
        {isConnected && status?.warning && activeTab !== 'connect' && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
            {status.warning}
          </div>
        )}

        {/* TAB 1: Live Control Room */}
        {activeTab === 'control' && (
          <>
            {!isConnected ? (
              <div className="bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-8 text-center space-y-4">
                <Wifi className="w-10 h-10 text-slate-400 mx-auto" />
                <div className="space-y-1 max-w-md mx-auto">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    غير متصل بأي بث حالياً
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    اربط حسابك عبر الكوكيز لمتابعة الشات والتحكم في تعليقات نادي المعجبين، أو جرّب وضع المحاكاة الآن.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('connect')}
                    className="min-h-[46px] px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold"
                  >
                    إدخال الكوكيز والاتصال
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleConnect({
                        username: 'pro_gamer_sa',
                        cookieInput: '',
                        targetIdc: 'useast1a',
                        roomIdOverride: '',
                        demoMode: true,
                      })
                    }
                    className="min-h-[46px] px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-sm font-semibold"
                  >
                    تجربة المحاكاة
                  </button>
                </div>
              </div>
            ) : (
              /* Mobile: Live Video + Chat + Thumb ControlDeck. Desktop: 7+5 split */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-7 order-1 space-y-4">
                  <LiveStreamPlayer
                    sessionToken={sessionToken}
                    isDemo={Boolean(status?.isDemo)}
                    room={status?.room || null}
                    onRefreshRoom={handleRefreshStatus}
                  />
                  <LiveChatPanel
                    messages={chatMessages}
                    settings={settings}
                    pinnedMessage={status?.pinnedMessage}
                    isLive={Boolean(status?.room?.isLive)}
                    busyModeration={busyModeration}
                    onSendMessage={handleSendChat}
                    onModerate={handleModerate}
                  />
                </div>

                <div className="lg:col-span-5 order-2 space-y-4">
                  <ControlDeck
                    settings={settings}
                    roomAuth={status?.room?.roomAuth}
                    busyAction={busyAction}
                    lastError={lastControlError}
                    onTrigger={handleTriggerControl}
                    onOpenSettings={() => setActiveTab('settings')}
                  />

                  <div className="hidden lg:block bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      حالة الحماية الذكية
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      النظام الذكي {status?.smartGuard?.enabled ? 'يعمل الآن' : 'متوقف'} لمراقبة الإسبام والروابط وحماية مشاهدة البث مجاناً للجميع.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB 2: Smart Guard & Complete Stream Suite */}
        {activeTab === 'smart' && (
          <SmartGuardPanel
            isConnected={isConnected}
            isLive={Boolean(status?.room?.isLive)}
            currentTitle={status?.room?.title || ''}
            smartGuard={status?.smartGuard || DEFAULT_SMART_GUARD}
            smartLogs={status?.smartLogs || []}
            activePoll={status?.activePoll || null}
            analytics={status?.analytics || DEFAULT_ANALYTICS}
            onUpdateSmartGuard={handleUpdateSmartGuard}
            onKeywordChange={handleKeywordChange}
            onUpdateTitle={handleUpdateTitle}
            onManagePoll={handleManagePoll}
            onSendChat={handleSendChat}
            onEndLive={handleEndLive}
          />
        )}

        {/* TAB 3: Room Settings, People Manager & Packet Inspector */}
        {activeTab === 'settings' && (
          <SettingsAndInspector
            status={
              status || {
                connected: false,
                isDemo: false,
                account: null,
                room: null,
                settings: DEFAULT_SETTINGS,
                smartGuard: DEFAULT_SMART_GUARD,
                smartLogs: [],
                activePoll: null,
                analytics: DEFAULT_ANALYTICS,
                cookieSummary: {
                  hasSessionId: false,
                  hasTargetIdc: false,
                  targetIdc: 'غير محدد',
                  hasTtwid: false,
                  cookieCount: 0,
                  liveStudioAuthenticated: false,
                  authStatusMessage: 'غير متصل',
                },
                liveConnectorActive: false,
              }
            }
            settings={settings}
            busyAction={busyAction}
            busyModeration={busyModeration}
            lastAttempts={lastAttempts}
            customMapping={customMapping}
            moderationLists={moderationLists}
            loadingLists={loadingLists}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onTrigger={handleTriggerControl}
            onModerate={handleModerate}
            onRefreshModerationLists={handleRefreshModerationLists}
            onSaveCustomMapping={handleSaveCustomMapping}
            onParseCurl={handleParseCurl}
            onRefreshRoom={handleRefreshStatus}
          />
        )}

        {/* TAB 4: Cookie Connect & Smart Inspector */}
        {activeTab === 'connect' && (
          <CookieConnectView
            initialUsername={savedPrefs.username}
            initialCookie={savedPrefs.cookieInput}
            initialIdc={savedPrefs.targetIdc}
            initialRoomId={savedPrefs.roomIdOverride}
            rememberLocal={savedPrefs.remember}
            onChangeRememberLocal={(val) => {
              const updated = { ...savedPrefs, remember: val };
              setSavedPrefs(updated);
              if (!val) {
                try {
                  localStorage.removeItem(LOCAL_COOKIE_KEY);
                } catch {
                  // ignore
                }
              }
            }}
            onConnect={handleConnect}
            onInspectCookies={handleInspectCookies}
            onClearSavedCookies={handleClearSavedCookies}
            connecting={connecting}
            errorMsg={connectError}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (60px, total sticky height = 112px <= 15%) */}
      <nav
        aria-label="شريط التنقل السفلي"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] bg-white/95 dark:bg-[#0B0D12]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 grid grid-cols-4 items-center"
      >
        <button
          type="button"
          onClick={() => setActiveTab('control')}
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'control'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Radio className="w-5 h-5" />
          <span className="text-[11px] font-medium whitespace-nowrap">
            البث والشات
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('smart')}
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'smart'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Bot className="w-5 h-5" />
          <span className="text-[11px] font-medium whitespace-nowrap">
            النظام الذكي
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'settings'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span className="text-[11px] font-medium whitespace-nowrap">
            التحكم
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('connect')}
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
            activeTab === 'connect'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <KeyRound className="w-5 h-5" />
          <span className="text-[11px] font-medium whitespace-nowrap">
            الكوكيز
          </span>
        </button>
      </nav>
    </div>
  );
}
