// Resilient compatibility helpers for third-party iframes, Android/iOS WebViews,
// phone app converters (WebIntoApp, Median, Flutter/RN WebView, Capacitor, TWA),
// and GitHub Pages deployments.

export interface EmbedContext {
  isInIframe: boolean;
  isWebView: boolean;
  isAndroidWebView: boolean;
  isIOSWebView: boolean;
  isStandalone: boolean;
  isEmbeddedApp: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isPhone: boolean;
  embedParam: boolean;
}

const memoryStorage = new Map<string, string>();

export function detectEmbedContext(): EmbedContext {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isInIframe: false,
      isWebView: false,
      isAndroidWebView: false,
      isIOSWebView: false,
      isStandalone: false,
      isEmbeddedApp: false,
      isIOS: false,
      isAndroid: false,
      isPhone: false,
      embedParam: false,
    };
  }

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    // Cross-origin frame access throws SecurityError — confirms third-party iframe
    isInIframe = true;
  }

  const ua = navigator.userAgent || '';
  const uaLower = ua.toLowerCase();
  const uaDataMobile =
    (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile ===
    true;
  const isIOS = /iphone|ipad|ipod/.test(uaLower);
  const isIOSPhone = /iphone|ipod/.test(uaLower);
  const isAndroid = /android/.test(uaLower);
  const isDesktopOS =
    /windows nt|macintosh|cros|x11/.test(uaLower) && !isAndroid && !isIOS && !uaDataMobile;
  const isMobileScreen =
    typeof window.screen !== 'undefined' &&
    Math.min(window.screen.width, window.screen.height) <= 920;

  // Strictly phones only (all Android phones, iPhones, and other mobile phones — never laptops/desktops)
  const isPhone =
    !isDesktopOS &&
    (uaDataMobile ||
      isIOSPhone ||
      (isAndroid && (/mobile/.test(uaLower) || isMobileScreen)) ||
      /windows phone|iemobile|blackberry|opera mini|mobile/.test(uaLower));

  // Android WebView includes "; wv)" or "Version/x.x Chrome" without regular browser markers
  const isAndroidWebView =
    isAndroid &&
    (/\bwv\b/.test(uaLower) ||
      /version\/\d+\.\d+/.test(uaLower) ||
      /fban|fbav|instagram|line|micromessenger|snapchat|tiktok|whatsapp/.test(uaLower));

  // iOS WKWebView omits "Safari" while including AppleWebKit on iPhone/iPad
  const isIOSWebView =
    isIOS &&
    /applewebkit/.test(uaLower) &&
    !/safari/.test(uaLower) &&
    !(window.navigator as unknown as { standalone?: boolean }).standalone;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    window.matchMedia?.('(display-mode: fullscreen)')?.matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  let embedParam = false;
  try {
    const params = new URLSearchParams(window.location.search);
    const val = (params.get('embed') || params.get('app') || params.get('webview') || '').toLowerCase();
    embedParam = val === '1' || val === 'true' || val === 'yes';
  } catch {
    embedParam = false;
  }

  const isWebView = isAndroidWebView || isIOSWebView;
  const isEmbeddedApp = isInIframe || isWebView || isStandalone || embedParam;

  return {
    isInIframe,
    isWebView,
    isAndroidWebView,
    isIOSWebView,
    isStandalone,
    isEmbeddedApp,
    isIOS,
    isAndroid,
    isPhone,
    embedParam,
  };
}

export function safeStorageGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Blocked in strict third-party iframe or WebView without DOM storage
  }
  return memoryStorage.get(key) ?? null;
}

export function safeStorageSet(key: string, value: string): void {
  memoryStorage.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Keep in memoryStorage fallback without throwing
  }
}

export function safeStorageRemove(key: string): void {
  memoryStorage.delete(key);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted storage environments
  }
}

export async function safeCopyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for iframes / WebViews
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function notifyParentWindow(payload: Record<string, unknown>): void {
  try {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          source: 'b-express-nakonde',
          ...payload,
        },
        '*'
      );
    }
  } catch {
    // Never fail if host container blocks postMessage
  }
}
