export type CommentMode = 'everyone' | 'fan_club_only' | 'sub_only_chat' | 'paused';

export interface RoomAuthSnapshot {
  chat: boolean;
  chatL2: boolean;
  chatSubOnly: boolean;
  gift: boolean;
  liveSubOnly?: number;
  fansClubMsgStyle?: number;
  syncedAt: string;
}

export interface RoomSettingsState {
  commentMode: CommentMode;
  fanClubOnly: boolean;
  subOnlyChat: boolean;
  liveSubOnlyLocked: boolean;
  chatPaused: boolean;
  slowModeSeconds: number;
  giftsEnabled: boolean;
  lastUpdatedAt: string | null;
}

export interface AccountProfile {
  userId: string;
  uniqueId: string;
  nickname: string;
  avatarUrl?: string;
}

export interface PinnedCommentInfo {
  id: string;
  msgId?: string;
  userId?: string;
  uniqueId?: string;
  nickname: string;
  message: string;
  pinnedAt: string;
}

export interface StreamMediaUrls {
  hlsUrl?: string;
  flvUrl?: string;
  coverUrl?: string;
  qualities?: Record<string, string>;
}

export interface LiveRoomSummary {
  roomId: string;
  title: string;
  viewerCount: number;
  likeCount: number;
  isLive: boolean;
  streamSourceHint: 'restream_rtmp' | 'live_studio' | 'mobile' | 'unknown';
  startedAt?: string;
  roomAuth?: RoomAuthSnapshot;
  streamUrls?: StreamMediaUrls;
}

export interface LiveChatItem {
  id: string;
  msgId?: string;
  type: 'chat' | 'gift' | 'member' | 'system';
  userId: string;
  secUserId?: string;
  uniqueId: string;
  nickname: string;
  avatarUrl?: string;
  message: string;
  isFanClub: boolean;
  fanClubLevel?: number;
  fanClubName?: string;
  isSubscriber?: boolean;
  isModerator?: boolean;
  giftName?: string;
  giftCount?: number;
  diamondCount?: number;
  timestamp: string;
}

export interface DispatchAttemptTrace {
  endpoint: string;
  method: string;
  payloadSummary?: string;
  httpStatus: number | null;
  tiktokStatusCode: number | null;
  promptMessage: string;
  succeeded: boolean;
  durationMs: number;
}

export interface ControlResponse {
  ok: boolean;
  action: ControlActionType;
  appliedOnTikTok: boolean;
  isDemo: boolean;
  message: string;
  settings: RoomSettingsState;
  roomAuth?: RoomAuthSnapshot;
  attempts: DispatchAttemptTrace[];
}

export type ControlActionType =
  | 'everyone'
  | 'unlock_live_paywall'
  | 'fan_club_only'
  | 'sub_only_chat'
  | 'chat_paused'
  | 'slow_mode'
  | 'gifts_enabled'
  | 'custom_command';

export type MuteDurationSeconds = 0 | 5 | 30 | 60 | 300;

export type ModerationActionType =
  | 'mute'
  | 'unmute'
  | 'kick'
  | 'unkick'
  | 'set_admin'
  | 'unset_admin'
  | 'pin_comment'
  | 'unpin_comment';

export interface ModeratedUserEntry {
  userId: string;
  secUserId?: string;
  uniqueId?: string;
  nickname: string;
  avatarUrl?: string;
  durationSeconds?: number;
  score?: number;
  isModerator?: boolean;
  type: 'mute' | 'kick' | 'admin' | 'audience';
}

export interface ModerationResponse {
  ok: boolean;
  action: ModerationActionType;
  appliedOnTikTok: boolean;
  isDemo: boolean;
  message: string;
  pinnedMessage?: PinnedCommentInfo | null;
  attempt?: DispatchAttemptTrace;
}

export interface ModerationListsResponse {
  ok: boolean;
  mutedUsers: ModeratedUserEntry[];
  kickedUsers: ModeratedUserEntry[];
  adminUsers: ModeratedUserEntry[];
  audienceUsers: ModeratedUserEntry[];
  pinnedMessage?: PinnedCommentInfo | null;
  error?: string;
}

export interface CookieInspectionReport {
  detectedFormat:
    | 'json_array'
    | 'json_object'
    | 'netscape_txt'
    | 'devtools_table'
    | 'curl_or_http'
    | 'raw_header'
    | 'bare_sessionid'
    | 'empty';
  detectedFormatLabel: string;
  cookieCount: number;
  cookieKeys: string[];
  criticalKeys: {
    sessionid: boolean;
    sessionid_ss: boolean;
    sid_tt: boolean;
    uid_tt: boolean;
    ttTargetIdc: boolean;
    ttwid: boolean;
    msToken: boolean;
    passportCsrf: boolean;
    odinTt: boolean;
  };
  extractedTargetIdc: string;
  earliestExpiry?: string | null;
  isExpiredByTimestamp?: boolean;
  liveCheck?: {
    checked: boolean;
    passportAuthenticated: boolean;
    webcastAuthenticated: boolean;
    bestIdc: string;
    account: AccountProfile | null;
    isLive: boolean;
    detectedRoomId?: string;
    detectedTitle?: string;
    diagnostics: string[];
  };
  recommendations: string[];
}

export interface SmartGuardConfig {
  enabled: boolean;
  autoPaywallUnlock: boolean;
  antiSpamEnabled: boolean;
  spamMaxMessages: number;
  spamWindowSeconds: number;
  antiLinkEnabled: boolean;
  keywordFilterEnabled: boolean;
  blockedKeywords: string[];
  autoAction: 'mute_60' | 'mute_300' | 'mute_live' | 'kick';
  exemptSupporters: boolean;
  autoSlowModeOnSurge: boolean;
  surgeThresholdPer10s: number;
}

export interface SmartGuardEventLog {
  id: string;
  rule: 'anti_spam' | 'anti_link' | 'keyword' | 'auto_slow' | 'paywall_guard';
  nickname: string;
  uniqueId: string;
  reason: string;
  actionTaken: string;
  timestamp: string;
}

export interface LivePollState {
  active: boolean;
  pollId?: string;
  question: string;
  options: Array<{ id: string; text: string; votes: number }>;
  startedAt?: string;
}

export interface SessionAnalytics {
  totalMessages: number;
  totalGifts: number;
  totalDiamonds: number;
  uniqueChatters: number;
  peakViewers: number;
  messagesPerMinute: number;
  topSupporter?: { nickname: string; uniqueId: string; diamonds: number } | null;
}

export interface CustomEndpointMapping {
  id: string;
  label: string;
  url: string;
  method: 'POST' | 'GET';
  contentType: 'application/json' | 'application/x-www-form-urlencoded';
  payloadOn: string;
  payloadOff: string;
}

export interface SessionStatusResponse {
  connected: boolean;
  isDemo: boolean;
  account: AccountProfile | null;
  room: LiveRoomSummary | null;
  settings: RoomSettingsState;
  pinnedMessage?: PinnedCommentInfo | null;
  smartGuard: SmartGuardConfig;
  smartLogs: SmartGuardEventLog[];
  activePoll: LivePollState | null;
  analytics: SessionAnalytics;
  cookieSummary: {
    hasSessionId: boolean;
    hasTargetIdc: boolean;
    targetIdc: string;
    hasTtwid: boolean;
    cookieCount: number;
    detectedFormatLabel?: string;
    liveStudioAuthenticated: boolean;
    authStatusMessage: string;
  };
  liveConnectorActive: boolean;
  warning?: string;
}
