import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  ControlEvent,
  TikTokLiveConnection,
  WebcastEvent,
} from 'tiktok-live-connector';
import type {
  AccountProfile,
  ControlActionType,
  ControlResponse,
  CookieInspectionReport,
  CustomEndpointMapping,
  DispatchAttemptTrace,
  LiveChatItem,
  LivePollState,
  LiveRoomSummary,
  ModeratedUserEntry,
  ModerationActionType,
  ModerationListsResponse,
  ModerationResponse,
  MuteDurationSeconds,
  PinnedCommentInfo,
  RoomAuthSnapshot,
  RoomSettingsState,
  SessionAnalytics,
  SessionStatusResponse,
  SmartGuardConfig,
  SmartGuardEventLog,
  StreamMediaUrls,
} from '../src/types/live.ts';

export interface ParsedCookies {
  rawHeader: string;
  map: Record<string, string>;
  sessionId: string;
  ttTargetIdc: string;
  ttwid: string;
  msToken: string;
  detectedFormat: CookieInspectionReport['detectedFormat'];
  detectedFormatLabel: string;
  earliestExpiry: string | null;
  isExpiredByTimestamp: boolean;
}

interface BridgeSession {
  token: string;
  createdAt: number;
  lastActiveAt: number;
  isDemo: boolean;
  cookies: ParsedCookies;
  liveStudioAuthenticated: boolean;
  authStatusMessage: string;
  account: AccountProfile | null;
  room: LiveRoomSummary | null;
  settings: RoomSettingsState;
  pinnedMessage: PinnedCommentInfo | null;
  smartGuard: SmartGuardConfig;
  smartLogs: SmartGuardEventLog[];
  activePoll: LivePollState | null;
  analytics: SessionAnalytics;
  uniqueChatterIds: Set<string>;
  supporterDiamonds: Map<string, { nickname: string; uniqueId: string; diamonds: number }>;
  recentMessageTimestamps: number[];
  userMessageHistory: Map<string, Array<{ ts: number; text: string }>>;
  lastAutoSlowTriggerAt: number;
  lastAutoModTriggerByUser: Map<string, number>;
  demoMutedUsers: Map<string, ModeratedUserEntry>;
  demoKickedUsers: Map<string, ModeratedUserEntry>;
  demoModerators: Map<string, ModeratedUserEntry>;
  demoAudience: ModeratedUserEntry[];
  connection: TikTokLiveConnection | null;
  liveConnectorActive: boolean;
  warning?: string;
  chatHistory: LiveChatItem[];
  emitter: EventEmitter;
  demoInterval: NodeJS.Timeout | null;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CHAT_HISTORY = 140;

const LIVE_STUDIO_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) TikTokLIVEStudio/0.72.0 Chrome/120.0.0.0 Electron/28.2.0 Safari/537.36';

const CHROME_WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_TIKTOK_HOST_SUFFIXES = [
  '.tiktok.com',
  '.tiktokv.com',
  '.byteoversea.com',
];

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  '.tiktokcdn.com',
  '.tiktokcdn-eu.com',
  '.tiktokcdn-us.com',
  '.tiktokcdn-in.com',
  '.byteoversea.com',
  '.ibytedtos.com',
  '.ibyteimg.com',
  '.tiktokv.com',
  '.tiktok.com',
  '.akamaized.net',
];

const NON_COOKIE_HEADER_NAMES = new Set([
  'host',
  'user-agent',
  'accept',
  'accept-language',
  'accept-encoding',
  'referer',
  'origin',
  'content-type',
  'content-length',
  'connection',
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform',
  'sec-fetch-dest',
  'sec-fetch-mode',
  'sec-fetch-site',
  'authorization',
  'x-secsdk-csrf-token',
  'x-tt-params',
  'pragma',
  'cache-control',
]);

const sessions = new Map<string, BridgeSession>();

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (now - session.lastActiveAt > SESSION_TTL_MS) {
      cleanupSession(session);
      sessions.delete(token);
    }
  }
}, 15 * 60 * 1000).unref();

function cleanupSession(session: BridgeSession) {
  if (session.demoInterval) {
    clearInterval(session.demoInterval);
    session.demoInterval = null;
  }
  if (session.connection) {
    try {
      session.connection.disconnect().catch(() => {});
    } catch {
      // ignore
    }
    session.connection = null;
  }
  session.emitter.removeAllListeners();
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]/g, '').trim();
}

export function isAllowedTikTokUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_TIKTOK_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
  } catch {
    return false;
  }
}

export function isAllowedTikTokMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_MEDIA_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
  } catch {
    return false;
  }
}

function stripWrappingQuotes(s: string): string {
  const t = s.trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function addCookiePair(
  map: Record<string, string>,
  rawKey: string,
  rawVal: string,
) {
  const key = sanitizeHeaderValue(stripWrappingQuotes(rawKey));
  const val = sanitizeHeaderValue(stripWrappingQuotes(rawVal));
  if (
    !key ||
    !val ||
    key.includes(';') ||
    key.includes(' ') ||
    NON_COOKIE_HEADER_NAMES.has(key.toLowerCase())
  ) {
    return;
  }
  map[key] = val;
}

export function parseCookieInput(
  cookieInput: string,
  explicitIdc?: string,
): ParsedCookies {
  const cleaned = cookieInput.trim();
  const map: Record<string, string> = {};
  let detectedFormat: CookieInspectionReport['detectedFormat'] = 'empty';
  let detectedFormatLabel = 'فارغ';
  let minExpiryEpochSec: number | null = null;

  const trackExpiry = (expVal: unknown) => {
    const num = Number(expVal);
    if (!Number.isFinite(num) || num <= 1_000_000_000) return;
    const sec = num > 10_000_000_000 ? Math.floor(num / 1000) : Math.floor(num);
    if (minExpiryEpochSec === null || sec < minExpiryEpochSec) {
      minExpiryEpochSec = sec;
    }
  };

  if (!cleaned) {
    return {
      rawHeader: '',
      map,
      sessionId: '',
      ttTargetIdc: sanitizeHeaderValue(explicitIdc || ''),
      ttwid: '',
      msToken: '',
      detectedFormat,
      detectedFormatLabel,
      earliestExpiry: null,
      isExpiredByTimestamp: false,
    };
  }

  // 1. JSON Array or JSON Object (Cookie-Editor, EditThisCookie, HAR, Key-Value JSON, Wrapped {cookies:[]})
  if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned);
      const collectFromArray = (arr: any[]) => {
        for (const item of arr) {
          if (
            item &&
            typeof item.name === 'string' &&
            typeof item.value === 'string'
          ) {
            const domain = String(item.domain || '').toLowerCase();
            if (!domain || domain.includes('tiktok') || domain.includes('byte')) {
              addCookiePair(map, item.name, item.value);
              if (/sessionid|sid_tt|ttwid/i.test(item.name)) {
                trackExpiry(item.expirationDate ?? item.expires ?? item.expiry);
              }
            }
          }
        }
      };

      if (Array.isArray(parsed)) {
        collectFromArray(parsed);
        if (Object.keys(map).length > 0) {
          detectedFormat = 'json_array';
          detectedFormatLabel = 'JSON Array (Cookie-Editor)';
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, any>;
        if (Array.isArray(obj.cookies)) {
          collectFromArray(obj.cookies);
        } else if (Array.isArray(obj.data?.cookies)) {
          collectFromArray(obj.data.cookies);
        } else if (Array.isArray(obj.log?.entries)) {
          for (const entry of obj.log.entries) {
            if (Array.isArray(entry?.request?.cookies)) {
              collectFromArray(entry.request.cookies);
            }
          }
        }
        // Flat key-value JSON object or Request Cookies map
        if (Object.keys(map).length === 0) {
          const flatSource =
            obj['Request Cookies'] && typeof obj['Request Cookies'] === 'object'
              ? obj['Request Cookies']
              : obj.cookies && typeof obj.cookies === 'object' && !Array.isArray(obj.cookies)
                ? obj.cookies
                : obj;
          for (const [k, v] of Object.entries(flatSource)) {
            if (typeof v === 'string' || typeof v === 'number') {
              addCookiePair(map, k, String(v));
            }
          }
        }
        if (Object.keys(map).length > 0) {
          detectedFormat = 'json_object';
          detectedFormatLabel = 'JSON Object (كائن كوكيز)';
        }
      }
    } catch {
      // fall through to other detectors
    }
  }

  // 2. cURL / Full HTTP Request Dump (-b, -H 'cookie: ...', or multiline headers)
  if (
    Object.keys(map).length === 0 &&
    (/(?:^|\n)\s*cookie\s*:/im.test(cleaned) ||
      /\bcurl\b/i.test(cleaned) ||
      /-H\s+['"]cookie:/i.test(cleaned) ||
      /-b\s+['"]/i.test(cleaned))
  ) {
    const cookieFragments: string[] = [];
    for (const m of cleaned.matchAll(
      /(?:^|\n|\s)(?:-H\s+['"]?cookie\s*:|cookie\s*:|-b\s+)['"]?([^\r\n'"]+)/gim,
    )) {
      if (m[1]) cookieFragments.push(m[1]);
    }
    if (cookieFragments.length > 0) {
      for (const frag of cookieFragments) {
        for (const seg of frag.split(';')) {
          const idx = seg.indexOf('=');
          if (idx > 0) addCookiePair(map, seg.slice(0, idx), seg.slice(idx + 1));
        }
      }
      if (Object.keys(map).length > 0) {
        detectedFormat = 'curl_or_http';
        detectedFormatLabel = 'طلب HTTP / cURL';
      }
    }
  }

  // 3. Netscape cookies.txt OR DevTools Tab-Separated Table
  if (Object.keys(map).length === 0 && cleaned.includes('\t')) {
    const lines = cleaned.split(/\r?\n/);
    let netscapeHits = 0;
    let devtoolsHits = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const cols = rawLine.split('\t');
      if (cols.length >= 7 && /^(TRUE|FALSE)$/i.test(cols[1].trim())) {
        const domain = cols[0].toLowerCase();
        if (!domain || domain.includes('tiktok') || domain.includes('byte')) {
          addCookiePair(map, cols[5], cols[6]);
          if (/sessionid|sid_tt|ttwid/i.test(cols[5])) {
            trackExpiry(cols[4]);
          }
          netscapeHits++;
        }
      } else if (cols.length >= 2) {
        const key = cols[0].trim();
        const val = cols[1].trim();
        const domainHint = cols.slice(2).join(' ').toLowerCase();
        if (
          key &&
          val &&
          (!domainHint || domainHint.includes('tiktok') || !domainHint.includes('.'))
        ) {
          addCookiePair(map, key, val);
          devtoolsHits++;
        }
      }
    }
    if (Object.keys(map).length > 0) {
      detectedFormat = netscapeHits > 0 ? 'netscape_txt' : 'devtools_table';
      detectedFormatLabel =
        netscapeHits > 0
          ? 'ملف Netscape (cookies.txt)'
          : 'جدول DevTools المنسوخ';
    }
  }

  // 4. Raw cookie header (key=val; key2=val2) or newline key=val pairs
  if (Object.keys(map).length === 0) {
    const normalized = cleaned
      .replace(/^cookie:\s*/i, '')
      .replace(/\r?\n/g, '; ');
    for (const segment of normalized.split(';')) {
      const idx = segment.indexOf('=');
      if (idx <= 0) continue;
      const k = segment.slice(0, idx).trim();
      const v = segment.slice(idx + 1).trim();
      // Skip "key: value" lines accidentally pasted from headers
      if (k.includes(':')) continue;
      addCookiePair(map, k, v);
    }
    if (Object.keys(map).length > 0) {
      detectedFormat = 'raw_header';
      detectedFormatLabel = 'نص Cookie Header مباشر';
    }
  }

  // 5. Bare sessionid string
  if (
    Object.keys(map).length === 0 &&
    !cleaned.includes('=') &&
    !cleaned.includes(' ') &&
    cleaned.length >= 16
  ) {
    addCookiePair(map, 'sessionid', cleaned);
    detectedFormat = 'bare_sessionid';
    detectedFormatLabel = 'رمز sessionid مباشر';
  }

  const sessionId =
    map['sessionid'] || map['sessionid_ss'] || map['sid_tt'] || '';
  const ttTargetIdc =
    sanitizeHeaderValue(explicitIdc || '') ||
    map['tt-target-idc'] ||
    map['tt_target_idc'] ||
    '';
  const ttwid = map['ttwid'] || '';
  const msToken = map['msToken'] || map['ms_token'] || '';

  if (sessionId) {
    if (!map['sessionid']) map['sessionid'] = sessionId;
    if (!map['sessionid_ss']) map['sessionid_ss'] = sessionId;
    if (!map['sid_tt']) map['sid_tt'] = sessionId;
  }
  if (ttTargetIdc && !map['tt-target-idc']) {
    map['tt-target-idc'] = ttTargetIdc;
  }

  const rawHeader = Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

  const earliestExpiry =
    minExpiryEpochSec !== null
      ? new Date(minExpiryEpochSec * 1000).toISOString()
      : null;
  const isExpiredByTimestamp =
    minExpiryEpochSec !== null && minExpiryEpochSec * 1000 < Date.now();

  return {
    rawHeader,
    map,
    sessionId,
    ttTargetIdc: ttTargetIdc || 'alisg',
    ttwid,
    msToken,
    detectedFormat,
    detectedFormatLabel,
    earliestExpiry,
    isExpiredByTimestamp,
  };
}

const KNOWN_IDC_REGIONS = ['alisg', 'useast1a', 'useast2a', 'eu-ttp2', 'ttp'] as const;

function getWebcastBaseHosts(ttTargetIdc: string): string[] {
  const idc = ttTargetIdc.toLowerCase();
  const hosts = ['https://webcast.tiktok.com'];
  if (idc === 'ttp' || idc.includes('us-ttp')) {
    hosts.push('https://webcast.us.tiktok.com');
  }
  if (idc.includes('alisg') || idc.includes('my') || idc.includes('sg')) {
    hosts.push('https://webcast16-normal-c-alisg.tiktokv.com');
  } else if (idc.includes('useast2a')) {
    hosts.push('https://webcast16-normal-c-useast2a.tiktokv.com');
  } else if (idc.includes('eu') || idc.includes('ttp2')) {
    hosts.push('https://webcast16-normal-c-useast1a.tiktokv.com');
  } else if (idc.includes('useast1a')) {
    hosts.push('https://webcast16-normal-c-useast1a.tiktokv.com');
  }
  for (const h of [
    'https://webcast16-normal-c-alisg.tiktokv.com',
    'https://webcast16-normal-c-useast1a.tiktokv.com',
    'https://webcast16-normal-c-useast2a.tiktokv.com',
    'https://webcast.us.tiktok.com',
  ]) {
    if (!hosts.includes(h)) hosts.push(h);
  }
  return Array.from(new Set(hosts));
}

function defaultSettings(): RoomSettingsState {
  return {
    commentMode: 'everyone',
    fanClubOnly: false,
    subOnlyChat: false,
    liveSubOnlyLocked: false,
    chatPaused: false,
    slowModeSeconds: 0,
    giftsEnabled: true,
    lastUpdatedAt: null,
  };
}

function defaultSmartGuard(): SmartGuardConfig {
  return {
    enabled: true,
    autoPaywallUnlock: true,
    antiSpamEnabled: true,
    spamMaxMessages: 4,
    spamWindowSeconds: 8,
    antiLinkEnabled: true,
    keywordFilterEnabled: true,
    blockedKeywords: ['سكام', 'نصاب', 'تهكير', 'شحن مجاني'],
    autoAction: 'mute_60',
    exemptSupporters: true,
    autoSlowModeOnSurge: false,
    surgeThresholdPer10s: 20,
  };
}

function defaultAnalytics(): SessionAnalytics {
  return {
    totalMessages: 0,
    totalGifts: 0,
    totalDiamonds: 0,
    uniqueChatters: 0,
    peakViewers: 0,
    messagesPerMinute: 0,
    topSupporter: null,
  };
}

function computeCommentMode(settings: RoomSettingsState): RoomSettingsState['commentMode'] {
  if (settings.chatPaused) return 'paused';
  if (settings.subOnlyChat) return 'sub_only_chat';
  if (settings.fanClubOnly) return 'fan_club_only';
  return 'everyone';
}

function extractRoomAuthSnapshot(info: Record<string, any> | null | undefined): RoomAuthSnapshot | undefined {
  const auth = info?.room_auth;
  if (!auth || typeof auth !== 'object') return undefined;
  return {
    chat: auth.Chat !== false,
    chatL2: Boolean(auth.ChatL2),
    chatSubOnly: Boolean(auth.ChatSubOnly),
    gift: auth.Gift !== false,
    liveSubOnly: typeof info?.live_sub_only === 'number' ? info.live_sub_only : undefined,
    fansClubMsgStyle:
      typeof info?.fansclub_msg_style === 'number' ? info.fansclub_msg_style : undefined,
    syncedAt: new Date().toISOString(),
  };
}

function extractStreamMediaUrls(info: Record<string, any> | null | undefined): StreamMediaUrls | undefined {
  if (!info || typeof info !== 'object') return undefined;
  const su = info.stream_url || info.streamUrl;
  const qualities: Record<string, string> = {};

  if (su && typeof su === 'object') {
    const hlsMap = su.hls_pull_url_map || su.hlsPullUrlMap;
    if (hlsMap && typeof hlsMap === 'object') {
      for (const [k, v] of Object.entries(hlsMap)) {
        if (typeof v === 'string' && v.startsWith('http')) {
          qualities[k] = v;
        }
      }
    }
    const sdkRaw = su.live_core_sdk_data?.pull_data?.stream_data || su.liveCoreSdkData?.pullData?.streamData;
    if (typeof sdkRaw === 'string' && sdkRaw.startsWith('{')) {
      try {
        const sdk = JSON.parse(sdkRaw);
        const d = sdk?.data || {};
        for (const level of ['origin', 'uhd', 'hd', 'sd', 'ld']) {
          const hls = d?.[level]?.main?.hls;
          if (typeof hls === 'string' && hls.startsWith('http') && !qualities[level.toUpperCase()]) {
            qualities[level.toUpperCase()] = hls;
          }
        }
      } catch {
        // ignore malformed stream_data
      }
    }
  }

  const hlsUrl =
    (typeof su?.hls_pull_url === 'string' && su.hls_pull_url) ||
    (typeof su?.hlsPullUrl === 'string' && su.hlsPullUrl) ||
    qualities.ORIGIN ||
    qualities.HD1 ||
    qualities.HD ||
    qualities.SD1 ||
    Object.values(qualities)[0];

  const flvUrl =
    (typeof su?.flv_pull_url?.FULL_HD1 === 'string' && su.flv_pull_url.FULL_HD1) ||
    (typeof su?.flv_pull_url?.HD1 === 'string' && su.flv_pull_url.HD1) ||
    (typeof su?.flv_pull_url?.SD1 === 'string' && su.flv_pull_url.SD1) ||
    (typeof su?.rtmp_pull_url === 'string' && su.rtmp_pull_url) ||
    undefined;

  const coverUrl =
    info?.cover?.url_list?.[0] ||
    info?.cover?.urlList?.[0] ||
    info?.owner?.avatar_large?.url_list?.[0] ||
    info?.owner?.avatarThumb?.urlList?.[0] ||
    undefined;

  if (!hlsUrl && !flvUrl && !coverUrl) return undefined;
  return {
    hlsUrl,
    flvUrl,
    coverUrl,
    qualities: Object.keys(qualities).length > 0 ? qualities : undefined,
  };
}

function applyRoomAuthToSettings(session: BridgeSession, snapshot: RoomAuthSnapshot) {
  session.settings.liveSubOnlyLocked = snapshot.liveSubOnly === 1;
  session.settings.chatPaused = !snapshot.chat;
  session.settings.giftsEnabled = snapshot.gift;
  session.settings.fanClubOnly = Boolean(snapshot.chatL2);
  session.settings.subOnlyChat = Boolean(snapshot.chatSubOnly);
  session.settings.commentMode = computeCommentMode(session.settings);
}

export async function syncRoomAuthSnapshot(
  session: BridgeSession,
): Promise<RoomAuthSnapshot | undefined> {
  if (session.isDemo || !session.room?.roomId) {
    return session.room?.roomAuth;
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  for (const baseHost of hosts.slice(0, 2)) {
    try {
      const headers: Record<string, string> = {
        'User-Agent': LIVE_STUDIO_UA,
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://www.tiktok.com/',
      };
      if (session.cookies.rawHeader) {
        headers.Cookie = session.cookies.rawHeader;
      }
      const res = await fetch(
        `${baseHost}/webcast/room/info/?aid=8311&app_name=tiktok_live_studio&device_platform=win&channel=studio&room_id=${encodeURIComponent(session.room.roomId)}`,
        {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      const data = json?.data;
      if (json?.status_code === 0 && data && typeof data === 'object') {
        const snapshot = extractRoomAuthSnapshot(data);
        const media = extractStreamMediaUrls(data);
        if (session.room) {
          if (snapshot) {
            session.room.roomAuth = snapshot;
            applyRoomAuthToSettings(session, snapshot);
          }
          if (media) {
            session.room.streamUrls = {
              ...session.room.streamUrls,
              ...media,
            };
          }
          if (typeof data.title === 'string' && data.title) {
            session.room.title = data.title;
          }
          if (typeof data.user_count === 'number') {
            session.room.viewerCount = data.user_count;
            if (data.user_count > session.analytics.peakViewers) {
              session.analytics.peakViewers = data.user_count;
            }
          }
          if (typeof data.like_count === 'number') {
            session.room.likeCount = data.like_count;
          }
          if (typeof data.status === 'number') {
            session.room.isLive = data.status === 2;
          }
          session.emitter.emit('status', getSessionStatus(session));
          return snapshot;
        }
      }
    } catch {
      // try next host
    }
  }

  return session.room?.roomAuth;
}

function recordSmartLog(
  session: BridgeSession,
  entry: Omit<SmartGuardEventLog, 'id' | 'timestamp'>,
) {
  session.smartLogs.unshift({
    ...entry,
    id: `sg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  });
  if (session.smartLogs.length > 40) {
    session.smartLogs.length = 40;
  }
}

function evaluateSmartGuardOnMessage(session: BridgeSession, item: LiveChatItem) {
  const now = Date.now();
  if (item.type === 'chat') {
    session.analytics.totalMessages++;
    if (item.userId) {
      session.uniqueChatterIds.add(item.userId);
      session.analytics.uniqueChatters = session.uniqueChatterIds.size;
    }
    session.recentMessageTimestamps.push(now);
    const cutoff60 = now - 60_000;
    while (
      session.recentMessageTimestamps.length > 0 &&
      session.recentMessageTimestamps[0] < cutoff60
    ) {
      session.recentMessageTimestamps.shift();
    }
    session.analytics.messagesPerMinute = session.recentMessageTimestamps.length;
  } else if (item.type === 'gift') {
    session.analytics.totalGifts += item.giftCount || 1;
    const diamonds = item.diamondCount || 0;
    session.analytics.totalDiamonds += diamonds;
    if (diamonds > 0 && item.userId) {
      const prev = session.supporterDiamonds.get(item.userId) || {
        nickname: item.nickname,
        uniqueId: item.uniqueId,
        diamonds: 0,
      };
      prev.diamonds += diamonds;
      session.supporterDiamonds.set(item.userId, prev);
      let top = session.analytics.topSupporter;
      for (const sup of session.supporterDiamonds.values()) {
        if (!top || sup.diamonds > top.diamonds) {
          top = sup;
        }
      }
      session.analytics.topSupporter = top;
    }
  }

  if (item.type !== 'chat') return;

  const cfg = session.smartGuard;
  if (!cfg.enabled) return;

  // Auto slow mode on chat surge (10s window)
  if (cfg.autoSlowModeOnSurge && session.settings.slowModeSeconds === 0) {
    const recent10s = session.recentMessageTimestamps.filter((t) => now - t <= 10_000).length;
    if (
      recent10s >= cfg.surgeThresholdPer10s &&
      now - session.lastAutoSlowTriggerAt > 60_000
    ) {
      session.lastAutoSlowTriggerAt = now;
      recordSmartLog(session, {
        rule: 'auto_slow',
        nickname: 'النظام الذكي',
        uniqueId: 'auto_guard',
        reason: `ازدحام سريع في الشات (${recent10s} رسالة/10ث)`,
        actionTaken: 'تفعيل الوضع البطيء 5ث تلقائياً',
      });
      void dispatchRoomControl(session, { action: 'slow_mode', value: 5 }).catch(() => {});
    }
  }

  // Exempt host, moderators, and optionally fan club / subscribers
  if (item.isModerator) return;
  if (session.account?.uniqueId && item.uniqueId === session.account.uniqueId) return;
  if (cfg.exemptSupporters && (item.isFanClub || item.isSubscriber)) return;

  // Prevent re-triggering on same user within 15 seconds
  const lastHit = session.lastAutoModTriggerByUser.get(item.userId) || 0;
  if (now - lastHit < 15_000) return;

  const lower = item.message.toLowerCase();
  let matchedRule: SmartGuardEventLog['rule'] | null = null;
  let matchedReason = '';

  // 1. Blocked Keywords check
  if (cfg.keywordFilterEnabled && cfg.blockedKeywords.length > 0) {
    const kw = cfg.blockedKeywords.find(
      (k) => k.trim().length > 0 && lower.includes(k.trim().toLowerCase()),
    );
    if (kw) {
      matchedRule = 'keyword';
      matchedReason = `كلمة محظورة: "${kw}"`;
    }
  }

  // 2. Anti-Link check
  if (
    !matchedRule &&
    cfg.antiLinkEnabled &&
    /(https?:\/\/|www\.|t\.me\/|discord\.gg\/|\b[a-z0-9-]+\.(com|net|org|xyz|io|gg)\b)/i.test(
      item.message,
    )
  ) {
    matchedRule = 'anti_link';
    matchedReason = 'إرسال رابط أو إعلان في الشات';
  }

  // 3. Anti-Spam / Flood check
  if (!matchedRule && cfg.antiSpamEnabled && item.userId) {
    const history = session.userMessageHistory.get(item.userId) || [];
    const windowMs = Math.max(3, cfg.spamWindowSeconds) * 1000;
    const filtered = history.filter((h) => now - h.ts <= windowMs);
    filtered.push({ ts: now, text: lower.trim() });
    session.userMessageHistory.set(item.userId, filtered);

    const identicalCount = filtered.filter((h) => h.text === lower.trim()).length;
    if (filtered.length >= cfg.spamMaxMessages || identicalCount >= 3) {
      matchedRule = 'anti_spam';
      matchedReason =
        identicalCount >= 3
          ? 'تكرار نفس الرسالة 3 مرات'
          : `إرسال ${filtered.length} رسائل متتالية بسرعة`;
    }
  }

  if (!matchedRule) return;

  session.lastAutoModTriggerByUser.set(item.userId, now);
  const actionMap: Record<
    SmartGuardConfig['autoAction'],
    { action: ModerationActionType; duration?: MuteDurationSeconds; label: string }
  > = {
    mute_60: { action: 'mute', duration: 60, label: 'كتم تلقائي 60ث' },
    mute_300: { action: 'mute', duration: 300, label: 'كتم تلقائي 5د' },
    mute_live: { action: 'mute', duration: 0, label: 'كتم تلقائي طوال البث' },
    kick: { action: 'kick', label: 'طرد وحظر تلقائي' },
  };
  const chosen = actionMap[cfg.autoAction];

  recordSmartLog(session, {
    rule: matchedRule,
    nickname: item.nickname,
    uniqueId: item.uniqueId,
    reason: matchedReason,
    actionTaken: chosen.label,
  });

  void moderateUser(session, {
    action: chosen.action,
    userId: item.userId,
    secUserId: item.secUserId,
    uniqueId: item.uniqueId,
    nickname: item.nickname,
    duration: chosen.duration,
  }).catch(() => {});
}

function pushChatItem(session: BridgeSession, item: LiveChatItem) {
  evaluateSmartGuardOnMessage(session, item);
  session.chatHistory.push(item);
  if (session.chatHistory.length > MAX_CHAT_HISTORY) {
    session.chatHistory.splice(0, session.chatHistory.length - MAX_CHAT_HISTORY);
  }
  session.emitter.emit('chat_item', item);
}

export async function inspectCookiesDeep(
  cookieInput: string,
  explicitIdc?: string,
): Promise<CookieInspectionReport> {
  const parsed = parseCookieInput(cookieInput, explicitIdc);
  const keys = Object.keys(parsed.map);
  const recommendations: string[] = [];

  const criticalKeys = {
    sessionid: Boolean(parsed.map['sessionid']),
    sessionid_ss: Boolean(parsed.map['sessionid_ss']),
    sid_tt: Boolean(parsed.map['sid_tt']),
    uid_tt: Boolean(parsed.map['uid_tt']),
    ttTargetIdc: Boolean(parsed.map['tt-target-idc'] || parsed.map['tt_target_idc']),
    ttwid: Boolean(parsed.map['ttwid']),
    msToken: Boolean(parsed.msToken),
    passportCsrf: Boolean(parsed.map['passport_csrf_token']),
    odinTt: Boolean(parsed.map['odin_tt']),
  };

  if (!parsed.sessionId) {
    recommendations.push(
      'لم يتم العثور على مفتاح sessionid أو sessionid_ss أو sid_tt. تأكد من تسجيل الدخول في tiktok.com ثم تصدير كامل الكوكيز بصيغة JSON.',
    );
  }
  if (parsed.isExpiredByTimestamp && parsed.earliestExpiry) {
    recommendations.push(
      'تاريخ صلاحية الكوكيز المرفقة منتهي — قم بتحديث صفحة تيك توك وتصدير كوكيز جديدة.',
    );
  }
  if (!criticalKeys.ttwid) {
    recommendations.push('يفضل وجود ttwid ضمن الكوكيز لرفع استقرار أوامر تيك توك.');
  }

  let liveCheck: CookieInspectionReport['liveCheck'] = undefined;
  if (parsed.rawHeader && parsed.sessionId) {
    const diagnostics: string[] = [];
    const headers: Record<string, string> = {
      'User-Agent': LIVE_STUDIO_UA,
      Cookie: parsed.rawHeader,
      Referer: 'https://www.tiktok.com/',
      Origin: 'https://www.tiktok.com',
      Accept: 'application/json, text/plain, */*',
    };

    let account: AccountProfile | null = null;
    let passportAuthenticated = false;
    try {
      const pRes = await fetch(
        'https://www.tiktok.com/passport/web/account/info/?aid=1988&app_language=ar',
        { method: 'GET', headers, signal: AbortSignal.timeout(6000) },
      );
      if (pRes.ok) {
        const pJson = (await pRes.json().catch(() => null)) as Record<string, any> | null;
        const d = pJson?.data;
        if (d && (d.username || d.user_id_str || d.sec_user_id)) {
          passportAuthenticated = true;
          account = {
            userId: String(d.user_id_str || d.user_id || ''),
            uniqueId: String(d.username || ''),
            nickname: String(d.screen_name || d.username || 'Streamer'),
            avatarUrl: typeof d.avatar_url === 'string' ? d.avatar_url : undefined,
          };
          diagnostics.push(`حساب تيك توك موثق: @${account.uniqueId || account.userId}`);
        } else {
          diagnostics.push(
            `Passport رد برفض (${d?.name || d?.error_code || 'غير مسجل الدخول'})`,
          );
        }
      }
    } catch {
      diagnostics.push('تعذر الوصول إلى خادم Passport');
    }

    // Probe Webcast clusters in parallel to discover the exact working region & LIVE status
    const regionCandidates = Array.from(
      new Set([
        ...(explicitIdc ? [explicitIdc] : []),
        ...(parsed.map['tt-target-idc'] ? [parsed.map['tt-target-idc']] : []),
        ...KNOWN_IDC_REGIONS,
      ]),
    );

    const probeHosts = [
      { idc: parsed.ttTargetIdc || 'alisg', host: 'https://webcast.tiktok.com' },
      { idc: 'alisg', host: 'https://webcast16-normal-c-alisg.tiktokv.com' },
      { idc: 'useast1a', host: 'https://webcast16-normal-c-useast1a.tiktokv.com' },
      { idc: 'useast2a', host: 'https://webcast16-normal-c-useast2a.tiktokv.com' },
    ];

    let webcastAuthenticated = false;
    let bestIdc = parsed.ttTargetIdc || regionCandidates[0] || 'alisg';

    const probeResults = await Promise.all(
      probeHosts.map(async (item) => {
        try {
          const res = await fetch(
            `${item.host}/webcast/sub/privilege/get_sub_privilege_detail/?aid=8311&app_name=tiktok_live_studio&device_platform=win&channel=studio`,
            { method: 'GET', headers, signal: AbortSignal.timeout(4500) },
          );
          const j = (await res.json().catch(() => null)) as Record<string, any> | null;
          return { ...item, ok: res.ok, statusCode: j?.status_code ?? null };
        } catch {
          return { ...item, ok: false, statusCode: null };
        }
      }),
    );

    for (const pr of probeResults) {
      if (pr.ok && typeof pr.statusCode === 'number' && pr.statusCode !== 20003) {
        webcastAuthenticated = true;
        bestIdc = pr.idc;
        diagnostics.push(`خادم البث (${pr.idc}) قبل الكوكيز بنجاح (code: ${pr.statusCode})`);
        break;
      }
    }

    if (!webcastAuthenticated) {
      diagnostics.push(
        'خادم Webcast لم يقبل الجلسة بعد (20003) — غالباً الكوكيز منتهية أو ناقصة sessionid_ss / sid_tt.',
      );
      if (passportAuthenticated) {
        recommendations.push(
          'حساب الويب مسجل، لكن خادم البث المباشر يطلب تصدير جميع الكوكيز من livecenter.tiktok.com أو tiktok.com.',
        );
      }
    }

    let isLive = false;
    let detectedRoomId: string | undefined;
    let detectedTitle: string | undefined;
    if (account?.userId) {
      const alive = await fetchActiveAnchorRoomByCookies(
        { ...parsed, ttTargetIdc: bestIdc },
        account.userId,
      );
      if (alive?.roomId) {
        isLive = true;
        detectedRoomId = alive.roomId;
        detectedTitle = alive.title;
        diagnostics.push(`البث المباشر شغال حالياً (Room ID: ${alive.roomId})`);
      }
    }

    liveCheck = {
      checked: true,
      passportAuthenticated,
      webcastAuthenticated,
      bestIdc,
      account,
      isLive,
      detectedRoomId,
      detectedTitle,
      diagnostics,
    };
  }

  return {
    detectedFormat: parsed.detectedFormat,
    detectedFormatLabel: parsed.detectedFormatLabel,
    cookieCount: keys.length,
    cookieKeys: keys.slice(0, 40),
    criticalKeys,
    extractedTargetIdc: liveCheck?.bestIdc || parsed.ttTargetIdc,
    earliestExpiry: parsed.earliestExpiry,
    isExpiredByTimestamp: parsed.isExpiredByTimestamp,
    liveCheck,
    recommendations,
  };
}

async function fetchTikTokAccountFromCookies(
  cookies: ParsedCookies,
): Promise<{
  account: AccountProfile | null;
  liveStudioAuthenticated: boolean;
  resolvedIdc: string;
  authStatusMessage: string;
  warning?: string;
}> {
  if (!cookies.rawHeader || !cookies.sessionId) {
    return {
      account: null,
      liveStudioAuthenticated: false,
      resolvedIdc: cookies.ttTargetIdc,
      authStatusMessage: 'لم يتم إدخال sessionid في الكوكيز',
      warning: 'لم يتم العثور على sessionid في الكوكيز — أضف كوكيز الجلسة للتحكم بالبث.',
    };
  }

  const report = await inspectCookiesDeep(cookies.rawHeader, cookies.ttTargetIdc);
  const lc = report.liveCheck;
  const resolvedIdc = lc?.bestIdc || cookies.ttTargetIdc;
  const liveStudioAuthenticated = Boolean(
    lc?.webcastAuthenticated || lc?.passportAuthenticated,
  );
  const account = lc?.account || null;

  let authStatusMessage = 'تم فحص الكوكيز';
  if (lc?.webcastAuthenticated) {
    authStatusMessage = account?.uniqueId
      ? `موثق بالكامل على بث @${account.uniqueId} (${resolvedIdc})`
      : `جلسة بث تيك توك موثقة (${resolvedIdc})`;
  } else if (lc?.passportAuthenticated) {
    authStatusMessage = account?.uniqueId
      ? `تم دخول الحساب @${account.uniqueId}`
      : 'حساب تيك توك مسجل الدخول';
  } else {
    authStatusMessage =
      'لم تتعرف خوادم البث على الكوكيز (20003) — استخدم «فحص الكوكيز الذكي» لمعرفة السبب';
  }

  return {
    account,
    liveStudioAuthenticated,
    resolvedIdc,
    authStatusMessage,
    warning: liveStudioAuthenticated ? undefined : authStatusMessage,
  };
}

async function fetchActiveAnchorRoomByCookies(
  cookies: ParsedCookies,
  userId?: string,
): Promise<Partial<LiveRoomSummary> | null> {
  const headers: Record<string, string> = {
    'User-Agent': LIVE_STUDIO_UA,
    Cookie: cookies.rawHeader,
    Referer: 'https://www.tiktok.com/',
    Origin: 'https://www.tiktok.com',
    Accept: 'application/json',
  };

  for (const baseHost of getWebcastBaseHosts(cookies.ttTargetIdc)) {
    if (!userId) continue;
    const url = `${baseHost}/webcast/room/check_alive/?aid=8311&anchor_ids=${encodeURIComponent(userId)}`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as Record<string, any>;
      const data = json?.data;
      if (Array.isArray(data) && data[0]?.alive && data[0]?.room_id) {
        return {
          roomId: String(data[0].room_id),
          isLive: true,
        };
      }
    } catch {
      // continue
    }
  }
  return null;
}

async function acquireWebcastCsrfToken(
  baseHost: string,
  cookies: ParsedCookies,
): Promise<string> {
  const probeUrls = [
    `${baseHost}/webcast/room/switch/update/?aid=304449`,
    `${baseHost}/webcast/room/info/?aid=8311`,
  ];
  for (const probeUrl of probeUrls) {
    try {
      const res = await fetch(probeUrl, {
        method: 'HEAD',
        headers: {
          'User-Agent': probeUrl.includes('304449') ? CHROME_WEB_UA : LIVE_STUDIO_UA,
          Cookie: cookies.rawHeader,
          Referer: 'https://livecenter.tiktok.com/',
          Origin: 'https://livecenter.tiktok.com',
          'x-secsdk-csrf-request': '1',
          'x-secsdk-csrf-version': '1.2.7',
        },
        signal: AbortSignal.timeout(5000),
      });
      const token = res.headers.get('x-ware-csrf-token') || '';
      if (token) {
        const parts = token.split(',');
        const extracted = parts.length > 1 ? parts[1] : parts[0];
        if (extracted) return extracted;
      }
    } catch {
      // try next probe
    }
  }
  return cookies.map['csrf_session_id'] || cookies.map['passport_csrf_token'] || '';
}

function attachLiveConnectorListeners(
  session: BridgeSession,
  connection: TikTokLiveConnection,
) {
  connection.on(ControlEvent.CONNECTED, (state) => {
    session.liveConnectorActive = true;
    session.warning = undefined;
    if (state.roomId) {
      const rawInfo = (state.roomInfo as Record<string, any> | null) || {};
      const info = rawInfo.data || rawInfo;
      const viewerCount = Number(info.user_count || session.room?.viewerCount || 0);
      if (viewerCount > session.analytics.peakViewers) {
        session.analytics.peakViewers = viewerCount;
      }
      session.room = {
        roomId: String(state.roomId),
        title: String(info.title || session.room?.title || 'بث مباشر'),
        viewerCount,
        likeCount: Number(
          info.like_count ||
            info.stats?.like_count ||
            session.room?.likeCount ||
            0,
        ),
        isLive: true,
        streamSourceHint:
          Number(info.live_room_mode) === 4 || info.stream_url?.rtmp_pull_url
            ? 'restream_rtmp'
            : 'unknown',
        roomAuth: extractRoomAuthSnapshot(info) || session.room?.roomAuth,
        streamUrls: extractStreamMediaUrls(info) || session.room?.streamUrls,
      };
    }
    session.emitter.emit('status', getSessionStatus(session));
  });

  connection.on(ControlEvent.DISCONNECTED, () => {
    session.liveConnectorActive = false;
    session.emitter.emit('status', getSessionStatus(session));
  });

  connection.on(WebcastEvent.CHAT, (data: any) => {
    const text = String(data?.content ?? data?.comment ?? '').trim();
    if (!text) return;

    const user = data?.user || {};
    const fansClubData = user?.fansClub?.data || user?.fans_club?.data;
    const fansClubInfo = user?.fansClubInfo;
    const badgeList: any[] = Array.isArray(user?.badgeList) ? user.badgeList : [];
    const fanBadge = badgeList.find(
      (b) => b?.badgeScene === 8 || b?.badgeScene === 10 || b?.privilegeLogExtra?.level,
    );

    const fanLevel = Number(
      fansClubData?.level ||
        fansClubInfo?.level ||
        fanBadge?.privilegeLogExtra?.level ||
        0,
    );
    const isFanClub = Boolean(
      fanLevel > 0 ||
        Number(fansClubData?.userFansClubStatus || 0) === 1 ||
        Boolean(fansClubInfo?.isActive),
    );

    const rawMsgId = data?.common?.msgId || data?.msgId;
    pushChatItem(session, {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      msgId: rawMsgId ? String(rawMsgId) : undefined,
      type: 'chat',
      userId: String(user.idStr || user.id || user.userId || ''),
      secUserId: String(user.secUid || user.sec_uid || '') || undefined,
      uniqueId: String(user.displayId || user.uniqueId || 'viewer'),
      nickname: String(user.nickname || user.displayId || 'مشاهد'),
      avatarUrl:
        user?.avatarThumb?.urlList?.[0] || user?.profilePicture?.url?.[0],
      message: text,
      isFanClub,
      fanClubLevel: isFanClub ? fanLevel || 1 : undefined,
      fanClubName: fansClubData?.clubName || fansClubInfo?.clubName || undefined,
      isSubscriber: Boolean(
        user?.subscribeInfo?.isSubscribedToAnchor || user?.isSubscribe,
      ),
      isModerator: Boolean(user?.userAttr?.isAdmin || user?.isModerator),
      timestamp: new Date().toISOString(),
    });
  });

  connection.on(WebcastEvent.GIFT, (data: any) => {
    if (data?.giftType === 1 && !data?.repeatEnd) return;
    const user = data?.user || {};
    const giftName =
      data?.giftDetails?.giftName ||
      data?.gift?.name ||
      data?.giftName ||
      'هدية';
    const giftCount = Number(data?.repeatCount || 1);
    const unitDiamonds = Number(
      data?.giftDetails?.diamondCount || data?.gift?.diamondCount || 0,
    );
    const diamondCount = unitDiamonds * giftCount;
    const rawMsgId = data?.common?.msgId || data?.msgId;
    pushChatItem(session, {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      msgId: rawMsgId ? String(rawMsgId) : undefined,
      type: 'gift',
      userId: String(user.idStr || user.id || user.userId || ''),
      secUserId: String(user.secUid || user.sec_uid || '') || undefined,
      uniqueId: String(user.displayId || user.uniqueId || 'viewer'),
      nickname: String(user.nickname || user.displayId || 'مشاهد'),
      avatarUrl:
        user?.avatarThumb?.urlList?.[0] || user?.profilePicture?.url?.[0],
      message: `أرسل ${giftCount}× ${giftName}`,
      isFanClub: Boolean(user?.fansClub?.data?.level > 0),
      fanClubLevel: user?.fansClub?.data?.level || undefined,
      isSubscriber: Boolean(
        user?.subscribeInfo?.isSubscribedToAnchor || user?.isSubscribe,
      ),
      isModerator: Boolean(user?.userAttr?.isAdmin || user?.isModerator),
      giftName,
      giftCount,
      diamondCount,
      timestamp: new Date().toISOString(),
    });
  });

  connection.on(WebcastEvent.ROOM_USER, (data: any) => {
    const count = Number(data?.total ?? data?.viewerCount ?? 0);
    if (session.room && !Number.isNaN(count) && count >= 0) {
      session.room.viewerCount = count;
      if (count > session.analytics.peakViewers) {
        session.analytics.peakViewers = count;
      }
      session.emitter.emit('status', getSessionStatus(session));
    }
  });

  connection.on(WebcastEvent.LIKE, (data: any) => {
    const totalLikes = Number(data?.total ?? data?.totalLikeCount ?? 0);
    if (session.room && !Number.isNaN(totalLikes) && totalLikes > 0) {
      session.room.likeCount = totalLikes;
      session.emitter.emit('status', getSessionStatus(session));
    }
  });

  connection.on(WebcastEvent.STREAM_END, () => {
    if (session.room) {
      session.room.isLive = false;
    }
    session.liveConnectorActive = false;
    session.emitter.emit('status', getSessionStatus(session));
  });
}

export async function connectLiveChatForSession(
  session: BridgeSession,
  roomIdOverride?: string,
): Promise<void> {
  const targetUniqueId = session.account?.uniqueId || '';
  if (!targetUniqueId) return;

  if (session.connection) {
    try {
      await session.connection.disconnect();
    } catch {
      // ignore
    }
    session.connection = null;
  }

  const connection = new TikTokLiveConnection(targetUniqueId, {
    processInitialData: true,
    fetchRoomInfoOnConnect: true,
    enableExtendedGiftInfo: false,
  });
  session.connection = connection;
  attachLiveConnectorListeners(session, connection);

  const connectState = await Promise.race([
    connection.connect(roomIdOverride || session.room?.roomId || undefined),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('CONNECT_TIMEOUT')), 12000),
    ),
  ]);

  session.liveConnectorActive = true;
  session.warning = undefined;
  const rawInfo = (connectState.roomInfo as Record<string, any> | null) || {};
  const roomInfo = rawInfo.data || rawInfo;
  const viewerCount = Number(roomInfo.user_count || 0);
  if (viewerCount > session.analytics.peakViewers) {
    session.analytics.peakViewers = viewerCount;
  }
  session.room = {
    roomId: String(
      connectState.roomId || roomIdOverride || session.room?.roomId || '',
    ),
    title: String(roomInfo.title || `بث @${targetUniqueId}`),
    viewerCount,
    likeCount: Number(roomInfo.like_count || roomInfo.stats?.like_count || 0),
    isLive: true,
    streamSourceHint: 'restream_rtmp',
    roomAuth: extractRoomAuthSnapshot(roomInfo) || session.room?.roomAuth,
    streamUrls: extractStreamMediaUrls(roomInfo) || session.room?.streamUrls,
  };
}

export async function createLiveSession(params: {
  username?: string;
  cookieInput?: string;
  targetIdc?: string;
  roomIdOverride?: string;
  demoMode?: boolean;
}): Promise<{ token: string; status: SessionStatusResponse }> {
  const token = crypto.randomBytes(32).toString('hex');

  if (params.demoMode) {
    const session: BridgeSession = {
      token,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      isDemo: true,
      cookies: parseCookieInput('sessionid=demo_session; tt-target-idc=alisg'),
      liveStudioAuthenticated: true,
      authStatusMessage: 'محاكاة جلسة TikTok LIVE المركزية',
      account: {
        userId: '719283746501',
        uniqueId: (params.username || 'slayer_rt').replace(/^@/, ''),
        nickname: 'بث الألعاب المباشر',
      },
      room: {
        roomId: '7448912039481029384',
        title: 'بطولة فالورانت و Warzone — بث عبر Restream',
        viewerCount: 428,
        likeCount: 18420,
        isLive: true,
        streamSourceHint: 'restream_rtmp',
        startedAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
      },
      settings: defaultSettings(),
      pinnedMessage: null,
      smartGuard: defaultSmartGuard(),
      smartLogs: [],
      activePoll: null,
      analytics: {
        ...defaultAnalytics(),
        peakViewers: 428,
      },
      uniqueChatterIds: new Set(),
      supporterDiamonds: new Map(),
      recentMessageTimestamps: [],
      userMessageHistory: new Map(),
      lastAutoSlowTriggerAt: 0,
      lastAutoModTriggerByUser: new Map(),
      demoMutedUsers: new Map(),
      demoKickedUsers: new Map(),
      demoModerators: new Map([
        [
          '700100001',
          {
            userId: '700100001',
            secUserId: 'MS4wLjABAAAAdemo001',
            uniqueId: 'khalid_fps',
            nickname: 'خالد FPS',
            type: 'admin',
            isModerator: true,
          },
        ],
      ]),
      demoAudience: [
        {
          userId: '700100003',
          secUserId: 'MS4wLjABAAAAdemo003',
          uniqueId: 'sara_gg',
          nickname: 'سارة',
          score: 1250,
          type: 'audience',
        },
        {
          userId: '700100011',
          secUserId: 'MS4wLjABAAAAdemo011',
          uniqueId: 'faisal_vip',
          nickname: 'فيصل',
          score: 640,
          type: 'audience',
        },
        {
          userId: '700100001',
          secUserId: 'MS4wLjABAAAAdemo001',
          uniqueId: 'khalid_fps',
          nickname: 'خالد FPS',
          score: 320,
          isModerator: true,
          type: 'audience',
        },
      ],
      connection: null,
      liveConnectorActive: true,
      chatHistory: [],
      emitter: new EventEmitter(),
      demoInterval: null,
    };

    seedDemoChat(session);
    startDemoTicker(session);
    sessions.set(token, session);
    return { token, status: getSessionStatus(session) };
  }

  const cookies = parseCookieInput(params.cookieInput || '', params.targetIdc);
  const cleanUsername = (params.username || '').replace(/^@/, '').trim();
  const cleanRoomId = (params.roomIdOverride || '').trim();

  if (cleanUsername && !/^[a-zA-Z0-9._]{1,32}$/.test(cleanUsername)) {
    throw new Error('اسم المستخدم غير صالح. أدخل اسم المستخدم بدون رموز خاصة.');
  }
  if (cleanRoomId && !/^\d{5,25}$/.test(cleanRoomId)) {
    throw new Error('رقم غرفة البث (Room ID) يجب أن يتكون من أرقام فقط.');
  }

  let account: AccountProfile | null = null;
  let liveStudioAuthenticated = false;
  let authStatusMessage = 'لم يتم توفير كوكيز للتحكم بالبث';
  let accountWarning: string | undefined;

  if (cookies.rawHeader) {
    const accountCheck = await fetchTikTokAccountFromCookies(cookies);
    account = accountCheck.account;
    liveStudioAuthenticated = accountCheck.liveStudioAuthenticated;
    cookies.ttTargetIdc = accountCheck.resolvedIdc;
    authStatusMessage = accountCheck.authStatusMessage;
    accountWarning = accountCheck.warning;
  }

  const targetUniqueId = cleanUsername || account?.uniqueId || '';
  if (!targetUniqueId && !cleanRoomId) {
    throw new Error(
      'أدخل اسم حسابك في تيك توك أو كوكيز صالحة تحتوي على sessionid للاتصال بالبث.',
    );
  }

  const session: BridgeSession = {
    token,
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
    isDemo: false,
    cookies,
    liveStudioAuthenticated,
    authStatusMessage,
    account:
      account ||
      (targetUniqueId
        ? {
            userId: '',
            uniqueId: targetUniqueId,
            nickname: `@${targetUniqueId}`,
          }
        : null),
    room: cleanRoomId
      ? {
          roomId: cleanRoomId,
          title: 'غرفة بث مخصصة',
          viewerCount: 0,
          likeCount: 0,
          isLive: true,
          streamSourceHint: 'restream_rtmp',
        }
      : null,
    settings: defaultSettings(),
    pinnedMessage: null,
    smartGuard: defaultSmartGuard(),
    smartLogs: [],
    activePoll: null,
    analytics: defaultAnalytics(),
    uniqueChatterIds: new Set(),
    supporterDiamonds: new Map(),
    recentMessageTimestamps: [],
    userMessageHistory: new Map(),
    lastAutoSlowTriggerAt: 0,
    lastAutoModTriggerByUser: new Map(),
    demoMutedUsers: new Map(),
    demoKickedUsers: new Map(),
    demoModerators: new Map(),
    demoAudience: [],
    connection: null,
    liveConnectorActive: false,
    warning: accountWarning,
    chatHistory: [],
    emitter: new EventEmitter(),
    demoInterval: null,
  };

  if (!session.room && cookies.rawHeader) {
    const cookieRoom = await fetchActiveAnchorRoomByCookies(
      cookies,
      session.account?.userId,
    );
    if (cookieRoom?.roomId) {
      session.room = {
        roomId: cookieRoom.roomId,
        title: cookieRoom.title || `بث @${targetUniqueId}`,
        viewerCount: cookieRoom.viewerCount || 0,
        likeCount: cookieRoom.likeCount || 0,
        isLive: true,
        streamSourceHint: 'restream_rtmp',
      };
    }
  }

  if (targetUniqueId) {
    try {
      await connectLiveChatForSession(session, cleanRoomId || undefined);
      if (!liveStudioAuthenticated && accountWarning) {
        session.warning = accountWarning;
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (
        msg.includes('UserOfflineError') ||
        msg.toLowerCase().includes('offline')
      ) {
        session.warning =
          'الحساب غير فاتح بث مباشر حالياً. عند بدء البث من Restream اضغط "تحديث" للاتصال التلقائي.';
      } else if (!session.room) {
        session.warning =
          accountWarning ||
          `تعذر فتح بث الشات التلقائي حالياً (${msg.slice(0, 60)}). تأكد أن البث شغال أو أدخل رقم الغرفة Room ID يدوياً.`;
      }
    }
  }

  if (session.room?.roomId) {
    await syncRoomAuthSnapshot(session).catch(() => undefined);
  }

  sessions.set(token, session);
  return { token, status: getSessionStatus(session) };
}

function seedDemoChat(session: BridgeSession) {
  const initial: LiveChatItem[] = [
    {
      id: 'demo-1',
      msgId: '744891203948100001',
      type: 'chat',
      userId: '700100001',
      secUserId: 'MS4wLjABAAAAdemo001',
      uniqueId: 'khalid_fps',
      nickname: 'خالد FPS',
      message: 'كفو اللعب والله الجيم ناري!',
      isFanClub: true,
      fanClubLevel: 9,
      fanClubName: 'الأساطير',
      isSubscriber: true,
      isModerator: true,
      timestamp: new Date(Date.now() - 25000).toISOString(),
    },
    {
      id: 'demo-2',
      msgId: '744891203948100002',
      type: 'chat',
      userId: '700100002',
      secUserId: 'MS4wLjABAAAAdemo002',
      uniqueId: 'nawaf99',
      nickname: 'نواف',
      message: 'وش إعدادات الماوس والسينس؟',
      isFanClub: false,
      timestamp: new Date(Date.now() - 16000).toISOString(),
    },
    {
      id: 'demo-3',
      msgId: '744891203948100003',
      type: 'gift',
      userId: '700100003',
      secUserId: 'MS4wLjABAAAAdemo003',
      uniqueId: 'sara_gg',
      nickname: 'سارة',
      message: 'أرسلت 5× وردة',
      isFanClub: true,
      fanClubLevel: 14,
      fanClubName: 'الأساطير',
      isSubscriber: true,
      giftName: 'وردة',
      giftCount: 5,
      diamondCount: 5,
      timestamp: new Date(Date.now() - 9000).toISOString(),
    },
  ];
  for (const m of initial) {
    pushChatItem(session, m);
  }
}

function startDemoTicker(session: BridgeSession) {
  const fanMessages = [
    { userId: '700100011', secUserId: 'MS4wLjABAAAAdemo011', name: 'فيصل', handle: 'faisal_vip', level: 12, isSub: true, text: 'أحلى شي وضع نادي المعجبين الشات صار رايق!' },
    { userId: '700100003', secUserId: 'MS4wLjABAAAAdemo003', name: 'سارة', handle: 'sara_gg', level: 14, isSub: true, text: 'ركز في الزون الجاي وراك سكواد' },
    { userId: '700100012', secUserId: 'MS4wLjABAAAAdemo012', name: 'سلطان', handle: 'sultan_pro', level: 6, isSub: false, text: 'فالك الوين اليوم يا وحش 🔥' },
    { userId: '700100013', secUserId: 'MS4wLjABAAAAdemo013', name: 'تركي', handle: 'turki_77', level: 18, isSub: true, text: 'البث صافي جداً عبر Restream' },
  ];
  const publicMessages = [
    { userId: '700100021', secUserId: 'MS4wLjABAAAAdemo021', name: 'عبدالله', handle: 'abood_x', text: 'سلم لي على الشباب' },
    { userId: '700100022', secUserId: 'MS4wLjABAAAAdemo022', name: 'ريان', handle: 'rayan_k', text: 'كم فريم يلعب؟' },
    { userId: '700100023', secUserId: 'MS4wLjABAAAAdemo023', name: 'ماجد', handle: 'majed_01', text: 'العب سنايبر القيم الجاي' },
  ];

  let tick = 0;
  session.demoInterval = setInterval(() => {
    tick++;
    if (!session.room || session.settings.chatPaused) return;

    session.room.viewerCount = Math.max(
      120,
      session.room.viewerCount + (tick % 3 === 0 ? 4 : -2),
    );
    if (session.room.viewerCount > session.analytics.peakViewers) {
      session.analytics.peakViewers = session.room.viewerCount;
    }
    session.room.likeCount += 18;

    // Increment poll simulation votes if poll active
    if (session.activePoll?.active && session.activePoll.options.length > 0) {
      const opt = session.activePoll.options[tick % session.activePoll.options.length];
      opt.votes += 1;
    }

    const requireSub = session.settings.subOnlyChat;
    const requireFan = session.settings.fanClubOnly;
    const useFan = requireSub || requireFan || tick % 2 === 0;

    if (useFan) {
      const pool = requireSub ? fanMessages.filter((m) => m.isSub) : fanMessages;
      const pick = pool[tick % pool.length];
      if (
        session.demoMutedUsers.has(pick.userId) ||
        session.demoKickedUsers.has(pick.userId)
      ) {
        return;
      }
      pushChatItem(session, {
        id: `demo-${Date.now()}-${tick}`,
        msgId: `74489120394810${tick}`,
        type: 'chat',
        userId: pick.userId,
        secUserId: pick.secUserId,
        uniqueId: pick.handle,
        nickname: pick.name,
        message: pick.text,
        isFanClub: true,
        fanClubLevel: pick.level,
        fanClubName: 'الأساطير',
        isSubscriber: pick.isSub,
        isModerator: session.demoModerators.has(pick.userId),
        timestamp: new Date().toISOString(),
      });
    } else {
      const pick = publicMessages[tick % publicMessages.length];
      if (
        session.demoMutedUsers.has(pick.userId) ||
        session.demoKickedUsers.has(pick.userId)
      ) {
        return;
      }
      pushChatItem(session, {
        id: `demo-${Date.now()}-${tick}`,
        msgId: `74489120394810${tick}`,
        type: 'chat',
        userId: pick.userId,
        secUserId: pick.secUserId,
        uniqueId: pick.handle,
        nickname: pick.name,
        message: pick.text,
        isFanClub: false,
        isModerator: session.demoModerators.has(pick.userId),
        timestamp: new Date().toISOString(),
      });
    }

    if (tick % 4 === 0) {
      session.emitter.emit('status', getSessionStatus(session));
    }
  }, 3200);
}

export function getSession(token: string): BridgeSession | undefined {
  const s = sessions.get(token);
  if (s) s.lastActiveAt = Date.now();
  return s;
}

export function deleteSession(token: string) {
  const s = sessions.get(token);
  if (s) {
    cleanupSession(s);
    sessions.delete(token);
  }
}

export function getSessionStatus(session: BridgeSession): SessionStatusResponse {
  return {
    connected: true,
    isDemo: session.isDemo,
    account: session.account,
    room: session.room,
    settings: session.settings,
    pinnedMessage: session.pinnedMessage,
    smartGuard: session.smartGuard,
    smartLogs: session.smartLogs,
    activePoll: session.activePoll,
    analytics: session.analytics,
    cookieSummary: {
      hasSessionId: Boolean(session.cookies.sessionId),
      hasTargetIdc: Boolean(session.cookies.ttTargetIdc),
      targetIdc: session.cookies.ttTargetIdc || 'غير محدد',
      hasTtwid: Boolean(session.cookies.ttwid),
      cookieCount: Object.keys(session.cookies.map).length,
      detectedFormatLabel: session.cookies.detectedFormatLabel,
      liveStudioAuthenticated: session.liveStudioAuthenticated,
      authStatusMessage: session.authStatusMessage,
    },
    liveConnectorActive: session.liveConnectorActive,
    warning: session.warning,
  };
}

interface CandidateRequest {
  url: string;
  method: 'POST' | 'GET';
  contentType: 'application/json' | 'application/x-www-form-urlencoded';
  body: Record<string, string | number | boolean>;
  bodyMode?: 'none' | 'json' | 'form';
  uaMode?: 'web' | 'studio';
  payloadSummary: string;
  switchTypeMeta?: number;
}

interface CandidateStepGroup {
  label: string;
  required: boolean;
  candidates: CandidateRequest[];
}

const SWITCH_TYPE = {
  CHAT: 3,
  CHAT_L2: 4,
  GIFT: 6,
  CHAT_SUB_ONLY: 7,
  LIVE_SUB_ONLY: 10,
} as const;

const FORBIDDEN_PAYWALL_SWITCHES = new Set<number>([10, 18]);

const STUDIO_QS =
  'aid=8311&app_name=tiktok_live_studio&device_platform=win&channel=studio&live_mode=6&version_code=0.72.0';

function isPaywallEnableAttempt(req: CandidateRequest): boolean {
  try {
    const parsedUrl = new URL(req.url);
    const qType = Number(parsedUrl.searchParams.get('switch_type'));
    const qVal = parsedUrl.searchParams.get('switch_value');
    const qStatus = parsedUrl.searchParams.get('switch_status');
    const bType = Number(req.body.switch_type ?? req.switchTypeMeta);
    const type = Number.isFinite(bType) && bType > 0 ? bType : qType;

    if (!FORBIDDEN_PAYWALL_SWITCHES.has(type)) return false;

    const val = req.body.switch_value ?? qVal;
    const status = req.body.switch_status ?? qStatus;
    const valStr = val === undefined ? '' : String(val).toLowerCase();
    const statusStr = status === undefined ? '' : String(status).toLowerCase();

    const explicitlyOff =
      (valStr === 'false' || valStr === '0' || valStr === '') &&
      (statusStr === '0' || statusStr === '2' || statusStr === '');
    return !explicitlyOff;
  } catch {
    return true;
  }
}

function makeLiveCenterCandidates(
  hosts: string[],
  roomId: string,
  switchType: number,
  enabled: boolean,
  legacySwitchType?: number,
): CandidateRequest[] {
  const primaryHost = hosts[0];
  const secondaryHost = hosts[1];
  const boolStr = enabled ? 'true' : 'false';
  const intVal = enabled ? 1 : 0;
  const statusVal = enabled ? 1 : 0;

  if (FORBIDDEN_PAYWALL_SWITCHES.has(switchType) && enabled) {
    return [];
  }

  const list: CandidateRequest[] = [
    // 1. Official Web LiveCenter format (v.eh): POST with query params only, NO body & NO Content-Type
    {
      url: `${primaryHost}/webcast/room/switch/update/?webcast_language=en&aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter&tz_name=UTC&room_id=${encodeURIComponent(roomId)}&switch_type=${switchType}&switch_value=${boolStr}`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'none',
      uaMode: 'web',
      body: {},
      payloadSummary: `livecenter switch_type=${switchType}, switch_value=${boolStr} (aid=304449, no-body)`,
      switchTypeMeta: switchType,
    },
    // 2. Official LIVE Studio Electron format (i.bE): POST with query params only, NO body & NO Content-Type
    {
      url: `${primaryHost}/webcast/room/switch/update/?webcast_language=en&aid=8311&device_platform=web_pc&room_id=${encodeURIComponent(roomId)}&switch_type=${switchType}&switch_value=${boolStr}`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'none',
      uaMode: 'studio',
      body: {},
      payloadSummary: `live_studio switch_type=${switchType}, switch_value=${boolStr} (aid=8311, no-body)`,
      switchTypeMeta: switchType,
    },
  ];

  if (secondaryHost) {
    list.push({
      url: `${secondaryHost}/webcast/room/switch/update/?webcast_language=en&aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter&tz_name=UTC&room_id=${encodeURIComponent(roomId)}&switch_type=${switchType}&switch_value=${boolStr}`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'none',
      uaMode: 'web',
      body: {},
      payloadSummary: `idc livecenter switch_type=${switchType}, switch_value=${boolStr}`,
      switchTypeMeta: switchType,
    });
  }

  // 3. LIVE Studio Win query-only format
  list.push({
    url: `${primaryHost}/webcast/room/switch/update/?${STUDIO_QS}&room_id=${encodeURIComponent(roomId)}&switch_type=${switchType}&switch_value=${boolStr}`,
    method: 'POST',
    contentType: 'application/x-www-form-urlencoded',
    bodyMode: 'none',
    uaMode: 'studio',
    body: {},
    payloadSummary: `studio-qs switch_type=${switchType}, switch_value=${boolStr} (no-body)`,
    switchTypeMeta: switchType,
  });

  // 4. Clean x-www-form-urlencoded fallback (no conflicting switch_value in query)
  list.push({
    url: `${primaryHost}/webcast/room/switch/update/?${STUDIO_QS}`,
    method: 'POST',
    contentType: 'application/x-www-form-urlencoded',
    bodyMode: 'form',
    uaMode: 'studio',
    body: {
      room_id: roomId,
      switch_type: switchType,
      switch_value: intVal,
      switch_status: statusVal,
    },
    payloadSummary: `studio-form switch_type=${switchType}, value=${intVal}, status=${statusVal}`,
    switchTypeMeta: switchType,
  });

  // 5. Anchor switch endpoint fallback
  list.push({
    url: `${primaryHost}/webcast/anchor/switch/update/?aid=8311&device_platform=web_pc`,
    method: 'POST',
    contentType: 'application/x-www-form-urlencoded',
    bodyMode: 'form',
    uaMode: 'studio',
    body: {
      room_id: roomId,
      switch_type: switchType,
      switch_value: intVal,
      switch_status: statusVal,
    },
    payloadSummary: `anchor switch_type=${switchType}, value=${intVal}`,
    switchTypeMeta: switchType,
  });

  if (!enabled && FORBIDDEN_PAYWALL_SWITCHES.has(switchType)) {
    list.push({
      url: `${primaryHost}/webcast/room/switch/update/?${STUDIO_QS}`,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      bodyMode: 'form',
      uaMode: 'studio',
      body: {
        room_id: roomId,
        switch_type: switchType,
        switch_value: 0,
        switch_status: 2,
      },
      payloadSummary: `off status=2 switch_type=${switchType}`,
      switchTypeMeta: switchType,
    });
  }

  if (legacySwitchType !== undefined && !FORBIDDEN_PAYWALL_SWITCHES.has(legacySwitchType)) {
    list.push({
      url: `${primaryHost}/webcast/room/switch/update/?${STUDIO_QS}`,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      bodyMode: 'form',
      uaMode: 'studio',
      body: {
        room_id: roomId,
        switch_type: legacySwitchType,
        switch_value: intVal,
        switch_status: statusVal,
      },
      payloadSummary: `legacy switch_type=${legacySwitchType}, value=${intVal}`,
      switchTypeMeta: legacySwitchType,
    });
  }

  return list;
}

interface BuildStepsContext {
  roomAuth?: RoomAuthSnapshot;
  settings: RoomSettingsState;
}

function buildStepGroupsForAction(
  hosts: string[],
  roomId: string,
  action: ControlActionType,
  value: boolean | number,
  ctx?: BuildStepsContext,
): CandidateStepGroup[] {
  const enabled = Boolean(value);
  const auth = ctx?.roomAuth;
  const settings = ctx?.settings;

  const maybePaywallLocked =
    !auth || auth.liveSubOnly === 1 || Boolean(settings?.liveSubOnlyLocked);
  const maybeSubChatActive =
    !auth || auth.chatSubOnly || Boolean(settings?.subOnlyChat);
  const maybeFanClubActive =
    !auth || auth.chatL2 || Boolean(settings?.fanClubOnly);

  if (action === 'unlock_live_paywall') {
    return [
      {
        label: 'إلغاء قفل مشاهدة البث (LiveSubOnly 10 OFF)',
        required: true,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.LIVE_SUB_ONLY, false),
      },
      {
        label: 'إلغاء قفل المشاهدة الإضافي (18 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, 18, false),
      },
      {
        label: 'إعادة فتح الدردشة العامة (Chat 3 ON)',
        required: true,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT, true, 1),
      },
    ];
  }

  if (
    action === 'everyone' ||
    (action === 'fan_club_only' && !enabled) ||
    (action === 'sub_only_chat' && !enabled)
  ) {
    const groups: CandidateStepGroup[] = [];
    if (maybePaywallLocked) {
      groups.push({
        label: 'تأكيد إيقاف قفل المشاهدة (LiveSubOnly 10 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.LIVE_SUB_ONLY, false),
      });
      groups.push({
        label: 'تأكيد إيقاف القفل الإضافي (18 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, 18, false),
      });
    }
    if (action === 'sub_only_chat' || maybeSubChatActive) {
      groups.push({
        label: 'إيقاف تعليقات المشتركين فقط (ChatSubOnly 7 OFF)',
        required: action === 'sub_only_chat',
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT_SUB_ONLY, false),
      });
    }
    if (action === 'fan_club_only' || maybeFanClubActive) {
      groups.push({
        label: 'إيقاف قيد نادي المعجبين (ChatL2 4 OFF)',
        required: action === 'fan_club_only',
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT_L2, false),
      });
    }
    groups.push({
      label: 'فتح الدردشة للجميع (Chat 3 ON)',
      required: action === 'everyone',
      candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT, true, 1),
    });
    return groups;
  }

  if (action === 'fan_club_only' && enabled) {
    const groups: CandidateStepGroup[] = [];
    if (auth?.liveSubOnly === 1 || settings?.liveSubOnlyLocked) {
      groups.push({
        label: 'التأكد من بقاء المشاهدة مجانية (10 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.LIVE_SUB_ONLY, false),
      });
    }
    if (auth?.chatSubOnly === true || settings?.subOnlyChat === true) {
      groups.push({
        label: 'إلغاء وضع المشتركين بفلوس (ChatSubOnly 7 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT_SUB_ONLY, false),
      });
    }
    groups.push({
      label: 'تفعيل تعليقات نادي المعجبين (ChatL2 4 ON)',
      required: true,
      candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT_L2, true),
    });
    if (auth?.chat === false || settings?.chatPaused === true) {
      groups.push({
        label: 'تفعيل الشات (Chat 3 ON)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT, true, 1),
      });
    }
    return groups;
  }

  if (action === 'sub_only_chat' && enabled) {
    const groups: CandidateStepGroup[] = [];
    if (auth?.liveSubOnly === 1 || settings?.liveSubOnlyLocked) {
      groups.push({
        label: 'التأكد من بقاء المشاهدة مجانية (10 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.LIVE_SUB_ONLY, false),
      });
    }
    if (auth?.chatL2 === true || settings?.fanClubOnly === true) {
      groups.push({
        label: 'إلغاء قيد نادي المعجبين (ChatL2 4 OFF)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT_L2, false),
      });
    }
    groups.push({
      label: 'قصر التعليقات على المشتركين بفلوس (ChatSubOnly 7 ON)',
      required: true,
      candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT_SUB_ONLY, true),
    });
    if (auth?.chat === false || settings?.chatPaused === true) {
      groups.push({
        label: 'تفعيل الشات (Chat 3 ON)',
        required: false,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT, true, 1),
      });
    }
    return groups;
  }

  if (action === 'chat_paused') {
    return [
      {
        label: enabled ? 'كتم الدردشة مؤقتاً (Chat 3 OFF)' : 'استئناف الدردشة (Chat 3 ON)',
        required: true,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.CHAT, !enabled, 1),
      },
    ];
  }

  if (action === 'slow_mode') {
    const seconds = typeof value === 'number' ? Math.max(0, Math.min(120, value)) : 0;
    const primaryHost = hosts[0];
    return [
      {
        label: seconds > 0 ? `الوضع البطيء (${seconds}ث)` : 'إيقاف الوضع البطيء',
        required: true,
        candidates: [
          {
            url: `${primaryHost}/webcast/room/switch/update/?webcast_language=en&aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter&room_id=${encodeURIComponent(roomId)}&switch_type=15&switch_value=${seconds}`,
            method: 'POST',
            contentType: 'application/json',
            bodyMode: 'none',
            uaMode: 'web',
            body: {},
            payloadSummary: `slow_mode livecenter switch_type=15, seconds=${seconds}`,
            switchTypeMeta: 15,
          },
          {
            url: `${primaryHost}/webcast/room/switch/update/?${STUDIO_QS}`,
            method: 'POST',
            contentType: 'application/x-www-form-urlencoded',
            bodyMode: 'form',
            uaMode: 'studio',
            body: {
              room_id: roomId,
              switch_type: 15,
              switch_value: seconds,
              switch_status: seconds > 0 ? 1 : 0,
            },
            payloadSummary: `slow_mode form switch_type=15, seconds=${seconds}`,
            switchTypeMeta: 15,
          },
        ],
      },
    ];
  }

  if (action === 'gifts_enabled') {
    return [
      {
        label: enabled ? 'تفعيل الهدايا (Gift 6 ON)' : 'إيقاف الهدايا (Gift 6 OFF)',
        required: true,
        candidates: makeLiveCenterCandidates(hosts, roomId, SWITCH_TYPE.GIFT, enabled, 2),
      },
    ];
  }

  return [];
}

async function executeCandidateRequest(
  req: CandidateRequest,
  cookies: ParsedCookies,
  csrfToken: string,
): Promise<{
  attempt: DispatchAttemptTrace;
  statusCode: number | null;
  prompt: string;
  rawJson: Record<string, any> | null;
}> {
  if (isPaywallEnableAttempt(req)) {
    return {
      statusCode: -999,
      prompt: 'محظور أمنياً: لا يُسمح بتفعيل قفل مشاهدة البث المدفوع.',
      rawJson: null,
      attempt: {
        endpoint: req.url.replace(/\?.*$/, ''),
        method: req.method,
        payloadSummary: req.payloadSummary,
        httpStatus: 403,
        tiktokStatusCode: -999,
        promptMessage: 'Blocked paywall enable guard',
        succeeded: false,
        durationMs: 0,
      },
    };
  }

  const start = Date.now();
  const effectiveBodyMode =
    req.bodyMode ?? (req.contentType === 'application/json' ? 'json' : 'form');

  const headers: Record<string, string> = {
    'User-Agent': req.uaMode === 'web' ? CHROME_WEB_UA : LIVE_STUDIO_UA,
    Cookie: cookies.rawHeader,
    Referer: 'https://livecenter.tiktok.com/',
    Origin: 'https://livecenter.tiktok.com',
    Accept: 'application/json, text/plain, */*',
  };
  if (effectiveBodyMode !== 'none' && req.method === 'POST') {
    headers['Content-Type'] = req.contentType;
  }
  if (csrfToken) {
    headers['x-secsdk-csrf-token'] = csrfToken;
  }

  let bodyString: string | undefined;
  if (req.method === 'POST' && effectiveBodyMode !== 'none') {
    if (effectiveBodyMode === 'json') {
      bodyString = JSON.stringify(req.body);
    } else {
      const form = new URLSearchParams();
      for (const [k, v] of Object.entries(req.body)) {
        form.set(k, String(v));
      }
      bodyString = form.toString();
    }
  }

  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers,
      body: bodyString,
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let json: Record<string, any> | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    const statusCode =
      typeof json?.status_code === 'number' ? json.status_code : null;
    const prompt = String(
      json?.data?.prompts ||
        json?.data?.message ||
        json?.status_msg ||
        json?.message ||
        `HTTP ${res.status}`,
    );
    const succeeded = res.ok && statusCode === 0;

    return {
      statusCode,
      prompt,
      rawJson: json,
      attempt: {
        endpoint: req.url.replace(/\?.*$/, ''),
        method: req.method,
        payloadSummary: req.payloadSummary,
        httpStatus: res.status,
        tiktokStatusCode: statusCode,
        promptMessage: prompt,
        succeeded,
        durationMs: Date.now() - start,
      },
    };
  } catch (err: any) {
    const msg = String(err?.message || 'Network timeout');
    return {
      statusCode: null,
      prompt: msg,
      rawJson: null,
      attempt: {
        endpoint: req.url.replace(/\?.*$/, ''),
        method: req.method,
        payloadSummary: req.payloadSummary,
        httpStatus: null,
        tiktokStatusCode: null,
        promptMessage: msg,
        succeeded: false,
        durationMs: Date.now() - start,
      },
    };
  }
}

export async function dispatchRoomControl(
  session: BridgeSession,
  params: {
    action: ControlActionType;
    value: boolean | number;
    customMapping?: CustomEndpointMapping;
  },
): Promise<ControlResponse> {
  const { action, value, customMapping } = params;

  const updateLocalSettings = () => {
    if (action === 'everyone' || action === 'unlock_live_paywall') {
      session.settings.fanClubOnly = false;
      session.settings.subOnlyChat = false;
      session.settings.liveSubOnlyLocked = false;
      session.settings.chatPaused = false;
    } else if (action === 'fan_club_only') {
      session.settings.fanClubOnly = Boolean(value);
      if (Boolean(value)) {
        session.settings.subOnlyChat = false;
        session.settings.chatPaused = false;
      }
    } else if (action === 'sub_only_chat') {
      session.settings.subOnlyChat = Boolean(value);
      if (Boolean(value)) {
        session.settings.fanClubOnly = false;
        session.settings.chatPaused = false;
      }
    } else if (action === 'chat_paused') {
      session.settings.chatPaused = Boolean(value);
    } else if (action === 'slow_mode') {
      session.settings.slowModeSeconds = Number(value) || 0;
    } else if (action === 'gifts_enabled') {
      session.settings.giftsEnabled = Boolean(value);
    }
    session.settings.commentMode = computeCommentMode(session.settings);
    session.settings.lastUpdatedAt = new Date().toISOString();
    session.emitter.emit('status', getSessionStatus(session));
  };

  if (session.isDemo) {
    updateLocalSettings();
    const labelMap: Record<ControlActionType, string> = {
      everyone: 'تم فتح التعليقات للجميع مع بقاء المشاهدة مجانية (محاكاة).',
      unlock_live_paywall: 'تم إلغاء قفل مشاهدة البث وإعادته مجانياً للجميع (محاكاة).',
      fan_club_only: session.settings.fanClubOnly
        ? 'تم قصر التعليقات على أعضاء نادي المعجبين بعملة واحدة فقط (محاكاة).'
        : 'تم فتح التعليقات للجميع (محاكاة).',
      sub_only_chat: session.settings.subOnlyChat
        ? 'تم قصر التعليقات على المشتركين بفلوس فقط مع بقاء البث مفتوحاً للمشاهدة للجميع (محاكاة).'
        : 'تم فتح التعليقات للجميع (محاكاة).',
      chat_paused: session.settings.chatPaused
        ? 'تم إيقاف الدردشة مؤقتاً (محاكاة).'
        : 'تم إعادة تفعيل الدردشة (محاكاة).',
      slow_mode:
        session.settings.slowModeSeconds > 0
          ? `تم ضبط الوضع البطيء على ${session.settings.slowModeSeconds} ثانية (محاكاة).`
          : 'تم إيقاف الوضع البطيء (محاكاة).',
      gifts_enabled: session.settings.giftsEnabled
        ? 'تم تفعيل الهدايا (محاكاة).'
        : 'تم تعطيل الهدايا مؤقتاً (محاكاة).',
      custom_command: 'تم تنفيذ الأمر المخصص (محاكاة).',
    };

    pushChatItem(session, {
      id: `sys-${Date.now()}`,
      type: 'system',
      userId: 'system',
      uniqueId: 'live_studio',
      nickname: 'نظام البث',
      message: labelMap[action],
      isFanClub: false,
      timestamp: new Date().toISOString(),
    });

    return {
      ok: true,
      action,
      appliedOnTikTok: true,
      isDemo: true,
      message: labelMap[action],
      settings: { ...session.settings },
      attempts: [
        {
          endpoint: 'demo://webcast/room/switch/update/',
          method: 'POST',
          payloadSummary: `action=${action}`,
          httpStatus: 200,
          tiktokStatusCode: 0,
          promptMessage: 'Success (Simulation)',
          succeeded: true,
          durationMs: 32,
        },
      ],
    };
  }

  if (!session.cookies.rawHeader || !session.cookies.sessionId) {
    return {
      ok: false,
      action,
      appliedOnTikTok: false,
      isDemo: false,
      message:
        'لا توجد كوكيز جلسة (sessionid) نشطة. أدخل الكوكيز في تبويب الربط لتنفيذ التحكم في إعدادات الغرفة.',
      settings: { ...session.settings },
      attempts: [],
    };
  }

  const roomId = session.room?.roomId;
  if (!roomId) {
    return {
      ok: false,
      action,
      appliedOnTikTok: false,
      isDemo: false,
      message:
        'لا يوجد رقم غرفة بث نشطة (Room ID). تأكد أن البث شغال على Restream واضغط مزامنة أو أدخل رقم الغرفة.',
      settings: { ...session.settings },
      attempts: [],
    };
  }

  const authSyncedAt = session.room?.roomAuth?.syncedAt
    ? Date.parse(session.room.roomAuth.syncedAt)
    : 0;
  if (!session.room?.roomAuth || !authSyncedAt || Date.now() - authSyncedAt > 5000) {
    await syncRoomAuthSnapshot(session).catch(() => undefined);
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const attempts: DispatchAttemptTrace[] = [];
  let lastPrompt = '';
  let lastStatusCode: number | null = null;
  let firstRequiredFailurePrompt = '';
  let firstRequiredFailureCode: number | null = null;
  let requiredSuccesses = 0;
  let totalRequiredGroups = 0;
  let anySuccess = false;

  const shouldRunCustomMapping =
    customMapping &&
    isAllowedTikTokUrl(customMapping.url) &&
    (action === 'fan_club_only' ||
      action === 'sub_only_chat' ||
      action === 'everyone' ||
      action === 'custom_command');

  if (shouldRunCustomMapping && customMapping) {
    const useOnPayload =
      (action === 'fan_club_only' && Boolean(value)) ||
      (action === 'sub_only_chat' && Boolean(value)) ||
      (action === 'custom_command' && Boolean(value));
    const rawTemplate = useOnPayload
      ? customMapping.payloadOn
      : customMapping.payloadOff;
    const interpolated = rawTemplate
      .replace(/\{\{room_id\}\}/g, roomId)
      .replace(/\{\{enabled\}\}/g, useOnPayload ? 'true' : 'false')
      .replace(/\{\{enabled_int\}\}/g, useOnPayload ? '1' : '0')
      .replace(/\{\{value\}\}/g, String(value));
    try {
      const parsedBody = JSON.parse(interpolated || '{}');
      totalRequiredGroups = 1;
      const res = await executeCandidateRequest(
        {
          url: customMapping.url,
          method: customMapping.method,
          contentType: customMapping.contentType,
          body: parsedBody,
          payloadSummary: `custom (${Object.keys(parsedBody).slice(0, 4).join(', ')})`,
        },
        session.cookies,
        csrfToken,
      );
      attempts.push(res.attempt);
      lastPrompt = res.prompt;
      lastStatusCode = res.statusCode;
      if (res.attempt.succeeded) {
        anySuccess = true;
        requiredSuccesses = 1;
      } else if (!firstRequiredFailurePrompt) {
        firstRequiredFailurePrompt = res.prompt;
        firstRequiredFailureCode = res.statusCode;
      }
    } catch {
      return {
        ok: false,
        action,
        appliedOnTikTok: false,
        isDemo: false,
        message: 'صيغة JSON في قالب الحزمة المخصصة غير صالحة.',
        settings: { ...session.settings },
        attempts: [],
      };
    }
  }

  const groups = buildStepGroupsForAction(hosts, roomId, action, value, {
    roomAuth: session.room?.roomAuth,
    settings: session.settings,
  });
  totalRequiredGroups += groups.filter((g) => g.required).length;

  let requiredFailed = false;
  for (const group of groups) {
    if (requiredFailed) break;

    let groupSucceeded = false;
    let groupLastPrompt = '';
    let groupLastCode: number | null = null;

    for (const req of group.candidates) {
      if (!isAllowedTikTokUrl(req.url)) continue;
      const result = await executeCandidateRequest(req, session.cookies, csrfToken);
      attempts.push(result.attempt);
      lastPrompt = result.prompt;
      lastStatusCode = result.statusCode;
      groupLastPrompt = result.prompt;
      groupLastCode = result.statusCode;

      if (result.attempt.succeeded) {
        if (
          (req.switchTypeMeta === 18 ||
            req.switchTypeMeta === SWITCH_TYPE.LIVE_SUB_ONLY) &&
          session.settings.liveSubOnlyLocked
        ) {
          const verifyAuth = await syncRoomAuthSnapshot(session).catch(() => undefined);
          if (verifyAuth && verifyAuth.liveSubOnly === 1) {
            continue;
          }
        }
        groupSucceeded = true;
        anySuccess = true;
        break;
      }
    }

    if (group.required) {
      if (groupSucceeded) {
        requiredSuccesses++;
      } else {
        requiredFailed = true;
        if (!firstRequiredFailurePrompt) {
          firstRequiredFailurePrompt = groupLastPrompt;
          firstRequiredFailureCode = groupLastCode;
        }
      }
    }
  }

  const appliedOnTikTok =
    !requiredFailed &&
    (totalRequiredGroups > 0 ? requiredSuccesses > 0 && anySuccess : anySuccess);

  if (appliedOnTikTok) {
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  let syncedAuth = await syncRoomAuthSnapshot(session).catch(() => undefined);

  if (syncedAuth?.liveSubOnly === 1 && action !== 'unlock_live_paywall') {
    recordSmartLog(session, {
      rule: 'paywall_guard',
      nickname: 'الدرع التلقائي',
      uniqueId: 'paywall_guard',
      reason: 'تم رصد قفل مشاهدة مدفوع (live_sub_only=1)',
      actionTaken: 'تم إطلاق أوامر الفتح المجاني تلقائياً',
    });
    const rescueGroups = buildStepGroupsForAction(
      hosts,
      roomId,
      'unlock_live_paywall',
      true,
    );
    for (const group of rescueGroups) {
      for (const req of group.candidates) {
        if (!isAllowedTikTokUrl(req.url)) continue;
        const rescueRes = await executeCandidateRequest(
          req,
          session.cookies,
          csrfToken,
        );
        attempts.push(rescueRes.attempt);
        if (rescueRes.attempt.succeeded) break;
      }
    }
    syncedAuth = await syncRoomAuthSnapshot(session).catch(() => undefined);
  }

  if (appliedOnTikTok) {
    if (syncedAuth) {
      applyRoomAuthToSettings(session, syncedAuth);
    }
    if (syncedAuth?.liveSubOnly !== 1) {
      updateLocalSettings();
    }

    const stillPaywalled = syncedAuth?.liveSubOnly === 1;
    const successMsg = stillPaywalled
      ? 'تنبيه أمان: حاول النظام إغلاق قفل المشاهدة المدفوع لكن تيك توك لا يزال يظهر live_sub_only=1. اضغط «إلغاء قفل مشاهدة البث».'
      : action === 'everyone' ||
          action === 'unlock_live_paywall' ||
          ((action === 'fan_club_only' || action === 'sub_only_chat') && !Boolean(value))
        ? 'تم فتح التعليقات للجميع مع إبقاء مشاهدة البث مجانية للجميع!'
        : action === 'sub_only_chat'
          ? 'تم قصر التعليقات على المشتركين بفلوس فقط (ومشاهدة البث مجانية للجميع)!'
          : action === 'fan_club_only'
            ? 'تم قصر التعليقات على أعضاء نادي المعجبين بنجاح!'
            : 'تم تطبيق الإعداد بنجاح على بثك المباشر في تيك توك!';

    return {
      ok: !stillPaywalled,
      action,
      appliedOnTikTok: !stillPaywalled,
      isDemo: false,
      message: successMsg,
      settings: { ...session.settings },
      roomAuth: syncedAuth,
      attempts,
    };
  }

  const effectivePrompt = firstRequiredFailurePrompt || lastPrompt;
  const effectiveStatusCode =
    firstRequiredFailureCode !== null ? firstRequiredFailureCode : lastStatusCode;

  const isCooldown =
    /60\s*second/i.test(effectivePrompt) ||
    effectiveStatusCode === 4003109 ||
    effectiveStatusCode === 4003036;

  const friendlyReason =
    effectiveStatusCode === 20003
      ? 'جلسة تيك توك غير مسجلة الدخول أو منتهية (code: 20003). استخدم «فحص الكوكيز الذكي» وأعد الاتصال.'
      : isCooldown
        ? 'تيك توك يفرض مهلة 60 ثانية بين كل تغيير لوضع تعليقات المشتركين. انتظر دقيقة وجرب مجدداً.'
        : effectivePrompt
          ? `رد تيك توك: ${effectivePrompt}${effectiveStatusCode !== null ? ` (code: ${effectiveStatusCode})` : ''}. راجع سجل الرد في الإعدادات.`
          : 'تعذر تطبيق التغيير على تيك توك. تأكد أن الكوكيز محدثة وأن البث نشط.';

  return {
    ok: false,
    action,
    appliedOnTikTok: false,
    isDemo: false,
    message: friendlyReason,
    settings: { ...session.settings },
    roomAuth: syncedAuth,
    attempts,
  };
}

async function resolveTargetUser(
  session: BridgeSession,
  params: { userId?: string; secUserId?: string; uniqueId?: string; nickname?: string },
): Promise<{ userId: string; secUserId?: string; uniqueId?: string; nickname: string } | null> {
  const cleanHandle = (params.uniqueId || '').replace(/^@/, '').trim();
  const cleanUid = (params.userId || '').trim();

  if (cleanUid && !/^\d{1,25}$/.test(cleanUid) && !session.isDemo) {
    return null;
  }
  if (cleanHandle && !/^[a-zA-Z0-9._]{1,32}$/.test(cleanHandle)) {
    return null;
  }

  const fromHistory = [...session.chatHistory]
    .reverse()
    .find(
      (item) =>
        (cleanUid && item.userId === cleanUid) ||
        (cleanHandle &&
          item.uniqueId.toLowerCase() === cleanHandle.toLowerCase()),
    );

  if (fromHistory) {
    return {
      userId: cleanUid || fromHistory.userId,
      secUserId: params.secUserId || fromHistory.secUserId,
      uniqueId: cleanHandle || fromHistory.uniqueId,
      nickname: params.nickname || fromHistory.nickname,
    };
  }

  if (cleanUid) {
    return {
      userId: cleanUid,
      secUserId: params.secUserId,
      uniqueId: cleanHandle || undefined,
      nickname: params.nickname || (cleanHandle ? `@${cleanHandle}` : cleanUid),
    };
  }

  if (!cleanHandle) return null;

  if (session.isDemo) {
    return {
      userId: `manual-${cleanHandle.toLowerCase()}`,
      secUserId: `MS4wLjABAAAA_${cleanHandle.toLowerCase()}`,
      uniqueId: cleanHandle,
      nickname: `@${cleanHandle}`,
    };
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const lookupUrls = [
    `${hosts[0]}/webcast/user/?aid=8311&device_platform=web_pc&unique_id=${encodeURIComponent(cleanHandle)}`,
    `https://www.tiktok.com/api/user/detail/?uniqueId=${encodeURIComponent(cleanHandle)}`,
  ];

  for (const url of lookupUrls) {
    if (!isAllowedTikTokUrl(url)) continue;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': LIVE_STUDIO_UA,
          Cookie: session.cookies.rawHeader,
          Referer: 'https://www.tiktok.com/',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      const u = json?.data || json?.userInfo?.user;
      const resolvedUid = u?.id_str || u?.id || u?.uid;
      if (resolvedUid) {
        return {
          userId: String(resolvedUid),
          secUserId: u?.sec_uid || u?.secUid ? String(u.sec_uid || u.secUid) : undefined,
          uniqueId: String(u?.unique_id || u?.uniqueId || cleanHandle),
          nickname: String(u?.nickname || `@${cleanHandle}`),
        };
      }
    } catch {
      // try next lookup
    }
  }

  return null;
}

export async function moderateUser(
  session: BridgeSession,
  params: {
    action: ModerationActionType;
    userId?: string;
    secUserId?: string;
    uniqueId?: string;
    nickname?: string;
    duration?: MuteDurationSeconds;
    msgId?: string;
    messageText?: string;
  },
): Promise<ModerationResponse> {
  const { action } = params;
  const duration: MuteDurationSeconds =
    params.duration === 5 ||
    params.duration === 30 ||
    params.duration === 60 ||
    params.duration === 300
      ? params.duration
      : 0;

  if (action === 'unpin_comment') {
    if (session.isDemo) {
      session.pinnedMessage = null;
      session.emitter.emit('status', getSessionStatus(session));
      return {
        ok: true,
        action,
        appliedOnTikTok: true,
        isDemo: true,
        message: 'تم إلغاء تثبيت التعليق (محاكاة).',
        pinnedMessage: null,
      };
    }
    if (!session.room?.roomId || !session.cookies.rawHeader) {
      return {
        ok: false,
        action,
        appliedOnTikTok: false,
        isDemo: false,
        message: 'يجب الاتصال بالبث وبكوكيز صالحة لإلغاء التثبيت.',
      };
    }
    const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
    const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
    const unpinBody = {
      room_id: session.room.roomId,
      msg_id: params.msgId || session.pinnedMessage?.msgId || '',
      pin_status: 2,
    };
    const unpinCandidates: CandidateRequest[] = [];
    for (const host of hosts.slice(0, 2)) {
      unpinCandidates.push({
        url: `${host}/webcast/room/pin/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body: unpinBody,
        payloadSummary: 'unpin_comment (livecenter aid=304449)',
      });
      unpinCandidates.push({
        url: `${host}/webcast/room/pin/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body: unpinBody,
        payloadSummary: 'unpin_comment (studio aid=8311)',
      });
    }
    let lastRes: Awaited<ReturnType<typeof executeCandidateRequest>> | null = null;
    for (const req of unpinCandidates) {
      if (!isAllowedTikTokUrl(req.url)) continue;
      lastRes = await executeCandidateRequest(req, session.cookies, csrfToken);
      if (lastRes.attempt.succeeded) break;
    }
    const succeeded = Boolean(lastRes?.attempt.succeeded);
    if (succeeded) {
      session.pinnedMessage = null;
      session.emitter.emit('status', getSessionStatus(session));
    }
    return {
      ok: succeeded,
      action,
      appliedOnTikTok: succeeded,
      isDemo: false,
      message: succeeded
        ? 'تم إلغاء تثبيت التعليق!'
        : `تعذر إلغاء التثبيت: ${lastRes?.prompt || 'تحقق من الصلاحيات'}`,
      pinnedMessage: session.pinnedMessage,
      attempt: lastRes?.attempt,
    };
  }

  const target = await resolveTargetUser(session, params);
  if (!target && action !== 'pin_comment') {
    return {
      ok: false,
      action,
      appliedOnTikTok: false,
      isDemo: session.isDemo,
      message: 'تعذر العثور على الحساب المطلوب. تأكد من صحة اسم المستخدم أو اضغط على اسمه في الشات مباشرة.',
    };
  }

  if (session.isDemo) {
    const labelName = target?.nickname || params.nickname || 'المشاهد';
    if (action === 'mute' && target) {
      session.demoMutedUsers.set(target.userId, {
        userId: target.userId,
        secUserId: target.secUserId,
        uniqueId: target.uniqueId,
        nickname: labelName,
        durationSeconds: duration,
        type: 'mute',
      });
    } else if (action === 'unmute' && target) {
      session.demoMutedUsers.delete(target.userId);
    } else if (action === 'kick' && target) {
      session.demoKickedUsers.set(target.userId, {
        userId: target.userId,
        secUserId: target.secUserId,
        uniqueId: target.uniqueId,
        nickname: labelName,
        type: 'kick',
      });
    } else if (action === 'unkick' && target) {
      session.demoKickedUsers.delete(target.userId);
    } else if (action === 'set_admin' && target) {
      session.demoModerators.set(target.userId, {
        userId: target.userId,
        secUserId: target.secUserId,
        uniqueId: target.uniqueId,
        nickname: labelName,
        isModerator: true,
        type: 'admin',
      });
    } else if (action === 'unset_admin' && target) {
      session.demoModerators.delete(target.userId);
    } else if (action === 'pin_comment') {
      session.pinnedMessage = {
        id: `pin-${Date.now()}`,
        msgId: params.msgId,
        userId: target?.userId,
        uniqueId: target?.uniqueId,
        nickname: labelName,
        message: (params.messageText || '').slice(0, 180),
        pinnedAt: new Date().toISOString(),
      };
      session.emitter.emit('status', getSessionStatus(session));
    }

    const msgMap: Record<Exclude<ModerationActionType, 'unpin_comment'>, string> = {
      mute:
        duration > 0
          ? `تم كتم ${labelName} لمدة ${duration >= 60 ? `${duration / 60} دقيقة` : `${duration} ثانية`} (محاكاة).`
          : `تم كتم ${labelName} طوال البث (محاكاة).`,
      unmute: `تم فك الكتم عن ${labelName} (محاكاة).`,
      kick: `تم طرد وحظر ${labelName} من البث (محاكاة).`,
      unkick: `تم إلغاء حظر ${labelName} (محاكاة).`,
      set_admin: `تم تعيين ${labelName} مشرفاً للبث (محاكاة).`,
      unset_admin: `تم إزالة الإشراف عن ${labelName} (محاكاة).`,
      pin_comment: `تم تثبيت تعليق ${labelName} أعلى الشات (محاكاة).`,
    };

    pushChatItem(session, {
      id: `sys-${Date.now()}`,
      type: 'system',
      userId: 'system',
      uniqueId: 'moderator',
      nickname: 'إدارة الشات',
      message: msgMap[action],
      isFanClub: false,
      timestamp: new Date().toISOString(),
    });

    return {
      ok: true,
      action,
      appliedOnTikTok: true,
      isDemo: true,
      message: msgMap[action],
      pinnedMessage: session.pinnedMessage,
    };
  }

  if (!session.cookies.rawHeader || !session.cookies.sessionId) {
    return {
      ok: false,
      action,
      appliedOnTikTok: false,
      isDemo: false,
      message: 'لا توجد كوكيز جلسة نشطة لتنفيذ إجراءات الإدارة.',
    };
  }
  const roomId = session.room?.roomId;
  if (!roomId) {
    return {
      ok: false,
      action,
      appliedOnTikTok: false,
      isDemo: false,
      message: 'لا توجد غرفة بث نشطة (Room ID).',
    };
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const candidates: CandidateRequest[] = [];

  if (action === 'mute' && target) {
    const body: Record<string, string | number | boolean> = {
      room_id: roomId,
      user_id: target.userId,
      silence_type: duration > 0 ? 1 : 0,
      duration,
    };
    if (target.secUserId) body.sec_user_id = target.secUserId;
    for (const host of hosts.slice(0, 2)) {
      candidates.push({
        url: `${host}/webcast/room/silence/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body,
        payloadSummary: `silence (livecenter) user=${target.userId}, duration=${duration}`,
      });
      candidates.push({
        url: `${host}/webcast/room/silence/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body,
        payloadSummary: `silence (studio) user=${target.userId}, duration=${duration}`,
      });
    }
  } else if (action === 'unmute' && target) {
    const body: Record<string, string | number | boolean> = {
      room_id: roomId,
      user_id: target.userId,
    };
    if (target.secUserId) body.sec_user_id = target.secUserId;
    for (const host of hosts.slice(0, 2)) {
      candidates.push({
        url: `${host}/webcast/room/unsilence/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body,
        payloadSummary: `unsilence (livecenter) user=${target.userId}`,
      });
      candidates.push({
        url: `${host}/webcast/room/unsilence/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body,
        payloadSummary: `unsilence (studio) user=${target.userId}`,
      });
    }
  } else if (action === 'kick' && target) {
    const body: Record<string, string | number | boolean> = {
      room_id: roomId,
      kick_uid: target.userId,
    };
    if (target.secUserId) {
      body.sec_kick_uid = target.secUserId;
      body.sec_kick_id = target.secUserId;
    }
    for (const host of hosts.slice(0, 2)) {
      candidates.push({
        url: `${host}/webcast/room/kick/user/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body,
        payloadSummary: `kick (livecenter) kick_uid=${target.userId}`,
      });
      candidates.push({
        url: `${host}/webcast/room/kick/user/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body,
        payloadSummary: `kick (studio) kick_uid=${target.userId}`,
      });
    }
  } else if (action === 'unkick' && target) {
    const body: Record<string, string | number | boolean> = {
      room_id: roomId,
      kick_uid: target.userId,
    };
    if (target.secUserId) {
      body.sec_kick_uid = target.secUserId;
      body.sec_kick_id = target.secUserId;
    }
    for (const host of hosts.slice(0, 2)) {
      candidates.push({
        url: `${host}/webcast/room/unkick/user/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body,
        payloadSummary: `unkick (livecenter) kick_uid=${target.userId}`,
      });
      candidates.push({
        url: `${host}/webcast/room/unkick/user/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body,
        payloadSummary: `unkick (studio) kick_uid=${target.userId}`,
      });
    }
  } else if ((action === 'set_admin' || action === 'unset_admin') && target) {
    const jsonBody: Record<string, string | number | boolean> = {
      update_type: action === 'set_admin' ? 3 : 2,
      to_user_id: target.userId,
      anchor_id: session.account?.userId || roomId,
    };
    if (target.secUserId) jsonBody.sec_to_user_id = target.secUserId;
    for (const host of hosts.slice(0, 2)) {
      candidates.push({
        url: `${host}/webcast/user/admin/update/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body: jsonBody,
        payloadSummary: `admin (livecenter) update_type=${jsonBody.update_type} user=${target.userId}`,
      });
      candidates.push({
        url: `${host}/webcast/user/admin/update/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body: jsonBody,
        payloadSummary: `admin (studio) update_type=${jsonBody.update_type} user=${target.userId}`,
      });
    }
    candidates.push({
      url: `${hosts[0]}/webcast/user/admin/update/?${STUDIO_QS}`,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      bodyMode: 'form',
      uaMode: 'studio',
      body: {
        update_type: action === 'set_admin' ? 3 : 2,
        admin_type: action === 'set_admin' ? 1 : 2,
        to_user_id: target.userId,
        anchor_id: session.account?.userId || roomId,
        ...(target.secUserId ? { sec_to_user_id: target.secUserId } : {}),
      },
      payloadSummary: `admin form user=${target.userId}`,
    });
  } else if (action === 'pin_comment') {
    const pinBody = {
      room_id: roomId,
      msg_id: params.msgId || '',
      content: (params.messageText || '').slice(0, 180),
      pin_status: 1,
    };
    for (const host of hosts.slice(0, 2)) {
      candidates.push({
        url: `${host}/webcast/room/pin/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body: pinBody,
        payloadSummary: `pin (livecenter) msg_id=${params.msgId || 'text'}`,
      });
      candidates.push({
        url: `${host}/webcast/room/pin/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body: pinBody,
        payloadSummary: `pin (studio) msg_id=${params.msgId || 'text'}`,
      });
    }
  }

  let lastAttempt: DispatchAttemptTrace | undefined;
  let lastPrompt = '';
  let lastStatusCode: number | null = null;
  for (const req of candidates) {
    if (!isAllowedTikTokUrl(req.url)) continue;
    const res = await executeCandidateRequest(req, session.cookies, csrfToken);
    lastAttempt = res.attempt;
    lastPrompt = res.prompt;
    lastStatusCode = res.statusCode;
    if (res.attempt.succeeded) {
      if (action === 'pin_comment') {
        session.pinnedMessage = {
          id: `pin-${Date.now()}`,
          msgId: params.msgId,
          userId: target?.userId,
          uniqueId: target?.uniqueId,
          nickname: target?.nickname || params.nickname || 'مشاهد',
          message: (params.messageText || '').slice(0, 180),
          pinnedAt: new Date().toISOString(),
        };
        session.emitter.emit('status', getSessionStatus(session));
      }

      const name = target?.nickname || params.nickname || 'المستخدم';
      const okLabels: Record<Exclude<ModerationActionType, 'unpin_comment'>, string> = {
        mute: duration > 0 ? `تم كتم ${name} لمدة ${duration} ثانية.` : `تم كتم ${name} طوال البث.`,
        unmute: `تم فك الكتم عن ${name}.`,
        kick: `تم طرد وحظر ${name} من البث.`,
        unkick: `تم إلغاء حظر ${name}.`,
        set_admin: `تم تعيين ${name} مشرفاً للبث.`,
        unset_admin: `تم إزالة الإشراف عن ${name}.`,
        pin_comment: `تم تثبيت تعليق ${name} في البث.`,
      };
      return {
        ok: true,
        action,
        appliedOnTikTok: true,
        isDemo: false,
        message: okLabels[action],
        pinnedMessage: session.pinnedMessage,
        attempt: res.attempt,
      };
    }
  }

  return {
    ok: false,
    action,
    appliedOnTikTok: false,
    isDemo: false,
    message:
      lastStatusCode === 20003
        ? 'انتهت جلسة تسجيل الدخول (20003). حدّث الكوكيز وأعد الاتصال.'
        : `تعذر تنفيذ الإجراء على تيك توك: ${lastPrompt || 'تحقق من الصلاحيات'}${lastStatusCode !== null ? ` (${lastStatusCode})` : ''}`,
    attempt: lastAttempt,
  };
}

function normalizeUserListEntries(
  rawList: any,
  type: ModeratedUserEntry['type'],
): ModeratedUserEntry[] {
  if (!Array.isArray(rawList)) return [];
  const entries: ModeratedUserEntry[] = [];
  for (const item of rawList) {
    const u = item?.user || item?.user_info || item;
    const uid = u?.id_str || u?.id || u?.user_id || u?.uid;
    if (!uid) continue;
    entries.push({
      userId: String(uid),
      secUserId: u?.sec_uid || u?.secUid ? String(u.sec_uid || u.secUid) : undefined,
      uniqueId:
        u?.display_id || u?.unique_id || u?.uniqueId
          ? String(u.display_id || u.unique_id || u.uniqueId)
          : undefined,
      nickname: String(u?.nickname || u?.display_id || u?.unique_id || `User ${uid}`),
      avatarUrl: u?.avatar_thumb?.url_list?.[0] || u?.avatarThumb?.urlList?.[0],
      durationSeconds:
        typeof item?.duration === 'number'
          ? item.duration
          : typeof item?.silence_duration === 'number'
            ? item.silence_duration
            : undefined,
      score: typeof item?.score === 'number' ? item.score : undefined,
      isModerator: type === 'admin' || Boolean(u?.user_attr?.is_admin),
      type,
    });
  }
  return entries;
}

export async function fetchModerationLists(
  session: BridgeSession,
): Promise<ModerationListsResponse> {
  if (session.isDemo) {
    return {
      ok: true,
      mutedUsers: Array.from(session.demoMutedUsers.values()),
      kickedUsers: Array.from(session.demoKickedUsers.values()),
      adminUsers: Array.from(session.demoModerators.values()),
      audienceUsers: session.demoAudience,
      pinnedMessage: session.pinnedMessage,
    };
  }

  if (!session.room?.roomId || !session.cookies.rawHeader) {
    return {
      ok: false,
      mutedUsers: [],
      kickedUsers: [],
      adminUsers: [],
      audienceUsers: [],
      pinnedMessage: session.pinnedMessage,
      error: 'يجب الاتصال بالبث وبكوكيز صالحة لجلب قوائم الغرفة.',
    };
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const roomId = session.room.roomId;
  const anchorId = session.account?.userId || roomId;
  const headers: Record<string, string> = {
    'User-Agent': LIVE_STUDIO_UA,
    Cookie: session.cookies.rawHeader,
    Referer: 'https://livecenter.tiktok.com/',
    Accept: 'application/json',
  };

  let errorMsg: string | undefined;

  const fetchList = async (
    paths: string[],
    type: ModeratedUserEntry['type'],
  ): Promise<ModeratedUserEntry[]> => {
    for (const path of paths) {
      for (const host of hosts.slice(0, 2)) {
        const sep = path.includes('?') ? '&' : '?';
        const url = `${host}${path}${sep}aid=8311&device_platform=web_pc&room_id=${encodeURIComponent(roomId)}&anchor_id=${encodeURIComponent(anchorId)}&count=50&offset=0`;
        if (!isAllowedTikTokUrl(url)) continue;
        try {
          const res = await fetch(url, {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(5500),
          });
          if (!res.ok) continue;
          const json = (await res.json().catch(() => null)) as Record<string, any> | null;
          if (json?.status_code === 0) {
            const d = json.data;
            const rawArr = Array.isArray(d)
              ? d
              : d?.users ||
                d?.ranks ||
                d?.list ||
                d?.silence_list ||
                d?.kick_list ||
                d?.admin_list ||
                d?.items ||
                [];
            return normalizeUserListEntries(rawArr, type);
          }
          if (json?.status_code === 20003) {
            errorMsg = 'جلسة الكوكيز منتهية (20003)';
          }
        } catch {
          // try next
        }
      }
    }
    return [];
  };

  const [mutedUsers, kickedUsers, adminUsers, audienceUsers] = await Promise.all([
    fetchList(['/webcast/room/silence/list/'], 'mute'),
    fetchList(['/webcast/room/kick/list/'], 'kick'),
    fetchList(['/webcast/anchor/admin/list/', '/webcast/user/admin/list/'], 'admin'),
    fetchList(['/webcast/ranklist/online_audience/'], 'audience'),
  ]);

  return {
    ok: !errorMsg,
    mutedUsers,
    kickedUsers,
    adminUsers,
    audienceUsers,
    pinnedMessage: session.pinnedMessage,
    error: errorMsg,
  };
}

export function updateSmartGuardConfig(
  session: BridgeSession,
  patch: Partial<SmartGuardConfig>,
): SmartGuardConfig {
  const next: SmartGuardConfig = {
    ...session.smartGuard,
    ...patch,
    spamMaxMessages: Math.max(2, Math.min(20, Number(patch.spamMaxMessages ?? session.smartGuard.spamMaxMessages))),
    spamWindowSeconds: Math.max(3, Math.min(60, Number(patch.spamWindowSeconds ?? session.smartGuard.spamWindowSeconds))),
    surgeThresholdPer10s: Math.max(5, Math.min(100, Number(patch.surgeThresholdPer10s ?? session.smartGuard.surgeThresholdPer10s))),
    blockedKeywords: Array.isArray(patch.blockedKeywords)
      ? patch.blockedKeywords.map((w) => String(w).trim()).filter(Boolean).slice(0, 60)
      : session.smartGuard.blockedKeywords,
  };
  session.smartGuard = next;
  session.emitter.emit('status', getSessionStatus(session));
  return next;
}

export async function updateStreamTitle(
  session: BridgeSession,
  title: string,
): Promise<{ ok: boolean; message: string; title?: string }> {
  const cleanTitle = title.trim().slice(0, 80);
  if (!cleanTitle) {
    return { ok: false, message: 'عنوان البث لا يمكن أن يكون فارغاً.' };
  }
  if (session.isDemo) {
    if (session.room) session.room.title = cleanTitle;
    session.emitter.emit('status', getSessionStatus(session));
    return { ok: true, message: 'تم تحديث عنوان البث (محاكاة).', title: cleanTitle };
  }
  if (!session.room?.roomId || !session.cookies.rawHeader) {
    return { ok: false, message: 'يجب الاتصال بالبث وبكوكيز صالحة لتغيير العنوان.' };
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const titleBody = {
    room_id: session.room.roomId,
    title: cleanTitle,
  };
  const titleCandidates: CandidateRequest[] = [];
  for (const host of hosts.slice(0, 2)) {
    titleCandidates.push({
      url: `${host}/webcast/anchor/live_info/update/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'web',
      body: titleBody,
      payloadSummary: 'anchor live_info/update title (livecenter aid=304449)',
    });
    titleCandidates.push({
      url: `${host}/webcast/anchor/live_info/update/?aid=8311&device_platform=web_pc`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'studio',
      body: titleBody,
      payloadSummary: 'anchor live_info/update title (studio aid=8311)',
    });
  }
  let lastRes: Awaited<ReturnType<typeof executeCandidateRequest>> | null = null;
  for (const req of titleCandidates) {
    if (!isAllowedTikTokUrl(req.url)) continue;
    lastRes = await executeCandidateRequest(req, session.cookies, csrfToken);
    if (lastRes.attempt.succeeded) {
      session.room.title = cleanTitle;
      session.emitter.emit('status', getSessionStatus(session));
      return { ok: true, message: 'تم تحديث عنوان البث المباشر بنجاح!', title: cleanTitle };
    }
  }
  return {
    ok: false,
    message: `تعذر تحديث العنوان: ${lastRes?.prompt || 'تحقق من الصلاحيات'}`,
  };
}

export async function manageLivePoll(
  session: BridgeSession,
  params:
    | { action: 'start'; question: string; options: string[] }
    | { action: 'end' },
): Promise<{ ok: boolean; message: string; activePoll: LivePollState | null }> {
  if (params.action === 'end') {
    if (session.isDemo) {
      session.activePoll = null;
      session.emitter.emit('status', getSessionStatus(session));
      return { ok: true, message: 'تم إنهاء التصويت (محاكاة).', activePoll: null };
    }
    if (!session.room?.roomId || !session.cookies.rawHeader) {
      return { ok: false, message: 'يجب الاتصال بالبث.', activePoll: session.activePoll };
    }
    const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
    const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
    const endBody = {
      room_id: session.room.roomId,
      poll_id: session.activePoll?.pollId || '',
    };
    const endCandidates: CandidateRequest[] = [];
    for (const host of hosts.slice(0, 2)) {
      endCandidates.push({
        url: `${host}/webcast/room/poll/end/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'web',
        body: endBody,
        payloadSummary: 'poll/end (livecenter aid=304449)',
      });
      endCandidates.push({
        url: `${host}/webcast/room/poll/end/?aid=8311&device_platform=web_pc`,
        method: 'POST',
        contentType: 'application/json',
        bodyMode: 'json',
        uaMode: 'studio',
        body: endBody,
        payloadSummary: 'poll/end (studio aid=8311)',
      });
    }
    let lastRes: Awaited<ReturnType<typeof executeCandidateRequest>> | null = null;
    for (const req of endCandidates) {
      if (!isAllowedTikTokUrl(req.url)) continue;
      lastRes = await executeCandidateRequest(req, session.cookies, csrfToken);
      if (lastRes.attempt.succeeded) break;
    }
    const succeeded = Boolean(lastRes?.attempt.succeeded);
    if (succeeded) {
      session.activePoll = null;
      session.emitter.emit('status', getSessionStatus(session));
    }
    return {
      ok: succeeded,
      message: succeeded
        ? 'تم إنهاء التصويت المباشر.'
        : `تعذر إنهاء التصويت: ${lastRes?.prompt || 'تحقق من الصلاحيات'}`,
      activePoll: session.activePoll,
    };
  }

  const question = params.question.trim().slice(0, 80);
  const opts = params.options.map((o) => o.trim().slice(0, 40)).filter(Boolean).slice(0, 4);
  if (!question || opts.length < 2) {
    return {
      ok: false,
      message: 'أدخل سؤال التصويت وخيارين على الأقل.',
      activePoll: session.activePoll,
    };
  }

  if (session.isDemo) {
    session.activePoll = {
      active: true,
      pollId: `demo-poll-${Date.now()}`,
      question,
      options: opts.map((t, idx) => ({ id: String(idx + 1), text: t, votes: 0 })),
      startedAt: new Date().toISOString(),
    };
    session.emitter.emit('status', getSessionStatus(session));
    return {
      ok: true,
      message: 'تم بدء التصويت المباشر في الشات (محاكاة).',
      activePoll: session.activePoll,
    };
  }

  if (!session.room?.roomId || !session.cookies.rawHeader) {
    return { ok: false, message: 'يجب الاتصال بالبث وبكوكيز صالحة.', activePoll: null };
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const startBody = {
    room_id: session.room.roomId,
    title: question,
    option_list: JSON.stringify(opts.map((text) => ({ option_text: text }))),
    poll_sponsor: 0,
  };
  const startCandidates: CandidateRequest[] = [];
  for (const host of hosts.slice(0, 2)) {
    startCandidates.push({
      url: `${host}/webcast/room/poll/start/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'web',
      body: startBody,
      payloadSummary: 'poll/start (livecenter aid=304449)',
    });
    startCandidates.push({
      url: `${host}/webcast/room/poll/start/?aid=8311&device_platform=web_pc`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'studio',
      body: startBody,
      payloadSummary: 'poll/start (studio aid=8311)',
    });
  }
  let lastRes: Awaited<ReturnType<typeof executeCandidateRequest>> | null = null;
  for (const req of startCandidates) {
    if (!isAllowedTikTokUrl(req.url)) continue;
    lastRes = await executeCandidateRequest(req, session.cookies, csrfToken);
    if (lastRes.attempt.succeeded) {
      session.activePoll = {
        active: true,
        pollId: String(lastRes.rawJson?.data?.poll_id || ''),
        question,
        options: opts.map((t, idx) => ({ id: String(idx + 1), text: t, votes: 0 })),
        startedAt: new Date().toISOString(),
      };
      session.emitter.emit('status', getSessionStatus(session));
      return { ok: true, message: 'تم إطلاق التصويت في بثك المباشر!', activePoll: session.activePoll };
    }
  }
  return {
    ok: false,
    message: `تعذر إطلاق التصويت: ${lastRes?.prompt || 'تحقق من الصلاحيات'}`,
    activePoll: session.activePoll,
  };
}

export async function endLiveEmergency(
  session: BridgeSession,
): Promise<{ ok: boolean; message: string }> {
  if (session.isDemo) {
    if (session.room) session.room.isLive = false;
    session.emitter.emit('status', getSessionStatus(session));
    return { ok: true, message: 'تم إنهاء البث التجريبي (محاكاة).' };
  }
  if (!session.room?.roomId || !session.cookies.rawHeader) {
    return { ok: false, message: 'لا توجد غرفة بث نشطة لإنهائها.' };
  }
  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const encodedRoomId = encodeURIComponent(session.room.roomId);
  const finishCandidates: CandidateRequest[] = [];
  for (const host of hosts.slice(0, 2)) {
    finishCandidates.push({
      url: `${host}/webcast/room/finish_abnormal/?webcast_language=en&aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter&room_id=${encodedRoomId}`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'none',
      uaMode: 'web',
      body: {},
      payloadSummary: 'room/finish_abnormal (livecenter aid=304449, query-only)',
    });
    finishCandidates.push({
      url: `${host}/webcast/room/finish_abnormal/?${STUDIO_QS}&room_id=${encodedRoomId}`,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      bodyMode: 'form',
      uaMode: 'studio',
      body: { room_id: session.room.roomId },
      payloadSummary: 'room/finish_abnormal (studio aid=8311, form)',
    });
  }
  let lastRes: Awaited<ReturnType<typeof executeCandidateRequest>> | null = null;
  for (const req of finishCandidates) {
    if (!isAllowedTikTokUrl(req.url)) continue;
    lastRes = await executeCandidateRequest(req, session.cookies, csrfToken);
    if (lastRes.attempt.succeeded) {
      session.room.isLive = false;
      session.emitter.emit('status', getSessionStatus(session));
      return { ok: true, message: 'تم إغلاق البث المباشر على تيك توك بنجاح.' };
    }
  }
  return { ok: false, message: `تعذر إنهاء البث: ${lastRes?.prompt || 'تحقق من الصلاحيات'}` };
}

export async function syncKeywordRuleToTikTok(
  session: BridgeSession,
  action: 'add' | 'delete',
  word: string,
): Promise<void> {
  if (session.isDemo || !session.room?.roomId || !session.cookies.rawHeader) return;
  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const pathAction = action === 'add' ? 'add' : 'delete';
  const ruleBody = {
    room_id: session.room.roomId,
    content: word,
    rule_type: 1,
  };
  const candidates: CandidateRequest[] = [];
  for (const host of hosts.slice(0, 2)) {
    candidates.push({
      url: `${host}/webcast/room/mute_rule/${pathAction}/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'web',
      body: ruleBody,
      payloadSummary: `mute_rule/${pathAction} (livecenter)`,
    });
    candidates.push({
      url: `${host}/webcast/room/mute_rule/${pathAction}/?aid=8311&device_platform=web_pc`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'studio',
      body: ruleBody,
      payloadSummary: `mute_rule/${pathAction} (studio)`,
    });
  }
  for (const req of candidates) {
    if (!isAllowedTikTokUrl(req.url)) continue;
    const res = await executeCandidateRequest(req, session.cookies, csrfToken).catch(() => null);
    if (res?.attempt.succeeded) break;
  }
}

export async function sendChatAnnouncement(
  session: BridgeSession,
  text: string,
): Promise<{ ok: boolean; message: string }> {
  const cleanText = text.trim().slice(0, 150);
  if (!cleanText) {
    return { ok: false, message: 'الرسالة فارغة.' };
  }

  if (session.isDemo) {
    pushChatItem(session, {
      id: `host-${Date.now()}`,
      type: 'chat',
      userId: session.account?.userId || 'host',
      uniqueId: session.account?.uniqueId || 'host',
      nickname: `${session.account?.nickname || 'المذيع'} (أنت)`,
      message: cleanText,
      isFanClub: true,
      fanClubLevel: 99,
      isModerator: true,
      timestamp: new Date().toISOString(),
    });
    return { ok: true, message: 'تم إرسال الرسالة إلى الشات (محاكاة).' };
  }

  if (!session.room?.roomId || !session.cookies.rawHeader) {
    return { ok: false, message: 'يجب الاتصال بالبث وبكوكيز صالحة لإرسال رسائل.' };
  }

  const hosts = getWebcastBaseHosts(session.cookies.ttTargetIdc);
  const csrfToken = await acquireWebcastCsrfToken(hosts[0], session.cookies);
  const chatBody = {
    room_id: session.room.roomId,
    content: cleanText,
  };
  const chatCandidates: CandidateRequest[] = [];
  for (const host of hosts.slice(0, 2)) {
    chatCandidates.push({
      url: `${host}/webcast/room/chat/?aid=304449&device_platform=web_pc&app_name=tiktok_live_center&channel=livecenter`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'web',
      body: chatBody,
      payloadSummary: 'room/chat (livecenter json)',
    });
    chatCandidates.push({
      url: `${host}/webcast/room/chat/?aid=8311&app_name=tiktok_live_studio&device_platform=win`,
      method: 'POST',
      contentType: 'application/json',
      bodyMode: 'json',
      uaMode: 'studio',
      body: chatBody,
      payloadSummary: 'room/chat (studio json)',
    });
  }

  let lastRes: Awaited<ReturnType<typeof executeCandidateRequest>> | null = null;
  for (const req of chatCandidates) {
    if (!isAllowedTikTokUrl(req.url)) continue;
    lastRes = await executeCandidateRequest(req, session.cookies, csrfToken);
    if (lastRes.attempt.succeeded) {
      return { ok: true, message: 'تم إرسال رسالتك إلى شات البث!' };
    }
  }
  return {
    ok: false,
    message:
      lastRes?.statusCode === 20003
        ? 'جلسة تيك توك منتهية (20003). حدّث الكوكيز وأعد الاتصال.'
        : lastRes?.prompt || 'تعذر إرسال الرسالة للشات.',
  };
}

export function parseCurlToMapping(curlText: string): CustomEndpointMapping | null {
  const cleaned = curlText.trim();
  if (!cleaned) return null;

  const urlMatch = cleaned.match(/['"]?(https:\/\/[^\s'"]+)['"]?/i);
  if (!urlMatch) return null;
  const url = urlMatch[1];
  if (!isAllowedTikTokUrl(url)) return null;

  const isPost =
    /-X\s+POST/i.test(cleaned) ||
    /--data/i.test(cleaned) ||
    /-d\s+/i.test(cleaned);
  const isJson = /application\/json/i.test(cleaned);

  const dataMatch = cleaned.match(/(?:--data-raw|--data|-d)\s+(['"])([\s\S]*?)\1/);
  const rawBody = dataMatch ? dataMatch[2] : '{}';

  let jsonOn = '{}';
  let jsonOff = '{}';
  const buildOffJson = (obj: Record<string, unknown>): string => {
    const offObj: Record<string, unknown> = { ...obj };
    for (const [key, val] of Object.entries(offObj)) {
      if (
        /(status|enable|only|switch_status|switch_value|fansclub)/i.test(key) &&
        (val === 1 || val === '1' || val === true || val === 'true')
      ) {
        offObj[key] = typeof val === 'boolean' ? false : typeof val === 'number' ? 0 : '0';
      }
    }
    return JSON.stringify(offObj, null, 2);
  };

  if (rawBody.trim().startsWith('{')) {
    jsonOn = rawBody.replace(/\b\d{15,22}\b/g, '{{room_id}}');
    try {
      const parsed = JSON.parse(jsonOn) as Record<string, unknown>;
      jsonOn = JSON.stringify(parsed, null, 2);
      jsonOff = buildOffJson(parsed);
    } catch {
      jsonOff = jsonOn;
    }
  } else {
    const params = new URLSearchParams(rawBody);
    const obj: Record<string, string> = {};
    for (const [k, v] of params.entries()) {
      obj[k] = k === 'room_id' ? '{{room_id}}' : v;
    }
    jsonOn = JSON.stringify(obj, null, 2);
    jsonOff = buildOffJson(obj);
  }

  return {
    id: `custom-${Date.now()}`,
    label: 'أمر LIVE Studio مخصص',
    url,
    method: isPost ? 'POST' : 'GET',
    contentType: isJson ? 'application/json' : 'application/x-www-form-urlencoded',
    payloadOn: jsonOn,
    payloadOff: jsonOff,
  };
}
