import { useEffect, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { BRAND_MARK_IMAGE } from '../data/nakondePlaces';
import { usePWAInstall } from '../hooks/usePWAInstall';

const DISMISS_STORAGE_KEY = 'bexpress_android_install_dismissed_at';
const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;

export function AndroidInstallBanner() {
  const { isPhone, isAndroid, isIOS, isAndroidWebView, isInstallable, isInstalled, install } =
    usePWAInstall();
  const [visible, setVisible] = useState(false);
  const [showManualSteps, setShowManualSteps] = useState(false);

  useEffect(() => {
    // Strictly show ONLY on mobile phones — NEVER on desktop or laptop browsers
    if (isInstalled || !isPhone) {
      setVisible(false);
      return;
    }
    try {
      const dismissedRaw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
      if (dismissedRaw && Date.now() - Number(dismissedRaw) < DISMISS_TTL_MS) {
        return;
      }
    } catch {
      // Ignore storage errors inside restricted WebViews
    }
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [isPhone, isInstalled]);

  if (!visible || isInstalled || !isPhone) {
    return null;
  }

  const handleDismiss = () => {
    setVisible(false);
    setShowManualSteps(false);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstallAction = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setVisible(false);
      }
      return;
    }
    setShowManualSteps(true);
  };

  const currentUrl =
    typeof window !== 'undefined' ? window.location.href : 'https://bexpressnakonde.com/';

  const isIOSPhone = isIOS && !isAndroid;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bexpress-android-install-title"
      onClick={handleDismiss}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Classic Brand Header */}
        <div className="bg-slate-950 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-white p-1.5 shrink-0 flex items-center justify-center shadow-sm">
              <img
                src={BRAND_MARK_IMAGE}
                alt="B-Express Phone App"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                <Smartphone className="w-3 h-3" />
                <span>
                  {isIOSPhone
                    ? 'Mobile App · Direct Web Link'
                    : 'Android App · Direct WebAPK Install'}
                </span>
              </div>
              <h3
                id="bexpress-android-install-title"
                className="text-base font-extrabold text-white leading-tight truncate"
              >
                {isIOSPhone ? 'Install B-Express Phone App' : 'Install B-Express Android App'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close install popup"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {!showManualSteps ? (
            <>
              <p className="text-xs text-slate-600 leading-relaxed">
                Install the official <strong>B-Express Nakonde</strong> mobile app directly on your{' '}
                {isIOSPhone ? 'phone' : 'Android phone'}. Once added, tapping the app icon opens
                straight to the live website full-screen with no login issues.
              </p>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Direct-linked to live bexpressnakonde.com</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Opens full-screen like an installed phone app</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {isIOSPhone
                      ? 'No Play Store or App Store download needed'
                      : 'Android WebAPK app — stays signed in smoothly'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleInstallAction()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isIOSPhone ? 'Install Phone App Now' : 'Install Android App Now'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                  Continue in Browser
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h4 className="text-sm font-extrabold text-slate-950">
                  {isIOSPhone ? 'Quick 2-Step iPhone Install' : 'Quick 2-Step Android Install'}
                </h4>
                <p className="text-xs text-slate-500">
                  {isIOSPhone
                    ? 'Add B-Express straight to your phone home screen:'
                    : 'Your Android phone installs B-Express directly as a native WebAPK app:'}
                </p>
              </div>

              {isIOSPhone ? (
                <ol className="text-xs text-slate-700 leading-relaxed space-y-2.5 list-decimal pl-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <li>
                    Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                  </li>
                  <li>
                    Scroll down and select <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong>Add</strong> — tapping the B-Express icon opens directly to the
                    live site full-screen.
                  </li>
                </ol>
              ) : (
                <ol className="text-xs text-slate-700 leading-relaxed space-y-2.5 list-decimal pl-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <li>
                    Make sure <strong>bexpressnakonde.com</strong> is open in{' '}
                    <strong>Google Chrome</strong>.
                  </li>
                  <li>
                    Tap the <strong>⋮</strong> menu at the top right and select{' '}
                    <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
                  </li>
                  <li>
                    Tap <strong>Install</strong>. Opening the B-Express icon launches the live site
                    full-screen directly with your login preserved.
                  </li>
                </ol>
              )}

              {isAndroidWebView && (
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in Chrome to Install</span>
                </a>
              )}

              <button
                type="button"
                onClick={handleDismiss}
                className="w-full min-h-[42px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold transition-colors"
              >
                Got It
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
