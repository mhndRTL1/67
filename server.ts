import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  connectLiveChatForSession,
  createLiveSession,
  deleteSession,
  dispatchRoomControl,
  endLiveEmergency,
  fetchModerationLists,
  getSession,
  getSessionStatus,
  inspectCookiesDeep,
  isAllowedTikTokMediaUrl,
  manageLivePoll,
  moderateUser,
  parseCurlToMapping,
  sendChatAnnouncement,
  syncKeywordRuleToTikTok,
  syncRoomAuthSnapshot,
  updateSmartGuardConfig,
  updateStreamTitle,
} from './server/tiktokBridge.ts';
import type {
  ControlActionType,
  CustomEndpointMapping,
  ModerationActionType,
  MuteDurationSeconds,
  SmartGuardConfig,
} from './src/types/live.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function rewriteHlsPlaylist(playlistText: string, baseUrl: string): string {
  const toProxyUrl = (rawRef: string): string => {
    try {
      const resolved = new URL(rawRef.trim(), baseUrl).toString();
      if (!isAllowedTikTokMediaUrl(resolved)) return rawRef;
      return `/api/tiktok/stream/hls?u=${encodeURIComponent(resolved)}`;
    } catch {
      return rawRef;
    }
  };

  return playlistText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." inside #EXT-X-MAP, #EXT-X-KEY, #EXT-X-MEDIA, etc.
        return line.replace(/URI="([^"]+)"/gi, (_m, uri) => {
          return `URI="${toProxyUrl(uri)}"`;
        });
      }
      return toProxyUrl(trimmed);
    })
    .join('\n');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/tiktok/inspect-cookies', async (req: Request, res: Response) => {
    try {
      const { cookieInput, targetIdc } = (req.body || {}) as {
        cookieInput?: string;
        targetIdc?: string;
      };
      if (typeof cookieInput !== 'string' || !cookieInput.trim()) {
        res.status(400).json({ error: 'ألصق الكوكيز أو نص الجلسة أولاً للفحص.' });
        return;
      }
      if (cookieInput.length > 131072) {
        res.status(400).json({ error: 'حجم نص الكوكيز كبير جداً.' });
        return;
      }
      const report = await inspectCookiesDeep(
        cookieInput,
        typeof targetIdc === 'string' ? targetIdc.trim().slice(0, 32) : undefined,
      );
      res.json({ ok: true, report });
    } catch (err: any) {
      res.status(500).json({
        error: String(err?.message || 'تعذر فحص الكوكيز.'),
      });
    }
  });

  app.post('/api/tiktok/connect', async (req: Request, res: Response) => {
    try {
      const { username, cookieInput, targetIdc, roomIdOverride, demoMode } =
        (req.body || {}) as {
          username?: string;
          cookieInput?: string;
          targetIdc?: string;
          roomIdOverride?: string;
          demoMode?: boolean;
        };

      const { token, status } = await createLiveSession({
        username: typeof username === 'string' ? username : undefined,
        cookieInput: typeof cookieInput === 'string' ? cookieInput : undefined,
        targetIdc: typeof targetIdc === 'string' ? targetIdc : undefined,
        roomIdOverride:
          typeof roomIdOverride === 'string' ? roomIdOverride : undefined,
        demoMode: Boolean(demoMode),
      });

      const session = getSession(token);
      res.json({
        token,
        status,
        chatHistory: session?.chatHistory || [],
      });
    } catch (err: any) {
      res.status(400).json({
        error: String(err?.message || 'تعذر بدء جلسة الربط مع تيك توك.'),
      });
    }
  });

  app.get('/api/tiktok/status', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'الجلسة غير موجودة أو منتهية.' });
      return;
    }
    if (!session.isDemo && !session.liveConnectorActive && session.account?.uniqueId) {
      try {
        await connectLiveChatForSession(session);
      } catch {
        // keep status reporting cleanly
      }
    }
    if (!session.isDemo && session.room?.roomId) {
      await syncRoomAuthSnapshot(session).catch(() => undefined);
    }
    res.json({
      status: getSessionStatus(session),
      chatHistory: session.chatHistory,
    });
  });

  app.get('/api/tiktok/stream/hls', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'الجلسة غير موجودة أو منتهية.' });
      return;
    }

    const requestedUrl =
      typeof req.query.u === 'string' && req.query.u.trim()
        ? req.query.u.trim()
        : session.room?.streamUrls?.hlsUrl || '';

    if (!requestedUrl) {
      res.status(404).json({ error: 'لا يوجد رابط بث HLS متاح لهذه الغرفة حالياً.' });
      return;
    }

    if (!isAllowedTikTokMediaUrl(requestedUrl)) {
      res.status(403).json({
        error: 'نطاق رابط البث غير مصرح به (يُسمح فقط بنطاقات بث تيك توك الموثقة).',
      });
      return;
    }

    try {
      const upstream = await fetch(requestedUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Referer: 'https://www.tiktok.com/',
          Origin: 'https://www.tiktok.com',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(12000),
      });

      if (!isAllowedTikTokMediaUrl(upstream.url || requestedUrl)) {
        res.status(403).json({ error: 'إعادة توجيه إلى نطاق غير مصرح به.' });
        return;
      }

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `تعذر جلب البث (${upstream.status}).` });
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const isPlaylist =
        /mpegurl|m3u8/i.test(contentType) || /\.m3u8(\?|$)/i.test(requestedUrl);

      res.setHeader('Cache-Control', 'no-store');
      if (isPlaylist) {
        const text = await upstream.text();
        const rewritten = rewriteHlsPlaylist(text, upstream.url || requestedUrl);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.send(rewritten);
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType || 'video/mp2t');
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'انتهت مهلة الاتصال بخادم بث الفيديو.' });
    }
  });

  app.get('/api/tiktok/events', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'الجلسة غير موجودة أو منتهية.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent('status', getSessionStatus(session));
    sendEvent('history', session.chatHistory);

    const onChat = (item: unknown) => sendEvent('chat_item', item);
    const onStatus = (status: unknown) => sendEvent('status', status);

    session.emitter.on('chat_item', onChat);
    session.emitter.on('status', onStatus);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      session.emitter.off('chat_item', onChat);
      session.emitter.off('status', onStatus);
    });
  });

  app.post('/api/tiktok/control', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }

    const { action, value, customMapping } = (req.body || {}) as {
      action?: ControlActionType;
      value?: boolean | number;
      customMapping?: CustomEndpointMapping;
    };

    const allowedActions: ControlActionType[] = [
      'everyone',
      'unlock_live_paywall',
      'fan_club_only',
      'sub_only_chat',
      'chat_paused',
      'slow_mode',
      'gifts_enabled',
      'custom_command',
    ];
    if (!action || !allowedActions.includes(action)) {
      res.status(400).json({ error: 'نوع الإجراء غير صالح.' });
      return;
    }

    const result = await dispatchRoomControl(session, {
      action,
      value: value ?? false,
      customMapping,
    });
    res.json(result);
  });

  app.post('/api/tiktok/smart-guard', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }

    const body = (req.body || {}) as Partial<SmartGuardConfig>;
    const allowedAutoActions = ['mute_60', 'mute_300', 'mute_live', 'kick'];
    const patch: Partial<SmartGuardConfig> = {};

    if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
    if (typeof body.autoPaywallUnlock === 'boolean')
      patch.autoPaywallUnlock = body.autoPaywallUnlock;
    if (typeof body.antiSpamEnabled === 'boolean')
      patch.antiSpamEnabled = body.antiSpamEnabled;
    if (typeof body.spamMaxMessages === 'number')
      patch.spamMaxMessages = body.spamMaxMessages;
    if (typeof body.spamWindowSeconds === 'number')
      patch.spamWindowSeconds = body.spamWindowSeconds;
    if (typeof body.antiLinkEnabled === 'boolean')
      patch.antiLinkEnabled = body.antiLinkEnabled;
    if (typeof body.keywordFilterEnabled === 'boolean')
      patch.keywordFilterEnabled = body.keywordFilterEnabled;
    if (Array.isArray(body.blockedKeywords))
      patch.blockedKeywords = body.blockedKeywords;
    if (
      typeof body.autoAction === 'string' &&
      allowedAutoActions.includes(body.autoAction)
    ) {
      patch.autoAction = body.autoAction;
    }
    if (typeof body.exemptSupporters === 'boolean')
      patch.exemptSupporters = body.exemptSupporters;
    if (typeof body.autoSlowModeOnSurge === 'boolean')
      patch.autoSlowModeOnSurge = body.autoSlowModeOnSurge;
    if (typeof body.surgeThresholdPer10s === 'number')
      patch.surgeThresholdPer10s = body.surgeThresholdPer10s;

    const updated = updateSmartGuardConfig(session, patch);
    res.json({
      ok: true,
      smartGuard: updated,
      smartLogs: session.smartLogs,
    });
  });

  app.post('/api/tiktok/keywords', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }

    const { action, word } = (req.body || {}) as {
      action?: 'add' | 'delete';
      word?: string;
    };
    const cleanWord = typeof word === 'string' ? word.trim().slice(0, 40) : '';
    if ((action !== 'add' && action !== 'delete') || !cleanWord) {
      res.status(400).json({ error: 'أدخل كلمة صالحة لإضافتها أو حذفها.' });
      return;
    }

    const existing = session.smartGuard.blockedKeywords;
    const nextWords =
      action === 'add'
        ? Array.from(new Set([...existing, cleanWord])).slice(0, 60)
        : existing.filter((w) => w.toLowerCase() !== cleanWord.toLowerCase());

    const updated = updateSmartGuardConfig(session, { blockedKeywords: nextWords });
    await syncKeywordRuleToTikTok(session, action, cleanWord);

    res.json({
      ok: true,
      blockedKeywords: updated.blockedKeywords,
      message:
        action === 'add'
          ? `تمت إضافة «${cleanWord}» لقائمة الكلمات الممنوعة.`
          : `تم حذف «${cleanWord}» من القائمة.`,
    });
  });

  app.post('/api/tiktok/stream/title', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }
    const { title } = (req.body || {}) as { title?: string };
    const result = await updateStreamTitle(
      session,
      typeof title === 'string' ? title : '',
    );
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/tiktok/poll', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }
    const { action, question, options } = (req.body || {}) as {
      action?: 'start' | 'end';
      question?: string;
      options?: string[];
    };
    if (action !== 'start' && action !== 'end') {
      res.status(400).json({ error: 'إجراء التصويت غير صالح.' });
      return;
    }
    const result = await manageLivePoll(
      session,
      action === 'end'
        ? { action: 'end' }
        : {
            action: 'start',
            question: typeof question === 'string' ? question : '',
            options: Array.isArray(options)
              ? options.filter((o): o is string => typeof o === 'string')
              : [],
          },
    );
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/tiktok/end-live', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }
    const { confirm } = (req.body || {}) as { confirm?: boolean };
    if (confirm !== true) {
      res.status(400).json({ error: 'مطلوب تأكيد صريح لإنهاء البث.' });
      return;
    }
    const result = await endLiveEmergency(session);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/tiktok/moderate', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }

    const body = (req.body || {}) as {
      action?: ModerationActionType;
      userId?: string;
      secUserId?: string;
      uniqueId?: string;
      nickname?: string;
      duration?: number;
      msgId?: string;
      messageText?: string;
    };

    const allowedModActions: ModerationActionType[] = [
      'mute',
      'unmute',
      'kick',
      'unkick',
      'set_admin',
      'unset_admin',
      'pin_comment',
      'unpin_comment',
    ];
    if (!body.action || !allowedModActions.includes(body.action)) {
      res.status(400).json({ error: 'إجراء الإدارة غير صالح.' });
      return;
    }

    const rawDuration = Number(body.duration ?? 0);
    const validDuration: MuteDurationSeconds =
      rawDuration === 5 ||
      rawDuration === 30 ||
      rawDuration === 60 ||
      rawDuration === 300
        ? rawDuration
        : 0;

    const result = await moderateUser(session, {
      action: body.action,
      userId: typeof body.userId === 'string' ? body.userId.trim() : undefined,
      secUserId:
        typeof body.secUserId === 'string' ? body.secUserId.trim() : undefined,
      uniqueId:
        typeof body.uniqueId === 'string' ? body.uniqueId.trim() : undefined,
      nickname:
        typeof body.nickname === 'string'
          ? body.nickname.trim().slice(0, 64)
          : undefined,
      duration: validDuration,
      msgId: typeof body.msgId === 'string' ? body.msgId.trim() : undefined,
      messageText:
        typeof body.messageText === 'string'
          ? body.messageText.trim().slice(0, 180)
          : undefined,
    });
    res.json(result);
  });

  app.get('/api/tiktok/moderation-lists', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }
    const lists = await fetchModerationLists(session);
    res.json(lists);
  });

  app.post('/api/tiktok/chat/send', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }

    const { text } = (req.body || {}) as { text?: string };
    const result = await sendChatAnnouncement(
      session,
      typeof text === 'string' ? text : '',
    );
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/tiktok/parse-curl', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const session = token ? getSession(token) : undefined;
    if (!session) {
      res.status(401).json({ error: 'انتهت الجلسة، أعد الاتصال.' });
      return;
    }
    const { curl } = (req.body || {}) as { curl?: string };
    const mapping = parseCurlToMapping(typeof curl === 'string' ? curl : '');
    if (!mapping) {
      res.status(400).json({
        error:
          'تعذر استخراج رابط TikTok صالح من أمر cURL. تأكد أن الرابط يتبع نطاق tiktok.com أو tiktokv.com.',
      });
      return;
    }
    res.json({ mapping });
  });

  app.post('/api/tiktok/disconnect', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      deleteSession(token);
    }
    res.json({ ok: true });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
