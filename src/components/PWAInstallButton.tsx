import { useState } from 'react';
import { Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isPhone, isIOS, isAndroid, isAndroidWebView, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'android' | null>(null);

  // Strictly show ONLY on mobile phones (never on desktop/laptop browsers)
  if (isInstalled || !isPhone) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS && !isAndroid) {
      setShowGuide('ios');
      return;
    }
    setShowGuide('android');
  };

  const currentUrl =
    typeof window !== 'undefined' ? window.location.href : 'https://bexpressnakonde.com/';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 shadow-xs"
        title="Install B-Express Android / Phone App"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">
          {isAndroid ? 'Install Android App' : 'Install App'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setShowGuide(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5 text-emerald-700" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-950">
                    {showGuide === 'ios'
                      ? 'Install B-Express on iPhone / iPad'
                      : 'Install B-Express on Android'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Direct-linked full-screen app · No extra login steps
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(null)}
                aria-label="Close install instructions"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {showGuide === 'ios' ? (
              <ol className="text-xs text-slate-700 leading-relaxed space-y-1.5 list-decimal pl-4">
                <li>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Select <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> — B-Express opens directly from your Home Screen.
                </li>
              </ol>
            ) : (
              <div className="space-y-3">
                <ol className="text-xs text-slate-700 leading-relaxed space-y-1.5 list-decimal pl-4">
                  <li>
                    Open this page in <strong>Google Chrome</strong> on Android.
                  </li>
                  <li>
                    Tap the top-right <strong>Menu (⋮)</strong> and choose{' '}
                    <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
                  </li>
                  <li>
                    Tap <strong>Install</strong> — the B-Express icon appears on your Android phone
                    and opens directly to the website with your session kept signed in.
                  </li>
                </ol>

                {isAndroidWebView && (
                  <a
                    href={currentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Chrome to Install</span>
                  </a>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(null)}
              className="w-full min-h-[42px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
