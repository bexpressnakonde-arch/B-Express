import { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, limit, onSnapshot, query, doc, where } from 'firebase/firestore';
import { LogIn, LogOut, X } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { CustomerView } from './components/CustomerView';
import { DriverView } from './components/DriverView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import { IntroPage } from './components/IntroPage';
import { PromoCreatorsView } from './components/PromoCreatorsView';
import { RealIcon, type RealIconName } from './components/RealIcon';
import {
  BRAND_MARK_IMAGE,
  DEFAULT_APP_CONFIG,
  DEFAULT_PRICING,
  isSubscriptionCurrentlyActive,
} from './data/nakondePlaces';
import { auth, db, googleProvider } from './firebase';
import type {
  AppConfig,
  AppPage,
  DriverPublic,
  LatLngLiteral,
  PricingSettings,
  RideCategory,
} from './types';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function AppContent() {
  const [page, setPage] = useState<AppPage>('intro');
  const [preferredCategory, setPreferredCategory] = useState<RideCategory | undefined>(undefined);
  const [introAutoAdvance, setIntroAutoAdvance] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING);
  const [appConfig, setAppConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [onlineDrivers, setOnlineDrivers] = useState<DriverPublic[]>([]);
  const [homeLocation, setHomeLocation] = useState<LatLngLiteral | null>(null);
  const [homeGpsStatus, setHomeGpsStatus] = useState<'scanning' | 'active' | 'outside_nakonde' | 'off'>('off');
  const homeWatchIdRef = useRef<number | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Listen for Google Maps quota exceeded event (Case A Demo Key)
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        setShowAuthModal(false);
      }
    });
    return unsub;
  }, []);

  // Live Nakonde pricing sync (public get allowed in rules)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'pricing'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PricingSettings>;
          const normalizedAdminPhone =
            !data.adminMomoNumber || data.adminMomoNumber.trim() === '0977 450 210'
              ? DEFAULT_PRICING.adminMomoNumber
              : data.adminMomoNumber;
          setPricing({
            ...DEFAULT_PRICING,
            ...data,
            adminMomoNumber: normalizedAdminPhone,
          });
        }
      },
      () => {
        // Keep default Nakonde pricing if not yet initialized by Admin
      }
    );
    return unsub;
  }, []);

  // Live Admin App Config CMS sync (buttons, intro/home copy, promo banner, feature toggles)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'app_config'),
      (snap) => {
        if (snap.exists()) {
          const next = { ...DEFAULT_APP_CONFIG, ...(snap.data() as Partial<AppConfig>) };
          setAppConfig(next);
          if (!next.showIntroPage) {
            setPage((prev) => (prev === 'intro' ? 'home' : prev));
          }
        }
      },
      () => {
        // Keep default app config if not yet initialized
      }
    );
    return unsub;
  }, []);

  // Live online subscribed drivers for Home Map preview when signed in
  useEffect(() => {
    if (!user) {
      setOnlineDrivers([]);
      return;
    }
    const q = query(
      collection(db, 'drivers_public'),
      where('status', '==', 'active'),
      where('isOnline', '==', true),
      where('subscriptionStatus', '==', 'active'),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const active: DriverPublic[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() as DriverPublic;
          if (isSubscriptionCurrentlyActive(d.subscriptionStatus, d.subscriptionEndDate, now)) {
            active.push(d);
          }
        });
        setOnlineDrivers(active);
      },
      () => {}
    );
    return unsub;
  }, [user]);

  // Live Current Location tracking (asks location authority when requested, works across all areas)
  const startPhoneGpsWatch = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setHomeGpsStatus('off');
      return;
    }
    if (homeWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(homeWatchIdRef.current);
      homeWatchIdRef.current = null;
    }
    setHomeGpsStatus('scanning');
    homeWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setHomeLocation(coords);
        setHomeGpsStatus('active');
      },
      () => {
        setHomeGpsStatus('off');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }
    );
  }, []);

  // Passive GPS watch on load when geolocation permission is already granted
  useEffect(() => {
    if (!('geolocation' in navigator) || !('permissions' in navigator)) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((res) => {
        if (res.state === 'granted') {
          startPhoneGpsWatch();
        }
      })
      .catch(() => {});
    return () => {
      if (homeWatchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(homeWatchIdRef.current);
        homeWatchIdRef.current = null;
      }
    };
  }, [startPhoneGpsWatch]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setShowAuthModal(false);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(
            redirectErr instanceof Error ? redirectErr.message : 'Unable to start Google sign-in.'
          );
          return;
        }
      }
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Sign-in is not yet authorized for "${host}". Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
        );
        return;
      }
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.'
      );
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const navItems: Array<{ id: AppPage; label: string; icon: RealIconName }> = [
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'customer', label: 'Customer', icon: 'car' },
    { id: 'driver', label: 'Driver', icon: 'moto' },
    ...(appConfig.promoCodesEnabled
      ? [{ id: 'promos' as const, label: appConfig.promoButtonText || 'Promos', icon: 'promoGift' as const }]
      : []),
    { id: 'admin', label: 'Admin', icon: 'shield' },
  ];

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-white text-slate-900">
      {/* Case A Demo Quota Top Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Classic Blue & White 3-Zone Top Bar (hidden during full-screen Intro) */}
      {page !== 'intro' && (
        <header className="h-14 px-3 sm:px-6 border-b border-blue-100 bg-white flex items-center justify-between gap-2 sm:gap-6 shrink-0 z-30">
          {/* Zone 1: Brand Wordmark + Custom Shield Logo */}
          <button
            type="button"
            onClick={() => {
              if (appConfig.showIntroPage) {
                setIntroAutoAdvance(false);
                setPage('intro');
              } else {
                setPage('home');
              }
            }}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 text-left"
          >
          <img
            src={BRAND_MARK_IMAGE}
            alt="B-Express"
            referrerPolicy="no-referrer"
            className="w-9 h-9 sm:w-10 sm:h-10 object-contain shrink-0"
          />
          <span className="text-sm sm:text-lg font-extrabold tracking-tight text-blue-950 font-display hidden xs:inline sm:inline">
            B-Express
          </span>
        </button>

        {/* Zone 2: Page & Role Navigation Links */}
        <nav className="flex items-center gap-1 bg-blue-50 border border-blue-100 p-1 rounded-xl overflow-x-auto">
          {navItems.map((tab) => {
            const active = page === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPage(tab.id)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'text-blue-900 hover:bg-blue-100/70'
                }`}
              >
                <RealIcon name={tab.icon} alt={tab.label} className="w-5 h-5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={handleSignOut}
              title={`Signed in as ${user.email}`}
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'User'}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover border border-blue-300"
                />
              ) : null}
              <span className="hidden md:inline max-w-[110px] truncate">
                {user.displayName?.split(' ')[0] || 'Account'}
              </span>
              <LogOut className="w-3.5 h-3.5 text-rose-600" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAuthModal(true)}
              className="min-h-[38px] px-3 sm:px-4 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <LogIn className="w-3.5 h-3.5 text-emerald-300" />
              Sign In
            </button>
          )}
        </div>
      </header>
      )}

      {/* Active Page Viewport */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {page === 'intro' ? (
          <IntroPage
            config={appConfig}
            autoAdvance={introAutoAdvance}
            onEnterApp={(targetPage, category) => {
              setIntroAutoAdvance(false);
              if (category) setPreferredCategory(category);
              setPage(targetPage || 'home');
            }}
          />
        ) : !authReady ? (
          <div className="flex-1 flex items-center justify-center text-sm font-semibold text-blue-700">
            Initializing B-Express Nakonde...
          </div>
        ) : page === 'home' ? (
          <HomeView
            config={appConfig}
            pricing={pricing}
            onlineDrivers={onlineDrivers}
            userLocation={homeLocation}
            gpsStatus={homeGpsStatus}
            onRequestPhoneGps={startPhoneGpsWatch}
            onNavigate={(nextPage, category) => {
              if (category) setPreferredCategory(category);
              setPage(nextPage);
            }}
          />
        ) : page === 'customer' ? (
          <CustomerView
            user={user}
            pricing={pricing}
            appConfig={appConfig}
            initialCategory={preferredCategory}
            onRequireAuth={() => setShowAuthModal(true)}
            onOpenPromos={() => setPage('promos')}
          />
        ) : page === 'driver' ? (
          <DriverView
            user={user}
            pricing={pricing}
            appConfig={appConfig}
            onRequireAuth={() => setShowAuthModal(true)}
          />
        ) : page === 'promos' ? (
          <PromoCreatorsView
            user={user}
            config={appConfig}
            onRequireAuth={() => setShowAuthModal(true)}
          />
        ) : (
          <AdminView
            user={user}
            pricing={pricing}
            appConfig={appConfig}
            onRequireAuth={() => setShowAuthModal(true)}
            onSignOut={handleSignOut}
          />
        )}
      </div>

      {/* Google Sign-In Modal */}
      {showAuthModal && (
        <div
          className="fixed inset-0 z-50 bg-blue-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAuthModal(false)}
        >
          <div
            className="bg-white border border-blue-200 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src={BRAND_MARK_IMAGE}
                  alt="B-Express"
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 object-contain shrink-0"
                />
                <div>
                  <h3 className="text-base font-extrabold text-blue-950">
                    Sign in to B-Express
                  </h3>
                  <p className="text-xs text-slate-500">Nakonde Town & Border</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                className="p-1 text-slate-400 hover:text-blue-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Sign in with your Google account to request motorbikes, taxi cars, or cargo ride trucks, drive in Nakonde, apply for promo codes, or access Admin dispatch.
            </p>

            {authError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-3 py-2">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm rounded-xl transition-colors"
            >
              Continue with Google
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      {GOOGLE_MAPS_API_KEY.trim() ? (
        <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="ZM">
          <AppContent />
        </APIProvider>
      ) : (
        <AppContent />
      )}
    </ErrorBoundary>
  );
}
