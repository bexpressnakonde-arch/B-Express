import { useEffect, useState } from 'react';
import { detectEmbedContext } from '../utils/embedCompat';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// Capture beforeinstallprompt globally in case it fires before React mounts
let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    capturedDeferredPrompt = e as BeforeInstallPromptEvent;
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    capturedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isPhone, setIsPhone] = useState(false);
  const [isAndroidWebView, setIsAndroidWebView] = useState(false);
  const [isEmbeddedContainer, setIsEmbeddedContainer] = useState(false);

  useEffect(() => {
    const ctx = detectEmbedContext();
    setIsInstalled(ctx.isStandalone);
    setIsIOS(ctx.isIOS && !ctx.isIOSWebView);
    setIsAndroid(ctx.isAndroid);
    setIsPhone(ctx.isPhone);
    setIsAndroidWebView(ctx.isAndroidWebView);
    setIsEmbeddedContainer(ctx.isInIframe || ctx.isWebView);

    if (capturedDeferredPrompt) {
      setDeferredPrompt(capturedDeferredPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      capturedDeferredPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(capturedDeferredPrompt);
    };

    const handleAppInstalled = () => {
      capturedDeferredPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    const promptEvent = deferredPrompt || capturedDeferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      capturedDeferredPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt) && !isEmbeddedContainer,
    isInstalled,
    isIOS: isIOS && !isEmbeddedContainer,
    isAndroid,
    isPhone,
    isAndroidWebView,
    isEmbeddedContainer,
    install,
  };
}
