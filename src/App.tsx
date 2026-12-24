import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { Award, BellRing, Briefcase, CheckCircle2, ExternalLink, LogIn, LogOut, X } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AndroidInstallBanner } from './components/AndroidInstallBanner';
import { CustomerView } from './components/CustomerView';
import { DriverView } from './components/DriverView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import { IntroPage } from './components/IntroPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PromoCreatorsView } from './components/PromoCreatorsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RealIcon, type RealIconName } from './components/RealIcon';
import {
  BRAND_MARK_IMAGE,
  DEFAULT_APP_CONFIG,
  DEFAULT_PRICING,
  MAIN_ADMIN_EMAIL,
  isSubscriptionCurrentlyActive,
} from './data/nakondePlaces';
import { auth, db, googleProvider } from './firebase';
import { detectEmbedContext, notifyParentWindow } from './utils/embedCompat';
import { shouldForwardPromoForApproval } from './utils/promoRecovery';
import type {
  AdminTaskKey,
  AdminUser,
  AppConfig,
  AppPage,
  DriverPublic,
  HomepageAdvert,
  PricingSettings,
  PromoCodeRecord,
  RideCategory,
  SubscriptionRecord,
} from './types';

const VALID_PAGES: ReadonlySet<AppPage> = new Set([
  'intro',
  'home',
  'customer',
  'driver',
  'promos',
  'admin',
]);

const ADMIN_TASK_LABELS: Record<AdminTaskKey, string> = {
  overview: 'Overview & Map',
  alerts: 'Notification Alarm & Alerts',
  subscriptions: 'Driver Subscriptions',
  promos: 'Promo Codes Approval',
  drivers: 'Drivers Management',
  adverts: 'Home Adverts',
  rides: 'Rides & Pickups',
  rankings: 'Weekly Top Drivers',
  pricing: 'Rates & Peak Hours',
  app_controls: 'App Controls CMS',
};

function resolveInitialPage(embedCtx: ReturnType<typeof detectEmbedContext>): AppPage {
  if (typeof window === 'undefined') return 'intro';
  try {
    const hashRaw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase() as AppPage;
    if (VALID_PAGES.has(hashRaw)) return hashRaw;
    const params = new URLSearchParams(window.location.search);
    const paramPage = (params.get('page') || params.get('view') || '').trim().toLowerCase() as AppPage;
    if (VALID_PAGES.has(paramPage)) return paramPage;
  } catch {
    // Ignore malformed query/hash
  }
  // When opened inside a third-party app container, iframe, or installed phone app, land directly on Home
  if (embedCtx.isEmbeddedApp) return 'home';
  return 'intro';
}

function AppContent() {
  const embedCtx = useMemo(() => detectEmbedContext(), []);
  const [page, setPage] = useState<AppPage>(() => resolveInitialPage(embedCtx));
  const [preferredCategory, setPreferredCategory] = useState<RideCategory | undefined>(undefined);
  const [introAutoAdvance, setIntroAutoAdvance] = useState(!embedCtx.isEmbeddedApp);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING);
  const [appConfig, setAppConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [onlineDrivers, setOnlineDrivers] = useState<DriverPublic[]>([]);
  const [homepageAdverts, setHomepageAdverts] = useState<HomepageAdvert[]>([]);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [livePendingPromos, setLivePendingPromos] = useState<PromoCodeRecord[]>([]);
  const [optimisticPendingPromos, setOptimisticPendingPromos] = useState<PromoCodeRecord[]>([]);
  const [pendingPromoLimit, setPendingPromoLimit] = useState(1000);
  const [livePendingSubs, setLivePendingSubs] = useState<SubscriptionRecord[]>([]);
  const [optimisticPendingSubs, setOptimisticPendingSubs] = useState<SubscriptionRecord[]>([]);
  const [pendingDriversCount, setPendingDriversCount] = useState(0);
  const [pendingAssistantsCount, setPendingAssistantsCount] = useState(0);
  const [unreadAlertsCount, setUnreadAlertsCount] = useState(0);
  const [helperAdminProfile, setHelperAdminProfile] = useState<AdminUser | null>(null);
  const [congratsDismissedLocal, setCongratsDismissedLocal] = useState(false);
  const [adminFocusSection, setAdminFocusSection] = useState<AdminTaskKey | undefined>(undefined);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Sync URL hash & notify third-party host containers for smooth Android Back button & iframe embedding
  const navigateToPage = useCallback((nextPage: AppPage) => {
    setPage(nextPage);
    try {
      if (typeof window !== 'undefined' && nextPage !== 'intro') {
        const targetHash = `#${nextPage}`;
        if (window.location.hash !== targetHash) {
          window.history.pushState({ page: nextPage }, '', targetHash);
        }
      }
    } catch {
      // Ignore history errors in sandboxed iframes
    }
    notifyParentWindow({ type: 'navigate', page: nextPage });
  }, []);

  useEffect(() => {
    notifyParentWindow({ type: 'ready', page });
    const handleHashOrPop = () => {
      try {
        const hashRaw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase() as AppPage;
        if (VALID_PAGES.has(hashRaw)) {
          setPage(hashRaw);
        }
      } catch {
        // Ignore
      }
    };
    window.addEventListener('hashchange', handleHashOrPop);
    window.addEventListener('popstate', handleHashOrPop);
    return () => {
      window.removeEventListener('hashchange', handleHashOrPop);
      window.removeEventListener('popstate', handleHashOrPop);
    };
  }, [page]);

  const isMainAdmin = Boolean(
    user?.email &&
      user.emailVerified &&
      user.email.trim().toLowerCase() === MAIN_ADMIN_EMAIL.toLowerCase()
  );

  // Live listener for signed-in Assistant Admin profile (status, role, position, congratsSeen, and 1-3 assignedTasks)
  useEffect(() => {
    if (!user?.email || !user.emailVerified || isMainAdmin) {
      setHelperAdminProfile(null);
      setCongratsDismissedLocal(false);
      return;
    }
    const emailLower = user.email.trim().toLowerCase();
    const unsub = onSnapshot(
      doc(db, 'admins', emailLower),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as AdminUser;
          if (data.role === 'admin' || data.role === 'super_admin') {
            setHelperAdminProfile(data);
            return;
          }
        }
        setHelperAdminProfile(null);
      },
      () => {
        setHelperAdminProfile(null);
      }
    );
    return unsub;
  }, [user, isMainAdmin]);

  // Only APPROVED Assistant Admins receive active Admin privileges & panel access
  const isHelperAdmin = Boolean(
    helperAdminProfile && helperAdminProfile.status !== 'pending'
  );
  const isAppAdmin = isMainAdmin || isHelperAdmin;

  const showAssistantCongratsModal = Boolean(
    !isMainAdmin &&
      user?.emailVerified &&
      helperAdminProfile &&
      helperAdminProfile.status === 'approved' &&
      helperAdminProfile.congratsSeen === false &&
      !congratsDismissedLocal
  );

  const handleAcknowledgeAssistantCongrats = useCallback(
    async (openPanel: boolean) => {
      setCongratsDismissedLocal(true);
      const emailLower = user?.email?.trim().toLowerCase();
      if (emailLower) {
        try {
          await updateDoc(doc(db, 'admins', emailLower), {
            congratsSeen: true,
          });
        } catch {
          // Local dismissal already applied
        }
      }
      if (openPanel) {
        if (helperAdminProfile?.assignedTasks?.length) {
          setAdminFocusSection(helperAdminProfile.assignedTasks[0]);
        }
        navigateToPage('admin');
      }
    },
    [user?.email, helperAdminProfile?.assignedTasks, navigateToPage]
  );

  const canAdminAccess = useCallback(
    (task: AdminTaskKey): boolean => {
      if (isMainAdmin) return true;
      if (!isHelperAdmin || !helperAdminProfile) return false;
      if (!Array.isArray(helperAdminProfile.assignedTasks) || helperAdminProfile.assignedTasks.length === 0) {
        return true;
      }
      return helperAdminProfile.assignedTasks.includes(task);
    },
    [isMainAdmin, isHelperAdmin, helperAdminProfile]
  );

  // Always-on real-time Notification Alarm listeners scoped to the Admin's allowed tasks.
  // Queries promo_codes WITHOUT orderBy or status filter so legacy/missing-timestamp/non-rejected
  // unapproved promo codes are NEVER silently dropped!
  useEffect(() => {
    if (!isAppAdmin) {
      setLivePendingPromos([]);
      setOptimisticPendingPromos([]);
      setLivePendingSubs([]);
      setOptimisticPendingSubs([]);
      setPendingDriversCount(0);
      setPendingAssistantsCount(0);
      setUnreadAlertsCount(0);
      return;
    }

    const canSeePromos = canAdminAccess('promos') || canAdminAccess('alerts');
    const canSeeSubs = canAdminAccess('subscriptions') || canAdminAccess('alerts');
    const canSeeDrivers = canAdminAccess('drivers') || canAdminAccess('alerts');
    const canSeeAlerts = canAdminAccess('alerts');

    const unsubPromos = canSeePromos
      ? onSnapshot(
          query(collection(db, 'promo_codes'), limit(pendingPromoLimit)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({
                id: d.id,
                ...(d.data() as Omit<PromoCodeRecord, 'id'>),
              }))
              .filter((p) => shouldForwardPromoForApproval(p, true));
            setLivePendingPromos(list);
            const liveIds = new Set(list.map((p) => p.id));
            setOptimisticPendingPromos((prev) => prev.filter((p) => !liveIds.has(p.id)));
            if (snap.size >= pendingPromoLimit) {
              setPendingPromoLimit((prev) => prev + 500);
            }
          },
          () => {}
        )
      : (() => {
          setLivePendingPromos([]);
          setOptimisticPendingPromos([]);
          return () => {};
        })();

    const unsubSubs = canSeeSubs
      ? onSnapshot(
          query(
            collection(db, 'subscriptions'),
            where('status', 'in', ['pending', 'code_issued']),
            limit(200)
          ),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<SubscriptionRecord, 'id'>),
            }));
            setLivePendingSubs(list);
            const liveIds = new Set(list.map((s) => s.id));
            setOptimisticPendingSubs((prev) => prev.filter((s) => !liveIds.has(s.id)));
          },
          () => {}
        )
      : (() => {
          setLivePendingSubs([]);
          setOptimisticPendingSubs([]);
          return () => {};
        })();

    const unsubDrivers = canSeeDrivers
      ? onSnapshot(
          query(collection(db, 'drivers'), where('status', '==', 'pending'), limit(100)),
          (snap) => setPendingDriversCount(snap.size),
          () => {}
        )
      : (() => {
          setPendingDriversCount(0);
          return () => {};
        })();

    const unsubPendingAssistants = isMainAdmin
      ? onSnapshot(
          query(collection(db, 'admins'), where('status', '==', 'pending'), limit(50)),
          (snap) => setPendingAssistantsCount(snap.size),
          () => {}
        )
      : (() => {
          setPendingAssistantsCount(0);
          return () => {};
        })();

    const unsubAlerts = canSeeAlerts
      ? onSnapshot(
          query(collection(db, 'admin_alerts'), where('read', '==', false), limit(100)),
          (snap) => setUnreadAlertsCount(snap.size),
          () => {}
        )
      : (() => {
          setUnreadAlertsCount(0);
          return () => {};
        })();

    return () => {
      unsubPromos();
      unsubSubs();
      unsubDrivers();
      unsubPendingAssistants();
      unsubAlerts();
    };
  }, [isAppAdmin, isMainAdmin, pendingPromoLimit, canAdminAccess]);

  const instantPendingPromos = (() => {
    const map = new Map<string, PromoCodeRecord>();
    for (const p of livePendingPromos) map.set(p.id, p);
    for (const p of optimisticPendingPromos) {
      if (!map.has(p.id) && shouldForwardPromoForApproval(p, true)) {
        map.set(p.id, p);
      }
    }
    return Array.from(map.values());
  })();

  const instantPendingSubs = (() => {
    const map = new Map<string, SubscriptionRecord>();
    for (const s of livePendingSubs) map.set(s.id, s);
    for (const s of optimisticPendingSubs) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  })();

  const totalAdminAlarmCount =
    (canAdminAccess('promos') || canAdminAccess('alerts') ? instantPendingPromos.length : 0) +
    (canAdminAccess('subscriptions') || canAdminAccess('alerts') ? instantPendingSubs.length : 0) +
    (canAdminAccess('drivers') || canAdminAccess('alerts') ? pendingDriversCount : 0) +
    (isMainAdmin ? pendingAssistantsCount : 0) +
    (canAdminAccess('alerts') ? unreadAlertsCount : 0);

  const handleOptimisticPromoCreated = useCallback((promo: PromoCodeRecord) => {
    if (!shouldForwardPromoForApproval(promo, true)) return;
    setOptimisticPendingPromos((prev) => [promo, ...prev.filter((p) => p.id !== promo.id)]);
  }, []);

  const handlePromoStatusChanged = useCallback((promoId: string) => {
    setOptimisticPendingPromos((prev) => prev.filter((p) => p.id !== promoId));
    setLivePendingPromos((prev) => prev.filter((p) => p.id !== promoId));
  }, []);

  const handleOptimisticSubCreated = useCallback((sub: SubscriptionRecord) => {
    setOptimisticPendingSubs((prev) => [sub, ...prev.filter((s) => s.id !== sub.id)]);
  }, []);

  const handleSubResolved = useCallback((subId: string) => {
    setOptimisticPendingSubs((prev) => prev.filter((s) => s.id !== subId));
    setLivePendingSubs((prev) => prev.filter((s) => s.id !== subId));
  }, []);

  // Live active Homepage Adverts & Promotions (publicly readable on Home page only)
  useEffect(() => {
    const q = query(
      collection(db, 'homepage_adverts'),
      where('status', '==', 'active'),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<HomepageAdvert, 'id'>),
          }))
          .sort((a, b) => (b.startDate || 0) - (a.startDate || 0));
        setHomepageAdverts(list);
      },
      () => {
        // Keep default fallback promos if collection not yet populated
      }
    );
    return unsub;
  }, []);

  // Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        setShowAuthModal(false);
        setAuthError(null);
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

  // Live online subscribed drivers for Home count preview when signed in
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
      limit(100)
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
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        setAuthError(
          'Google sign-in popup was blocked by this browser or embedded window. Please allow popups or tap "Open in Full Browser to Sign In" below.'
        );
        return;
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

  const currentExternalUrl =
    typeof window !== 'undefined' ? window.location.href : 'https://bexpressnakonde.com/';

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-white text-slate-900">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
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
        <header className="h-14 px-2.5 sm:px-6 border-b border-blue-100 bg-white flex items-center justify-between gap-2 sm:gap-4 shrink-0 z-30">
          {/* Zone 1: Brand Wordmark + Custom Shield Logo */}
          <button
            type="button"
            onClick={() => {
              if (appConfig.showIntroPage && !embedCtx.isEmbeddedApp) {
                setIntroAutoAdvance(false);
                setPage('intro');
              } else {
                navigateToPage('home');
              }
            }}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 text-left"
          >
            <img
              src={BRAND_MARK_IMAGE}
              alt="B-Express"
              referrerPolicy="no-referrer"
              className="w-8 h-8 sm:w-10 sm:h-10 object-contain shrink-0"
            />
            <span className="text-sm sm:text-lg font-extrabold tracking-tight text-blue-950 font-display hidden sm:inline">
              B-Express
            </span>
          </button>

          {/* Zone 2: Page & Role Navigation Links */}
          <nav className="flex items-center gap-1 bg-blue-50 border border-blue-100 p-1 rounded-xl overflow-x-auto max-w-full">
            {navItems.map((tab) => {
              const active = page === tab.id;
              const pendingAdminBadge =
                tab.id === 'admin' && isAppAdmin ? totalAdminAlarmCount : 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === 'admin') {
                      if (pendingAdminBadge > 0 && canAdminAccess('alerts')) {
                        setAdminFocusSection('alerts');
                      } else if (!isMainAdmin && helperAdminProfile?.assignedTasks?.length) {
                        setAdminFocusSection(helperAdminProfile.assignedTasks[0]);
                      } else {
                        setAdminFocusSection(undefined);
                      }
                    }
                    navigateToPage(tab.id);
                  }}
                  className={`px-2 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-700 text-white shadow-sm'
                      : 'text-blue-900 hover:bg-blue-100/70'
                  }`}
                >
                  <RealIcon name={tab.icon} alt={tab.label} className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  <span>{tab.label}</span>
                  {pendingAdminBadge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-red-600 text-white font-mono text-[10px] font-extrabold leading-none inline-flex items-center gap-0.5">
                      <BellRing className="w-2.5 h-2.5" />
                      {pendingAdminBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Install App (PWA) + Account Action */}
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton />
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
              navigateToPage(targetPage || 'home');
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
            homepageAdverts={homepageAdverts}
            onNavigate={(nextPage, category) => {
              if (category) setPreferredCategory(category);
              navigateToPage(nextPage);
            }}
          />
        ) : page === 'customer' ? (
          <CustomerView
            user={user}
            pricing={pricing}
            appConfig={appConfig}
            initialCategory={preferredCategory}
            onRequireAuth={() => setShowAuthModal(true)}
            onOpenPromos={() => navigateToPage('promos')}
            onReturnHome={() => navigateToPage('home')}
          />
        ) : page === 'driver' ? (
          <DriverView
            user={user}
            pricing={pricing}
            appConfig={appConfig}
            onRequireAuth={() => setShowAuthModal(true)}
            onSubscriptionRequested={handleOptimisticSubCreated}
            onReturnHome={() => navigateToPage('driver')}
          />
        ) : page === 'promos' ? (
          <PromoCreatorsView
            user={user}
            config={appConfig}
            onRequireAuth={() => setShowAuthModal(true)}
            onPromoCreated={handleOptimisticPromoCreated}
          />
        ) : (
          <AdminView
            user={user}
            pricing={pricing}
            appConfig={appConfig}
            initialPendingPromos={instantPendingPromos}
            initialPendingSubs={instantPendingSubs}
            initialSection={adminFocusSection}
            onPromoResolved={handlePromoStatusChanged}
            onSubscriptionResolved={handleSubResolved}
            onRequireAuth={() => setShowAuthModal(true)}
            onSignOut={handleSignOut}
          />
        )}
      </div>

      <OfflineIndicator />
      {page !== 'intro' && <AndroidInstallBanner />}

      {/* Congratulations Pop-up when an Assistant Admin is Approved by Main Admin */}
      {showAssistantCongratsModal && helperAdminProfile && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => void handleAcknowledgeAssistantCongrats(false)}
        >
          <div
            className="bg-white border-2 border-amber-300 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl intro-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Celebratory Royal Blue & Gold Header */}
            <div className="bg-gradient-to-br from-blue-950 via-blue-800 to-blue-900 text-white px-6 py-6 text-center relative">
              <button
                type="button"
                onClick={() => void handleAcknowledgeAssistantCongrats(false)}
                aria-label="Close congratulations pop-up"
                className="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="relative w-20 h-20 mx-auto mb-3">
                <div className="w-20 h-20 rounded-full bg-white p-2.5 shadow-xl ring-4 ring-amber-300/80 flex items-center justify-center">
                  <img
                    src={BRAND_MARK_IMAGE}
                    alt="B-Express Logo"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow-md border-2 border-white">
                  <Award className="w-4 h-4" />
                </div>
              </div>

              <div className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-300">
                Official Appointment Approved
              </div>
              <h2 className="text-2xl font-extrabold font-display mt-1">
                Congratulations, {helperAdminProfile.name || user?.displayName || 'Assistant Admin'}!
              </h2>
              <p className="text-xs text-blue-100 mt-1.5">
                You have been officially approved as an Assistant Admin at B-Express Nakonde.
              </p>
            </div>

            {/* Role & Assigned Categories Summary */}
            <div className="p-6 space-y-4">
              {helperAdminProfile.position && (
                <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                      Company Position
                    </div>
                    <div className="text-sm font-extrabold text-blue-950 truncate">
                      {helperAdminProfile.position}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Your Unlocked Admin Categories:</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(helperAdminProfile.assignedTasks && helperAdminProfile.assignedTasks.length > 0
                    ? helperAdminProfile.assignedTasks
                    : (['overview'] as AdminTaskKey[])
                  ).map((taskKey) => (
                    <span
                      key={taskKey}
                      className="px-3 py-1 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-extrabold"
                    >
                      {ADMIN_TASK_LABELS[taskKey] || taskKey}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void handleAcknowledgeAssistantCongrats(true)}
                  className="w-full min-h-[46px] bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-sm transition-colors"
                >
                  Open My Admin Panel
                </button>
                <button
                  type="button"
                  onClick={() => void handleAcknowledgeAssistantCongrats(false)}
                  className="w-full min-h-[46px] bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs sm:text-sm rounded-xl transition-colors"
                >
                  Continue Browsing
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
              <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-3 py-2 space-y-2">
                <div>{authError}</div>
                {(embedCtx.isInIframe || embedCtx.isWebView) && (
                  <a
                    href={currentExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-blue-700 hover:underline font-extrabold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open in Full Browser to Sign In
                  </a>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm rounded-xl transition-colors"
            >
              Continue with Google
            </button>

            {(embedCtx.isInIframe || embedCtx.isWebView) && (
              <div className="text-center">
                <a
                  href={currentExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  Popups blocked inside this app? Open in Chrome / Safari
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
