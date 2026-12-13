import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Play,
  Radio,
  ScanSearch,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { CookieInspectionReport } from '../types/live.ts';

interface CookieConnectViewProps {
  initialUsername: string;
  initialCookie: string;
  initialIdc: string;
  initialRoomId: string;
  rememberLocal: boolean;
  onChangeRememberLocal: (val: boolean) => void;
  onConnect: (payload: {
    username: string;
    cookieInput: string;
    targetIdc: string;
    roomIdOverride: string;
    demoMode: boolean;
  }) => Promise<void>;
  onInspectCookies: (
    cookieInput: string,
    targetIdc?: string,
  ) => Promise<CookieInspectionReport | null>;
  onClearSavedCookies: () => void;
  connecting: boolean;
  errorMsg: string | null;
}

const IDC_OPTIONS = [
  { value: '', label: 'اكتشاف تلقائي من الكوكيز' },
  { value: 'alisg', label: 'الشرق الأوسط / الخليج / آسيا (alisg)' },
  { value: 'useast1a', label: 'أمريكا / عام (useast1a)' },
  { value: 'eu-ttp2', label: 'أوروبا (eu-ttp2)' },
  { value: 'useast2a', label: 'أمريكا الشرقية (useast2a)' },
];

export const CookieConnectView: React.FC<CookieConnectViewProps> = ({
  initialUsername,
  initialCookie,
  initialIdc,
  initialRoomId,
  rememberLocal,
  onChangeRememberLocal,
  onConnect,
  onInspectCookies,
  onClearSavedCookies,
  connecting,
  errorMsg,
}) => {
  const [username, setUsername] = useState(initialUsername);
  const [cookieInput, setCookieInput] = useState(initialCookie);
  const [targetIdc, setTargetIdc] = useState(initialIdc);
  const [roomIdOverride, setRoomIdOverride] = useState(initialRoomId);
  const [showCookieText, setShowCookieText] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [report, setReport] = useState<CookieInspectionReport | null>(null);

  const handleRealConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConnect({
      username,
      cookieInput,
      targetIdc,
      roomIdOverride,
      demoMode: false,
    });
  };

  const handleRunInspector = async () => {
    if (!cookieInput.trim() || inspecting) return;
    setInspecting(true);
    setInspectError(null);
    try {
      const res = await onInspectCookies(cookieInput, targetIdc || undefined);
      if (res) {
        setReport(res);
        // Auto-apply discovered region, account username, and active room ID
        if (res.liveCheck?.bestIdc) {
          setTargetIdc(res.liveCheck.bestIdc);
        } else if (res.extractedTargetIdc) {
          setTargetIdc(res.extractedTargetIdc);
        }
        if (res.liveCheck?.account?.uniqueId) {
          setUsername(res.liveCheck.account.uniqueId);
        }
        if (res.liveCheck?.detectedRoomId) {
          setRoomIdOverride(res.liveCheck.detectedRoomId);
        }
      }
    } catch (err: any) {
      setInspectError(String(err?.message || 'تعذر فحص الكوكيز.'));
    } finally {
      setInspecting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Connection Form */}
      <section className="lg:col-span-7 bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            الربط وفحص الكوكيز الذكي
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            ألصق الكوكيز بأي صيغة لديك (JSON، Cookie-Editor، Netscape، cURL، جدول المتصفح، أو سطر Header) وسيتعرف عليها النظام تلقائياً ويفحص صلاحيتها وخادم حسابك قبل الاتصال.
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-sm text-rose-700 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleRealConnect} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="tiktok-cookies"
                className="text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                كوكيز حساب تيك توك (يقبل كل الصيغ تلقائياً)
              </label>
              <button
                type="button"
                onClick={() => setShowCookieText((v) => !v)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 min-h-[32px] px-2"
              >
                {showCookieText ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" /> إخفاء
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" /> إظهار
                  </>
                )}
              </button>
            </div>
            <textarea
              id="tiktok-cookies"
              rows={4}
              dir="ltr"
              value={cookieInput}
              onChange={(e) => {
                setCookieInput(e.target.value);
                if (report) setReport(null);
              }}
              placeholder="JSON Export / Netscape cookies.txt / cURL / sessionid=..."
              className={`w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500 ${
                showCookieText ? '' : '[-webkit-text-security:disc]'
              }`}
            />

            {/* Smart Cookie Inspector Action Button */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={!cookieInput.trim() || inspecting}
                onClick={handleRunInspector}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-600/15 hover:bg-sky-600/25 border border-sky-500/30 text-sky-600 dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
              >
                <ScanSearch className="w-4 h-4 shrink-0" />
                <span>
                  {inspecting
                    ? 'جاري فحص الصيغة والخوادم...'
                    : 'فحص الكوكيز الذكي وفهم نوعه'}
                </span>
              </button>
              {report && (
                <span className="text-xs font-medium text-emerald-500 inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تم تطبيق الإعدادات المكتشفة</span>
                </span>
              )}
            </div>
          </div>

          {inspectError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-600 dark:text-rose-200">
              {inspectError}
            </div>
          )}

          {/* Smart Cookie Diagnostic Report */}
          {report && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  تقرير الفحص الذكي: {report.detectedFormatLabel}
                </div>
                <div className="font-mono-tabular text-slate-500 dark:text-slate-400">
                  {report.cookieCount} مفتاح ·{' '}
                  {report.liveCheck?.bestIdc || report.extractedTargetIdc || 'alisg'}
                </div>
              </div>

              {/* Critical Keys Checklist */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { label: 'sessionid', ok: report.criticalKeys.sessionid || report.criticalKeys.sessionid_ss },
                  { label: 'sid_tt', ok: report.criticalKeys.sid_tt },
                  { label: 'tt-target-idc', ok: report.criticalKeys.ttTargetIdc },
                  { label: 'ttwid', ok: report.criticalKeys.ttwid },
                  { label: 'msToken', ok: report.criticalKeys.msToken },
                  {
                    label: 'حماية الجلسة (تلقائي)',
                    ok: Boolean(
                      report.criticalKeys.sessionid ||
                        report.criticalKeys.sessionid_ss ||
                        report.criticalKeys.passportCsrf,
                    ),
                  },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="flex items-center gap-1.5 font-mono-tabular"
                  >
                    {k.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span
                      className={
                        k.ok
                          ? 'text-slate-900 dark:text-slate-100 font-medium'
                          : 'text-slate-400'
                      }
                    >
                      {k.label}
                    </span>
                  </div>
                ))}
              </div>

              {/* Live Account & Stream Verification Result */}
              {report.liveCheck && (
                <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span
                      className={`font-semibold ${
                        report.liveCheck.webcastAuthenticated
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-500'
                      }`}
                    >
                      {report.liveCheck.webcastAuthenticated
                        ? 'جلسة التحكم صالحة وموثقة'
                        : 'الجلسة غير مسجلة الدخول على Webcast'}
                    </span>
                    {report.liveCheck.account?.uniqueId && (
                      <span dir="ltr" className="font-mono-tabular text-sky-500 font-semibold">
                        @{report.liveCheck.account.uniqueId}
                      </span>
                    )}
                    {report.liveCheck.isLive && report.liveCheck.detectedRoomId && (
                      <span className="font-mono-tabular text-rose-500 font-semibold">
                        · بث نشط ({report.liveCheck.detectedRoomId})
                      </span>
                    )}
                  </div>
                  {report.earliestExpiry && (
                    <div
                      className={
                        report.isExpiredByTimestamp
                          ? 'text-rose-500 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {report.isExpiredByTimestamp
                        ? 'تنبيه: تاريخ انتهاء إحدى الكوكيز منتهي!'
                        : `أقرب انتهاء صلاحية: ${new Date(report.earliestExpiry).toLocaleDateString('ar-SA')}`}
                    </div>
                  )}
                </div>
              )}

              {/* Recommendations */}
              {report.recommendations.length > 0 && (
                <ul className="space-y-1 pt-2 border-t border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                  {report.recommendations.map((rec, i) => (
                    <li key={i} className="leading-relaxed">
                      • {rec}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="tiktok-username"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                اسم المستخدم @ (اختياري إذا الكوكيز كاملة)
              </label>
              <input
                id="tiktok-username"
                type="text"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@username"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tiktok-idc"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                منطقة الخادم (tt-target-idc)
              </label>
              <select
                id="tiktok-idc"
                value={targetIdc}
                onChange={(e) => setTargetIdc(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                {IDC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="tiktok-room-id"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              رقم غرفة البث Room ID (اختياري — يُجلب تلقائياً عند بدء البث)
            </label>
            <input
              id="tiktok-room-id"
              type="text"
              dir="ltr"
              inputMode="numeric"
              value={roomIdOverride}
              onChange={(e) => setRoomIdOverride(e.target.value)}
              placeholder="مثال: 7448912039481029384"
              className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 text-sm font-mono-tabular text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          {/* Local Browser Storage Preference */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none min-h-[44px]">
              <input
                type="checkbox"
                checked={rememberLocal}
                onChange={(e) => onChangeRememberLocal(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-white/20 text-rose-600 focus:ring-rose-500"
              />
              <span className="text-xs text-slate-600 dark:text-slate-300">
                حفظ الكوكيز على هذا المتصفح فقط لسرعة الفتح لاحقاً
              </span>
            </label>

            {cookieInput && (
              <button
                type="button"
                onClick={() => {
                  setCookieInput('');
                  setReport(null);
                  onClearSavedCookies();
                }}
                className="inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 hover:underline min-h-[40px] px-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح الكوكيز</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              type="submit"
              disabled={connecting || (!cookieInput.trim() && !username.trim())}
              className="min-h-[50px] px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all"
            >
              <Radio className="w-4 h-4 shrink-0" />
              <span>{connecting ? 'جاري الاتصال بالبث...' : 'اتصال بالبث الآن'}</span>
            </button>

            <button
              type="button"
              disabled={connecting}
              onClick={() =>
                onConnect({
                  username: username || 'pro_gamer_sa',
                  cookieInput: '',
                  targetIdc: 'useast1a',
                  roomIdOverride: '',
                  demoMode: true,
                })
              }
              className="min-h-[50px] px-5 py-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 text-slate-900 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
            >
              <Play className="w-4 h-4 shrink-0" />
              <span>تجربة الواجهة (وضع المحاكاة)</span>
            </button>
          </div>
        </form>
      </section>

      {/* Practical Extraction Guide */}
      <aside className="lg:col-span-5 bg-white dark:bg-[#141821] border border-slate-200 dark:border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-500 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              كيف تجيب الكوكيز الصح من الجوال؟
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="lg:hidden text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 min-h-[36px] px-2"
          >
            <HelpCircle className="w-4 h-4" />
            <span>{showGuide ? 'إخفاء' : 'عرض الخطوات'}</span>
          </button>
        </div>

        <div className={`${showGuide ? 'block' : 'hidden'} lg:block space-y-4 text-sm text-slate-600 dark:text-slate-300`}>
          <ol className="space-y-3 list-decimal list-inside leading-relaxed">
            <li>
              من جوالك، افتح متصفح يدعم الإضافات مثل <span className="font-semibold text-slate-900 dark:text-white">Kiwi Browser</span> أو <span className="font-semibold text-slate-900 dark:text-white">Lemur Browser</span> وسجّل دخولك في <span className="font-semibold text-slate-900 dark:text-white">tiktok.com</span>.
            </li>
            <li>
              ثبّت إضافة <span className="font-semibold text-slate-900 dark:text-white">Cookie-Editor</span> داخل المتصفح.
            </li>
            <li>
              افتح الإضافة على صفحة <span className="font-semibold text-slate-900 dark:text-white">livecenter.tiktok.com</span> أو <span className="font-semibold text-slate-900 dark:text-white">tiktok.com</span> واضغط <span className="font-semibold text-slate-900 dark:text-white">Export → JSON</span> أو Header String.
            </li>
            <li>
              ألصق الناتج هنا واضغط <span className="font-semibold text-sky-500">«فحص الكوكيز الذكي»</span> للتأكد فوراً من نوعه وصلاحيته وحسابك قبل الاتصال.
            </li>
          </ol>

          <div className="pt-3 border-t border-slate-100 dark:border-white/10 space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                لا يتم تخزين كوكيزك في أي قاعدة بيانات؛ تُستخدم فقط في الذاكرة المؤقتة طوال جلستك الحالية وتُمسح فوراً عند قطع الاتصال.
              </span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
