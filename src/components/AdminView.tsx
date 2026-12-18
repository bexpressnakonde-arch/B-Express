import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  BellRing,
  Check,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  PauseCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { RealIcon, type RealIconName } from './RealIcon';
import {
  ADMIN_CONTACT_PHONE,
  DEFAULT_CAR_PHOTO,
  DEFAULT_DRIVER_PHOTO,
  MAIN_ADMIN_EMAIL,
  NAKONDE_CENTER,
  RIDE_CATEGORIES,
  SEVEN_DAYS_MS,
  THIRTY_DAYS_MS,
  applyPromoDiscount,
  calculateApproxPromoPayout,
  calculateNakondeFare,
  computeWeeklyDriverRankings,
  formatPromoCodeWithBX,
  formatRideDurationLabel,
  formatSubscriptionCountdown,
  formatVehicleTypeLabel,
  getSubscriptionAmountZmw,
  getSubscriptionDurationMs,
  isPeakHourActive,
  isSubscriptionCurrentlyActive,
  resolveSocialProfileUrl,
  sanitizePromoCode,
} from '../data/nakondePlaces';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { safeCopyText } from '../utils/embedCompat';
import {
  buildNormalizedPendingPromoPayload,
  isActivePromo,
  isRejectedPromo,
  parsePromoAlertForRecovery,
  shouldForwardPromoForApproval,
} from '../utils/promoRecovery';
import type {
  AdminAlert,
  AdminUser,
  AppConfig,
  CustomerProfile,
  DriverProfile,
  DriverPublic,
  HomepageAdvert,
  PricingSettings,
  PromoCodeRecord,
  RideRecord,
  SubscriptionPlan,
  SubscriptionRecord,
  VehicleType,
} from '../types';
import { AdminAdvertsPanel } from './AdminAdvertsPanel';
import { NakondeMap } from './NakondeMap';
import { SubscriptionCalendar } from './SubscriptionCalendar';

interface AdminViewProps {
  user: User | null;
  pricing: PricingSettings;
  appConfig: AppConfig;
  initialPendingPromos?: PromoCodeRecord[];
  initialPendingSubs?: SubscriptionRecord[];
  initialSection?: 'overview' | 'promos' | 'alerts' | 'subscriptions' | 'drivers';
  onPromoResolved?: (promoId: string) => void;
  onSubscriptionResolved?: (subId: string) => void;
  onRequireAuth: () => void;
  onSignOut: () => void;
}

type AdminSection =
  | 'overview'
  | 'subscriptions'
  | 'drivers'
  | 'adverts'
  | 'promos'
  | 'rides'
  | 'rankings'
  | 'alerts'
  | 'pricing'
  | 'app_controls'
  | 'admins';

const getTimestampMs = (ts: unknown, fallback = 0): number => {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts && typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return fallback;
};

export function AdminView({
  user,
  pricing,
  appConfig,
  initialPendingPromos = [],
  initialPendingSubs = [],
  initialSection,
  onPromoResolved,
  onSubscriptionResolved,
  onRequireAuth,
  onSignOut,
}: AdminViewProps) {
  const isMainAdminSync = Boolean(
    user?.email &&
      user.emailVerified &&
      user.email.trim().toLowerCase() === MAIN_ADMIN_EMAIL.toLowerCase()
  );
  const [checkingAuth, setCheckingAuth] = useState(!isMainAdminSync && Boolean(user?.email));
  const [adminRole, setAdminRole] = useState<'none' | 'helper_admin' | 'main_admin'>(
    isMainAdminSync ? 'main_admin' : 'none'
  );
  const isMainAdmin = adminRole === 'main_admin';
  const isAuthorized = adminRole === 'main_admin' || adminRole === 'helper_admin';
  const [section, setSection] = useState<AdminSection>(
    initialSection
      ? initialSection
      : initialPendingPromos.length > 0 || initialPendingSubs.length > 0
        ? 'alerts'
        : 'overview'
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Collections
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [pendingSubscriptions, setPendingSubscriptions] =
    useState<SubscriptionRecord[]>(initialPendingSubs);
  const [recentSubscriptions, setRecentSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [pendingPromoCodes, setPendingPromoCodes] = useState<PromoCodeRecord[]>(initialPendingPromos);
  const [recentPromoCodes, setRecentPromoCodes] = useState<PromoCodeRecord[]>([]);
  const [searchedPromoCodes, setSearchedPromoCodes] = useState<PromoCodeRecord[]>([]);
  const [promoFetchLimit, setPromoFetchLimit] = useState(1000);
  const [totalPromoCount, setTotalPromoCount] = useState<number | null>(null);
  const [driversLoaded, setDriversLoaded] = useState(false);
  const [ridesLoaded, setRidesLoaded] = useState(false);
  const [subsLoaded, setSubsLoaded] = useState(false);
  const [recentPromosLoaded, setRecentPromosLoaded] = useState(false);
  const autoDeactivatingPromoIdsRef = useRef<Set<string>>(new Set());
  const autoPromoRecoveryRanRef = useRef(false);
  const [promoFilter, setPromoFilter] = useState<'all' | 'pending' | 'active' | 'paused' | 'rejected'>(
    initialSection === 'promos' || initialPendingPromos.length > 0 ? 'pending' : 'all'
  );
  const [promoSearch, setPromoSearch] = useState('');
  const [searchingPromoDb, setSearchingPromoDb] = useState(false);
  const [showQuickCreatePromo, setShowQuickCreatePromo] = useState(false);
  const [quickPromoCode, setQuickPromoCode] = useState('');
  const [quickPromoName, setQuickPromoName] = useState('');
  const [quickPromoPhone, setQuickPromoPhone] = useState('');
  const [quickPromoMomo, setQuickPromoMomo] = useState('');
  const [quickPromoDiscount, setQuickPromoDiscount] = useState<number>(
    appConfig.defaultPromoDiscountPercent || 10
  );
  const [quickPromoCommission, setQuickPromoCommission] = useState<number>(
    appConfig.defaultPromoCommissionZmw || 5
  );
  const [creatingQuickPromo, setCreatingQuickPromo] = useState(false);
  const [adminAlerts, setAdminAlerts] = useState<AdminAlert[]>([]);
  const [helperAdmins, setHelperAdmins] = useState<AdminUser[]>([]);
  const [homepageAdverts, setHomepageAdverts] = useState<HomepageAdvert[]>([]);

  // Combine always-on pending subscriptions from App with live AdminView pending listener for 0ms visibility
  const allPendingSubs = useMemo(() => {
    const map = new Map<string, SubscriptionRecord>();
    for (const s of initialPendingSubs) {
      if (s.status === 'pending' || s.status === 'code_issued') map.set(s.id, s);
    }
    for (const s of pendingSubscriptions) {
      if (s.status === 'pending' || s.status === 'code_issued') map.set(s.id, s);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        getTimestampMs(b.createdAt, Number.MAX_SAFE_INTEGER) -
        getTimestampMs(a.createdAt, Number.MAX_SAFE_INTEGER)
    );
  }, [initialPendingSubs, pendingSubscriptions]);

  // Merge instant pending subscriptions (pinned on top) with recent subscription history
  const subscriptions = useMemo(() => {
    const map = new Map<string, SubscriptionRecord>();
    for (const s of recentSubscriptions) map.set(s.id, s);
    for (const s of allPendingSubs) {
      const existing = map.get(s.id);
      if (!existing || existing.status === 'pending' || existing.status === 'code_issued') {
        map.set(s.id, s);
      }
    }
    const merged = Array.from(map.values());
    merged.sort((a, b) => {
      const aPending = a.status === 'pending' || a.status === 'code_issued' ? 0 : 1;
      const bPending = b.status === 'pending' || b.status === 'code_issued' ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return (
        getTimestampMs(b.createdAt, Number.MAX_SAFE_INTEGER) -
        getTimestampMs(a.createdAt, Number.MAX_SAFE_INTEGER)
      );
    });
    return merged;
  }, [allPendingSubs, recentSubscriptions]);

  // Combine always-on pending promos from App with live AdminView unapproved promos (excluding rejected) for 0ms visibility
  const allPendingPromos = useMemo(() => {
    const map = new Map<string, PromoCodeRecord>();
    for (const p of initialPendingPromos) {
      if (shouldForwardPromoForApproval(p, true)) map.set(p.id, p);
    }
    for (const p of pendingPromoCodes) {
      if (shouldForwardPromoForApproval(p, true)) map.set(p.id, p);
    }
    for (const p of recentPromoCodes) {
      if (shouldForwardPromoForApproval(p, true)) map.set(p.id, p);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        getTimestampMs(b.createdAt, Number.MAX_SAFE_INTEGER) -
        getTimestampMs(a.createdAt, Number.MAX_SAFE_INTEGER)
    );
  }, [initialPendingPromos, pendingPromoCodes, recentPromoCodes]);

  // Merge pending approvals (instant real-time), all promo codes, and direct search hits — pending always pinned on top
  const promoCodes = useMemo(() => {
    const map = new Map<string, PromoCodeRecord>();
    for (const p of searchedPromoCodes) map.set(p.id, p);
    for (const p of recentPromoCodes) map.set(p.id, p);
    for (const p of allPendingPromos) {
      const existing = map.get(p.id);
      if (!existing || shouldForwardPromoForApproval(existing, true)) {
        map.set(p.id, p);
      }
    }
    const merged = Array.from(map.values());
    merged.sort((a, b) => {
      const aPending = shouldForwardPromoForApproval(a, true) ? 0 : 1;
      const bPending = shouldForwardPromoForApproval(b, true) ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return (
        getTimestampMs(b.createdAt, Number.MAX_SAFE_INTEGER) -
        getTimestampMs(a.createdAt, Number.MAX_SAFE_INTEGER)
      );
    });
    return merged;
  }, [allPendingPromos, recentPromoCodes, searchedPromoCodes]);

  // Compute 30-day no-income activity window for every promo code
  const promoActivityById = useMemo(() => {
    const map = new Map<
      string,
      {
        latestIncomeMs: number;
        clockStartMs: number;
        daysRemaining: number;
        isInactiveOverMonth: boolean;
      }
    >();

    for (const promo of promoCodes) {
      let latestIncomeMs = typeof promo.lastIncomeAt === 'number' ? promo.lastIncomeAt : 0;

      const referredDriverIds = new Set<string>();
      for (const d of drivers) {
        if (d.referralPromoCode === promo.code) {
          referredDriverIds.add(d.uid);
        }
      }

      for (const r of rides) {
        if (r.promoCode === promo.code && r.status !== 'cancelled' && (r.priceZmw || 0) > 0) {
          const rideMs = Math.max(
            getTimestampMs(r.updatedAt, 0),
            getTimestampMs(r.createdAt, 0),
            typeof r.completedAt === 'number' ? r.completedAt : 0
          );
          if (rideMs > latestIncomeMs) latestIncomeMs = rideMs;
        }
      }

      for (const s of subscriptions) {
        const matchesPromo = s.promoCode === promo.code || referredDriverIds.has(s.driverId);
        if (
          matchesPromo &&
          (s.status === 'active' || s.status === 'expired') &&
          (s.amountZmw || 0) > 0
        ) {
          const subMs = Math.max(
            typeof s.startDate === 'number' ? s.startDate : 0,
            getTimestampMs(s.createdAt, 0)
          );
          if (subMs > latestIncomeMs) latestIncomeMs = subMs;
        }
      }

      const activatedMs = typeof promo.activatedAt === 'number' ? promo.activatedAt : 0;
      const createdMs = getTimestampMs(promo.createdAt, 0);
      const clockStartMs = Math.max(latestIncomeMs, activatedMs) || createdMs;
      const elapsedMs = clockStartMs > 0 ? Math.max(0, nowMs - clockStartMs) : 0;
      const remainingMs = Math.max(0, THIRTY_DAYS_MS - elapsedMs);
      const daysRemaining = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
      const isInactiveOverMonth =
        promo.status === 'active' && clockStartMs > 0 && elapsedMs >= THIRTY_DAYS_MS;

      map.set(promo.id, {
        latestIncomeMs,
        clockStartMs,
        daysRemaining,
        isInactiveOverMonth,
      });
    }
    return map;
  }, [promoCodes, drivers, rides, subscriptions, nowMs]);

  // UI Helpers
  const [subFilter, setSubFilter] = useState<'pending' | 'active' | 'expired'>('pending');
  const [driverFilter, setDriverFilter] = useState<'all' | 'active' | 'pending' | 'expired'>('all');
  const [rideFilter, setRideFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');
  const [adminMapFocus, setAdminMapFocus] = useState<{ lat: number; lng: number }>(NAKONDE_CENTER);
  const [activationFlow, setActivationFlow] = useState<
    Record<string, { open?: boolean; plan?: SubscriptionPlan }>
  >({});
  const [matchedPlanEdits, setMatchedPlanEdits] = useState<Record<string, SubscriptionPlan>>({});
  const [activatingDriverId, setActivatingDriverId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [adminActionMsg, setAdminActionMsg] = useState<string | null>(null);
  const [promoEdits, setPromoEdits] = useState<
    Record<
      string,
      { code: string; discount: number; commission: number; momoNumber: string; payoutInput?: string }
    >
  >({});
  const [confirmDeletePromoId, setConfirmDeletePromoId] = useState<string | null>(null);
  const [confirmDeleteAllRejectedPromos, setConfirmDeleteAllRejectedPromos] = useState(false);
  const [deletingRejectedPromosBatch, setDeletingRejectedPromosBatch] = useState(false);
  const [syncingPendingApprovals, setSyncingPendingApprovals] = useState(false);
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);
  const [deletingSubId, setDeletingSubId] = useState<string | null>(null);
  const [confirmDeleteAllExpiredSubs, setConfirmDeleteAllExpiredSubs] = useState(false);
  const [deletingExpiredSubsBatch, setDeletingExpiredSubsBatch] = useState(false);
  const [confirmDeleteDriverId, setConfirmDeleteDriverId] = useState<string | null>(null);
  const [deletingDriverId, setDeletingDriverId] = useState<string | null>(null);
  const [confirmDeleteCustomerUid, setConfirmDeleteCustomerUid] = useState<string | null>(null);
  const [deletingCustomerUid, setDeletingCustomerUid] = useState<string | null>(null);
  const [customerLoginSearch, setCustomerLoginSearch] = useState('');
  const [confirmDeleteAlertId, setConfirmDeleteAlertId] = useState<string | null>(null);
  const [confirmClearAllAlerts, setConfirmClearAllAlerts] = useState(false);
  const [clearingAllAlerts, setClearingAllAlerts] = useState(false);
  const [confirmDeleteRideId, setConfirmDeleteRideId] = useState<string | null>(null);
  const [confirmDeleteAllCancelled, setConfirmDeleteAllCancelled] = useState(false);
  const [deletingCancelledBatch, setDeletingCancelledBatch] = useState(false);
  const [editingRideId, setEditingRideId] = useState<string | null>(null);
  const [rideEditDraft, setRideEditDraft] = useState<{
    distanceKm: number;
    priceZmw: number;
    promoDiscountZmw: number;
    promoCommissionZmw: number;
    endedLocationName: string;
  }>({
    distanceKm: 0,
    priceZmw: 0,
    promoDiscountZmw: 0,
    promoCommissionZmw: 0,
    endedLocationName: '',
  });

  // Helper Admin email management state (Main Admin only)
  const [newHelperAdminEmail, setNewHelperAdminEmail] = useState('');
  const [newHelperAdminName, setNewHelperAdminName] = useState('');
  const [savingHelperAdmin, setSavingHelperAdmin] = useState(false);
  const [confirmRemoveHelperAdminEmail, setConfirmRemoveHelperAdminEmail] = useState<string | null>(
    null
  );

  // Pricing & App Controls Form State
  const [priceDraft, setPriceDraft] = useState<PricingSettings>(pricing);
  const [savingPricing, setSavingPricing] = useState(false);
  const [configDraft, setConfigDraft] = useState<AppConfig>(appConfig);
  const [savingConfig, setSavingConfig] = useState(false);

  const loggedUnauthorizedRef = useRef<string | null>(null);

  useEffect(() => {
    setPriceDraft(pricing);
  }, [pricing]);

  useEffect(() => {
    setConfigDraft(appConfig);
  }, [appConfig]);

  // Live 1s countdown ticker
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Verify Main Admin or Helper Admin email (full Admin privileges) & log unauthorized attempts to /admin_alerts
  useEffect(() => {
    let cancelled = false;
    const logUnauthorizedAttempt = async (rejectedUser: User) => {
      if (loggedUnauthorizedRef.current === rejectedUser.uid || !rejectedUser.emailVerified) {
        return;
      }
      loggedUnauthorizedRef.current = rejectedUser.uid;
      try {
        await addDoc(collection(db, 'admin_alerts'), {
          uid: rejectedUser.uid,
          email: rejectedUser.email || 'unknown@unknown',
          name: rejectedUser.displayName || 'Unauthorized User',
          photoUrl: rejectedUser.photoURL || '',
          reason: 'Rejected unauthorized login attempt to B-Express Admin Panel',
          alertType: 'unauthorized_attempt',
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Silent fail if unverified or offline
      }
    };

    const verify = async () => {
      if (!user || !user.email) {
        if (!cancelled) {
          setAdminRole('none');
          setCheckingAuth(false);
        }
        return;
      }
      const emailLower = user.email.trim().toLowerCase();
      if (emailLower === MAIN_ADMIN_EMAIL.toLowerCase() && user.emailVerified) {
        if (!cancelled) {
          setAdminRole('main_admin');
          setCheckingAuth(false);
        }
        return;
      }
      setCheckingAuth(true);

      if (user.emailVerified) {
        try {
          const snap = await getDoc(doc(db, 'admins', emailLower));
          if (!cancelled && snap.exists()) {
            const data = snap.data() as AdminUser;
            if (data.role === 'admin' || data.role === 'super_admin') {
              setAdminRole('helper_admin');
              setCheckingAuth(false);
              return;
            }
          }
        } catch {
          // Fall through to unauthorized
        }
      }

      if (!cancelled) {
        setAdminRole('none');
        setCheckingAuth(false);
        void logUnauthorizedAttempt(user);
      }
    };
    void verify();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Live listeners for all authorized Admins (Main Admin + Helper Admin emails)
  useEffect(() => {
    if (!isAuthorized) return;

    const unsubDrivers = onSnapshot(
      query(collection(db, 'drivers'), limit(100)),
      (snap) => {
        setDrivers(snap.docs.map((d) => d.data() as DriverProfile));
        setDriversLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'drivers')
    );

    // Dedicated index-free instant listener for pending subscription approvals
    const unsubPendingSubs = onSnapshot(
      query(
        collection(db, 'subscriptions'),
        where('status', 'in', ['pending', 'code_issued']),
        limit(200)
      ),
      (snap) => {
        setPendingSubscriptions(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubscriptionRecord, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'subscriptions')
    );

    const unsubSubs = onSnapshot(
      query(collection(db, 'subscriptions'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        setRecentSubscriptions(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubscriptionRecord, 'id'>),
          }))
        );
        setSubsLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'subscriptions')
    );

    const unsubCustomers = onSnapshot(
      query(collection(db, 'users_customers'), limit(100)),
      (snap) => setCustomers(snap.docs.map((d) => d.data() as CustomerProfile)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'users_customers')
    );

    const unsubRides = onSnapshot(
      query(collection(db, 'rides'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        setRides(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RideRecord, 'id'>),
          }))
        );
        setRidesLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );

    const unsubAlerts = onSnapshot(
      query(collection(db, 'admin_alerts'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) =>
        setAdminAlerts(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdminAlert, 'id'>),
          }))
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'admin_alerts')
    );

    const unsubAdverts = onSnapshot(
      query(collection(db, 'homepage_adverts'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) =>
        setHomepageAdverts(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<HomepageAdvert, 'id'>),
          }))
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'homepage_adverts')
    );

    const unsubAdmins = isMainAdmin
      ? onSnapshot(
          query(collection(db, 'admins'), limit(50)),
          (snap) =>
            setHelperAdmins(
              snap.docs
                .map((d) => d.data() as AdminUser)
                .filter((a) => a.role === 'admin')
            ),
          (err) => handleFirestoreError(err, OperationType.LIST, 'admins')
        )
      : () => {};

    return () => {
      unsubCustomers();
      unsubDrivers();
      unsubRides();
      unsubPendingSubs();
      unsubSubs();
      unsubAlerts();
      unsubAdmins();
      unsubAdverts();
    };
  }, [isAuthorized, isMainAdmin]);

  // Authoritative index-free unlimited listener for ALL promo_codes (NO orderBy so legacy docs
  // without createdAt or non-standard unapproved statuses are NEVER dropped by Firestore!)
  useEffect(() => {
    if (!isAuthorized) return;
    const unsubAllPromos = onSnapshot(
      query(collection(db, 'promo_codes'), limit(promoFetchLimit)),
      (snap) => {
        const allDocs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PromoCodeRecord, 'id'>),
        }));
        setRecentPromoCodes(allDocs);
        setPendingPromoCodes(allDocs.filter((p) => shouldForwardPromoForApproval(p, true)));
        setRecentPromosLoaded(true);
        if (allDocs.length >= promoFetchLimit) {
          setPromoFetchLimit((prev) => prev + 500);
        }
        void getCountFromServer(collection(db, 'promo_codes'))
          .then((countSnap) => setTotalPromoCount(countSnap.data().count))
          .catch(() => {});
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'promo_codes')
    );
    return unsubAllPromos;
  }, [isAuthorized, promoFetchLimit]);

  // Automatically deactivate any active promo code that stays 30 days (1 month) without generating any income
  useEffect(() => {
    if (
      !isAuthorized ||
      !driversLoaded ||
      !ridesLoaded ||
      !subsLoaded ||
      !recentPromosLoaded
    ) {
      return;
    }

    const inactivePromos = promoCodes
      .filter((p) => {
        if (p.status !== 'active') return false;
        if (autoDeactivatingPromoIdsRef.current.has(p.id)) return false;
        return Boolean(promoActivityById.get(p.id)?.isInactiveOverMonth);
      })
      .slice(0, 50);

    if (inactivePromos.length === 0) return;

    const batch = writeBatch(db);
    for (const promo of inactivePromos) {
      autoDeactivatingPromoIdsRef.current.add(promo.id);
      batch.update(doc(db, 'promo_codes', promo.id), {
        status: 'paused',
        deactivationReason: 'Auto-deactivated: 30 days with no income generated',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'promo_codes_public', promo.code), {
        code: promo.code,
        ownerUid: promo.requesterUid,
        discountPercent: promo.discountPercent,
        commissionPerRideZmw: promo.commissionPerRideZmw,
        status: 'paused',
        updatedAt: serverTimestamp(),
      });
    }

    batch
      .commit()
      .then(() => {
        const deactivatedCodes = inactivePromos.map((p) => p.code).join(', ');
        setAdminActionMsg(
          `Auto-deactivated ${inactivePromos.length} inactive promo code${inactivePromos.length === 1 ? '' : 's'} (30 days with no income): ${deactivatedCodes}.`
        );
      })
      .catch(() => {
        for (const promo of inactivePromos) {
          autoDeactivatingPromoIdsRef.current.delete(promo.id);
        }
      });
  }, [
    isAuthorized,
    driversLoaded,
    ridesLoaded,
    subsLoaded,
    recentPromosLoaded,
    promoCodes,
    promoActivityById,
  ]);

  // Automatic expiry & block sync for Weekly & Monthly plans
  useEffect(() => {
    if (!isAuthorized) return;
    const expiredDrivers = drivers.filter(
      (d) =>
        d.subscriptionStatus === 'active' &&
        d.subscriptionEndDate > 0 &&
        nowMs >= d.subscriptionEndDate
    );
    const expiredSubs = subscriptions.filter(
      (s) => s.status === 'active' && s.endDate > 0 && nowMs >= s.endDate
    );
    if (expiredDrivers.length === 0 && expiredSubs.length === 0) return;

    const batch = writeBatch(db);
    for (const d of expiredDrivers) {
      batch.update(doc(db, 'drivers', d.uid), {
        status: 'blocked',
        subscriptionStatus: 'expired',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', d.uid), {
        status: 'blocked',
        subscriptionStatus: 'expired',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
    }
    for (const s of expiredSubs) {
      batch.update(doc(db, 'subscriptions', s.id), {
        status: 'expired',
        updatedAt: serverTimestamp(),
      });
    }
    batch.commit().catch(() => {});
  }, [isAuthorized, drivers, subscriptions, nowMs]);

  const kpis = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const weekAgoMs = nowMs - SEVEN_DAYS_MS;

    let ridesToday = 0;
    let ridesWeek = 0;
    let pickedUpActiveCount = 0;
    for (const r of rides) {
      const sec = (r.createdAt as { seconds?: number } | undefined)?.seconds;
      const ms = sec ? sec * 1000 : nowMs;
      if (ms >= todayMs) ridesToday++;
      if (ms >= weekAgoMs) ridesWeek++;
      if (r.status === 'in_progress' || (r.pickedUpAt && r.pickedUpAt > 0 && r.status === 'completed')) {
        if (r.status === 'in_progress') pickedUpActiveCount++;
      }
    }

    const totalPickedUp = rides.filter(
      (r) =>
        r.status === 'in_progress' ||
        (r.pickedUpAt && r.pickedUpAt > 0) ||
        r.status === 'completed'
    ).length;

    const activeDrivers = drivers.filter(
      (d) =>
        d.status === 'active' &&
        isSubscriptionCurrentlyActive(d.subscriptionStatus, d.subscriptionEndDate, nowMs)
    );

    const completedRides = rides.filter((r) => r.status === 'completed');
    const totalRideRevenueZmw = completedRides.reduce((acc, r) => acc + (r.priceZmw || 0), 0);
    const totalCashSubsZmw = subscriptions
      .filter((s) => s.status === 'active' || s.status === 'expired')
      .reduce((acc, s) => acc + (s.amountZmw || 0), 0);

    const onlineSubscribed = activeDrivers.filter((d) => d.isOnline);
    const pendingPayments = subscriptions.filter(
      (s) => s.status === 'pending' || s.status === 'code_issued'
    ).length;
    const pendingDriverApprovals = drivers.filter((d) => d.status === 'pending').length;
    const unreadAlerts = adminAlerts.filter((a) => !a.read).length;

    return {
      totalCustomers: customers.length,
      totalDrivers: drivers.length,
      activeDriversCount: activeDrivers.length,
      onlineCount: onlineSubscribed.length,
      ridesToday,
      ridesWeek,
      totalPickedUp,
      pickedUpActiveCount,
      pendingPayments,
      pendingDriverApprovals,
      unreadAlerts,
      totalRideRevenueZmw,
      totalCashSubsZmw,
    };
  }, [customers.length, drivers, rides, subscriptions, adminAlerts, nowMs]);

  const driversAsPublic: DriverPublic[] = useMemo(
    () =>
      drivers.map((d) => ({
        uid: d.uid,
        displayName: d.name,
        vehicleType: d.vehicleType || 'car',
        carModel: d.carModel,
        carPlate: d.carPlate,
        carPhoto: d.carPhoto,
        driverPhoto: d.driverPhoto,
        isOnline: d.isOnline,
        isBusy: d.isBusy ?? false,
        isMoving: d.isMoving ?? false,
        speedKmh: d.speedKmh ?? 0,
        status: d.status,
        subscriptionPlan: d.subscriptionPlan || 'none',
        subscriptionStatus: d.subscriptionStatus,
        subscriptionEndDate: d.subscriptionEndDate,
        lat: d.lat,
        lng: d.lng,
        heading: d.heading,
        ratingAvg: d.ratingAvg,
        ratingCount: d.ratingCount,
        totalRides: d.totalRides,
      })),
    [drivers]
  );

  const onlineDriversPublic = useMemo(
    () =>
      driversAsPublic.filter(
        (d) =>
          d.isOnline &&
          d.status === 'active' &&
          isSubscriptionCurrentlyActive(d.subscriptionStatus, d.subscriptionEndDate, nowMs) &&
          Number.isFinite(d.lat) &&
          Number.isFinite(d.lng)
      ),
    [driversAsPublic, nowMs]
  );

  const weeklyRankings = useMemo(
    () => computeWeeklyDriverRankings(driversAsPublic, rides, nowMs),
    [driversAsPublic, rides, nowMs]
  );

  const handleSetDriverStatus = async (driverId: string, nextStatus: 'active' | 'blocked') => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', driverId), {
        status: nextStatus,
        ...(nextStatus === 'blocked' ? { isOnline: false, isBusy: false, isMoving: false, speedKmh: 0 } : {}),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', driverId), {
        status: nextStatus,
        ...(nextStatus === 'blocked' ? { isOnline: false, isBusy: false, isMoving: false, speedKmh: 0 } : {}),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setAdminActionMsg(`Driver status updated to ${nextStatus.toUpperCase()}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${driverId}`);
    }
  };

  const handleCopyReceiptCode = (code: string) => {
    void safeCopyText(code);
    setCopiedCode(code);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 2500);
  };

  // Admin accepts a driver's subscription request -> immediately activates the driver
  // on their chosen plan (Weekly 7 Days or Monthly 30 Days) and starts the live countdown.
  const handleAcceptAndActivateSubscription = async (
    sub: SubscriptionRecord,
    planOverride?: SubscriptionPlan
  ) => {
    if (!user?.email) return;
    const requestedPlan: SubscriptionPlan = sub.planType === 'monthly' ? 'monthly' : 'weekly';
    const matchedPlan: SubscriptionPlan = planOverride || matchedPlanEdits[sub.id] || requestedPlan;
    const matchingDriver = drivers.find((d) => d.uid === sub.driverId);
    const vehType: VehicleType =
      sub.vehicleType ||
      (matchingDriver?.vehicleType === 'truck'
        ? 'truck'
        : matchingDriver?.vehicleType === 'motorcycle'
          ? 'motorcycle'
          : 'car');

    const baseAmount = getSubscriptionAmountZmw(matchedPlan, pricing, vehType);
    const promoMatch = sub.promoCode
      ? promoCodes.find((p) => p.code === sub.promoCode && p.status === 'active')
      : undefined;
    const finalAmountZmw =
      matchedPlan === requestedPlan
        ? sub.amountZmw
        : promoMatch
          ? applyPromoDiscount(baseAmount, promoMatch.discountPercent).finalPriceZmw
          : baseAmount;

    const startMs = Date.now();
    const endMs = startMs + getSubscriptionDurationMs(matchedPlan);

    setActivatingDriverId(sub.driverId);
    try {
      const batch = writeBatch(db);
      for (const oldSub of subscriptions) {
        if (oldSub.driverId === sub.driverId && oldSub.id !== sub.id) {
          if (oldSub.status === 'active') {
            batch.update(doc(db, 'subscriptions', oldSub.id), {
              status: 'expired',
              updatedAt: serverTimestamp(),
            });
          } else if (oldSub.status === 'pending' || oldSub.status === 'code_issued') {
            batch.update(doc(db, 'subscriptions', oldSub.id), {
              status: 'rejected',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      const subscriptionApprovalMsg =
        'Congratulations for the subscription! Your B-Express driver account is now activated and ready to go online.';

      batch.update(doc(db, 'subscriptions', sub.id), {
        status: 'active',
        planType: matchedPlan,
        amountZmw: finalAmountZmw,
        startDate: startMs,
        endDate: endMs,
        receiptCode: '',
        approvedByAdmin: user.email,
        approvalMessage: subscriptionApprovalMsg,
        updatedAt: serverTimestamp(),
      });
      const keepOnline = Boolean(matchingDriver?.isOnline);
      batch.update(doc(db, 'drivers', sub.driverId), {
        status: 'active',
        subscriptionPlan: matchedPlan,
        subscriptionStatus: 'active',
        subscriptionStartDate: startMs,
        subscriptionEndDate: endMs,
        isOnline: keepOnline,
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'drivers_public', sub.driverId),
        {
          uid: sub.driverId,
          displayName: matchingDriver?.name || sub.driverName,
          vehicleType: vehType,
          carModel: matchingDriver?.carModel || sub.driverCar,
          carPlate: matchingDriver?.carPlate || 'NAKONDE',
          carPhoto: matchingDriver?.carPhoto || DEFAULT_CAR_PHOTO,
          driverPhoto: matchingDriver?.driverPhoto || DEFAULT_DRIVER_PHOTO,
          status: 'active',
          subscriptionPlan: matchedPlan,
          subscriptionStatus: 'active',
          subscriptionStartDate: startMs,
          subscriptionEndDate: endMs,
          isOnline: keepOnline,
          isBusy: false,
          isMoving: false,
          speedKmh: 0,
          lat: matchingDriver?.lat ?? NAKONDE_CENTER.lat,
          lng: matchingDriver?.lng ?? NAKONDE_CENTER.lng,
          heading: matchingDriver?.heading ?? 0,
          ratingAvg: matchingDriver?.ratingAvg ?? 5,
          ratingCount: matchingDriver?.ratingCount ?? 0,
          totalRides: matchingDriver?.totalRides ?? 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      // Clear matching unread subscription approval alarm notifications once approved
      for (const alert of adminAlerts) {
        if (
          !alert.read &&
          (alert.alertType === 'subscription_approval' ||
            alert.reason.toLowerCase().includes('subscription')) &&
          alert.uid === sub.driverId
        ) {
          batch.update(doc(db, 'admin_alerts', alert.id), { read: true });
        }
      }
      await batch.commit();

      onSubscriptionResolved?.(sub.id);
      setPendingSubscriptions((prev) => prev.filter((s) => s.id !== sub.id));

      setMatchedPlanEdits((prev) => {
        const next = { ...prev };
        delete next[sub.id];
        return next;
      });
      setActivationFlow((prev) => ({
        ...prev,
        [sub.driverId]: { open: false, plan: undefined },
      }));
      setAdminActionMsg(
        `${sub.driverName} is now ACTIVATED on ${matchedPlan === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)'}! "Congratulations for the subscription!" sent back to the driver.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `subscriptions/${sub.id}`);
    } finally {
      setActivatingDriverId(null);
    }
  };

  // Direct Admin activation from the Drivers section:
  // Automatically activates the driver using the subscription plan selected in the Driver Panel
  // (or an optional Admin-chosen plan) and immediately begins counting subscription days.
  const handleDirectActivateDriver = async (
    drv: DriverProfile,
    planOverride?: SubscriptionPlan
  ) => {
    if (!user?.email) return;

    const pendingSub = subscriptions.find(
      (s) => s.driverId === drv.uid && (s.status === 'pending' || s.status === 'code_issued')
    );
    if (pendingSub) {
      await handleAcceptAndActivateSubscription(pendingSub, planOverride);
      return;
    }

    const plan: SubscriptionPlan | null =
      planOverride ||
      (drv.subscriptionPlan === 'monthly'
        ? 'monthly'
        : drv.subscriptionPlan === 'weekly'
          ? 'weekly'
          : null);

    if (!plan) {
      setActivationFlow((prev) => ({
        ...prev,
        [drv.uid]: { open: true, plan: 'weekly' },
      }));
      return;
    }

    const vehType: VehicleType =
      drv.vehicleType === 'truck'
        ? 'truck'
        : drv.vehicleType === 'motorcycle'
          ? 'motorcycle'
          : 'car';
    const baseAmount = getSubscriptionAmountZmw(plan, pricing, vehType);
    const promoMatch = drv.referralPromoCode
      ? promoCodes.find((p) => p.code === drv.referralPromoCode && p.status === 'active')
      : undefined;
    const promoCalc = promoMatch
      ? applyPromoDiscount(baseAmount, promoMatch.discountPercent)
      : { finalPriceZmw: baseAmount, discountZmw: 0 };

    const startMs = Date.now();
    const endMs = startMs + getSubscriptionDurationMs(plan);

    setActivatingDriverId(drv.uid);
    try {
      const newSubRef = doc(collection(db, 'subscriptions'));
      const batch = writeBatch(db);
      for (const oldSub of subscriptions) {
        if (oldSub.driverId === drv.uid) {
          if (oldSub.status === 'active') {
            batch.update(doc(db, 'subscriptions', oldSub.id), {
              status: 'expired',
              updatedAt: serverTimestamp(),
            });
          } else if (oldSub.status === 'pending' || oldSub.status === 'code_issued') {
            batch.update(doc(db, 'subscriptions', oldSub.id), {
              status: 'rejected',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      batch.set(newSubRef, {
        driverId: drv.uid,
        driverName: drv.name,
        driverPhone: drv.phone,
        driverCar: `${formatVehicleTypeLabel(vehType)}: ${drv.carModel} (${drv.carPlate})`,
        vehicleType: vehType,
        planType: plan,
        amountZmw: promoCalc.finalPriceZmw,
        startDate: startMs,
        endDate: endMs,
        status: 'active',
        receiptCode: '',
        receiptImage: '',
        momoReference: 'ADMIN ACTIVATED',
        ...(promoMatch
          ? {
              promoCode: promoMatch.code,
              promoDiscountZmw: promoCalc.discountZmw,
            }
          : {}),
        approvedByAdmin: user.email,
        approvalMessage:
          'Congratulations for the subscription! Your B-Express driver account is now activated and ready to go online.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const keepOnline = Boolean(drv.isOnline);
      batch.update(doc(db, 'drivers', drv.uid), {
        status: 'active',
        subscriptionPlan: plan,
        subscriptionStatus: 'active',
        subscriptionStartDate: startMs,
        subscriptionEndDate: endMs,
        isOnline: keepOnline,
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'drivers_public', drv.uid),
        {
          uid: drv.uid,
          displayName: drv.name,
          vehicleType: vehType,
          carModel: drv.carModel,
          carPlate: drv.carPlate,
          carPhoto: drv.carPhoto || DEFAULT_CAR_PHOTO,
          driverPhoto: drv.driverPhoto || DEFAULT_DRIVER_PHOTO,
          status: 'active',
          subscriptionPlan: plan,
          subscriptionStatus: 'active',
          subscriptionStartDate: startMs,
          subscriptionEndDate: endMs,
          isOnline: keepOnline,
          isBusy: false,
          isMoving: false,
          speedKmh: 0,
          lat: drv.lat ?? NAKONDE_CENTER.lat,
          lng: drv.lng ?? NAKONDE_CENTER.lng,
          heading: drv.heading ?? 0,
          ratingAvg: drv.ratingAvg ?? 5,
          ratingCount: drv.ratingCount ?? 0,
          totalRides: drv.totalRides ?? 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      for (const alert of adminAlerts) {
        if (
          !alert.read &&
          (alert.alertType === 'subscription_approval' ||
            alert.reason.toLowerCase().includes('subscription')) &&
          alert.uid === drv.uid
        ) {
          batch.update(doc(db, 'admin_alerts', alert.id), { read: true });
        }
      }
      await batch.commit();

      setActivationFlow((prev) => ({
        ...prev,
        [drv.uid]: { open: false, plan: undefined },
      }));
      setAdminActionMsg(
        `${drv.name} is now ACTIVATED on ${plan === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)'}! "Congratulations for the subscription!" sent back to the driver.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `drivers/${drv.uid}`);
    } finally {
      setActivatingDriverId(null);
    }
  };

  // Promo Code Management: Rename before approving, Approve/Activate, Save Edits, Pause, Reject (permanent delete), Delete
  const handlePromoStatus = async (
    promo: PromoCodeRecord,
    nextStatus: 'active' | 'paused' | 'rejected' | 'pending'
  ) => {
    if (!user?.email || !isAuthorized) return;
    // Rejecting a promo code permanently deletes it out of the system so it never comes back
    if (nextStatus === 'rejected') {
      await handleDeletePromoCode(promo, true);
      return;
    }
    const edit = promoEdits[promo.id];
    const nextCode = sanitizePromoCode(edit?.code ?? promo.code);
    if (nextCode.length < 3 || nextCode.length > 24 || !/^[A-Z0-9_-]+$/.test(nextCode)) {
      setAdminActionMsg(
        'Promo code name must be 3–24 uppercase letters, numbers, underscores, or hyphens.'
      );
      return;
    }
    const duplicate = promoCodes.find((p) => p.id !== promo.id && p.code === nextCode);
    if (duplicate) {
      setAdminActionMsg(
        `Promo code "${nextCode}" is already in use by ${duplicate.requesterName}. Choose a different code name.`
      );
      return;
    }
    if ((nextStatus === 'active' || nextStatus === 'paused') && nextCode !== promo.code) {
      try {
        const existingPub = await getDoc(doc(db, 'promo_codes_public', nextCode));
        if (existingPub.exists()) {
          setAdminActionMsg(
            `Promo code "${nextCode}" is already active in the system. Choose a different code name.`
          );
          return;
        }
      } catch {
        // Proceed to batch write
      }
    }
    const discountPercent = Math.max(0, Math.min(90, Number(edit?.discount ?? promo.discountPercent)));
    const commissionPerRideZmw = Math.max(0, Math.min(500, Number(edit?.commission ?? promo.commissionPerRideZmw)));
    const momoNumber = (edit?.momoNumber ?? promo.momoNumber).trim();
    if (momoNumber.length < 6) {
      setAdminActionMsg('Enter a valid Mobile Money number (at least 6 characters).');
      return;
    }

    try {
      const batch = writeBatch(db);
      const promoApprovalMsg = `Start getting your earnings now by promoting your promo code ${nextCode}`;
      const activationFields =
        nextStatus === 'active'
          ? {
              activatedAt: Date.now(),
              deactivationReason: '',
              approvalMessage: promoApprovalMsg,
            }
          : nextStatus === 'paused'
            ? { deactivationReason: 'Paused by Admin' }
            : {};

      batch.update(doc(db, 'promo_codes', promo.id), {
        code: nextCode,
        status: nextStatus,
        discountPercent,
        commissionPerRideZmw,
        momoNumber,
        reviewedByAdmin: user.email,
        ...activationFields,
        updatedAt: serverTimestamp(),
      });

      if (nextCode !== promo.code) {
        batch.delete(doc(db, 'promo_codes_public', promo.code));
      }

      const pubRef = doc(db, 'promo_codes_public', nextCode);
      if (nextStatus === 'active' || nextStatus === 'paused') {
        batch.set(pubRef, {
          code: nextCode,
          ownerUid: promo.requesterUid,
          discountPercent,
          commissionPerRideZmw,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(pubRef);
      }

      // Mark matching unread promo approval notifications as read when Admin acts on the promo code
      if (nextStatus !== 'pending') {
        for (const alert of adminAlerts) {
          if (
            !alert.read &&
            alert.alertType === 'promo_approval' &&
            (alert.reason.includes(promo.code) ||
              alert.reason.includes(nextCode) ||
              alert.uid === promo.requesterUid)
          ) {
            batch.update(doc(db, 'admin_alerts', alert.id), { read: true });
          }
        }
      }

      await batch.commit();
      if (nextStatus !== 'pending') {
        onPromoResolved?.(promo.id);
        setPendingPromoCodes((prev) => prev.filter((p) => p.id !== promo.id));
      }
      if (nextStatus === 'active') {
        autoDeactivatingPromoIdsRef.current.delete(promo.id);
      }
      setPromoEdits((prev) => {
        const next = { ...prev };
        delete next[promo.id];
        return next;
      });
      const renamedNote = nextCode !== promo.code ? ` (renamed from ${promo.code})` : '';
      setAdminActionMsg(
        nextStatus === 'active'
          ? `Approved & Activated ${nextCode}${renamedNote}! Sent "${promoApprovalMsg}" back to ${promo.requesterName}.`
          : `Saved ${nextCode}${renamedNote} (${discountPercent}% discount · K${commissionPerRideZmw}/ride · status: ${nextStatus.toUpperCase()}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `promo_codes/${promo.id}`);
    }
  };

  const handleAdminCreatePromo = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email || !isAuthorized) return;
    const rawSanitized = sanitizePromoCode(quickPromoCode);
    const prefixWithoutBx = rawSanitized.endsWith('BX')
      ? rawSanitized.slice(0, -2)
      : rawSanitized;
    const cleanCode = formatPromoCodeWithBX(rawSanitized);
    const cleanName = quickPromoName.trim().slice(0, 100);
    const cleanPhone = (quickPromoPhone.trim() || pricing.adminMomoNumber || ADMIN_CONTACT_PHONE).slice(0, 32);
    const cleanMomo = (quickPromoMomo.trim() || cleanPhone).slice(0, 32);
    const discountPercent = Math.max(0, Math.min(90, Math.round(Number(quickPromoDiscount) || 0)));
    const commissionPerRideZmw = Math.max(0, Math.min(500, Math.round(Number(quickPromoCommission) || 0)));

    if (
      prefixWithoutBx.length < 2 ||
      !cleanCode.endsWith('BX') ||
      cleanCode.length < 4 ||
      cleanCode.length > 24 ||
      !/^[A-Z0-9_-]+$/.test(cleanCode)
    ) {
      setAdminActionMsg(
        'Promo code must have at least 2 letters/numbers before BX (BX is added automatically, e.g. NAKONDE20BX).'
      );
      return;
    }
    if (cleanName.length < 2) {
      setAdminActionMsg('Enter a promoter or campaign name (at least 2 characters).');
      return;
    }
    if (cleanPhone.length < 6 || cleanMomo.length < 6) {
      setAdminActionMsg('Enter valid phone and Mobile Money numbers (at least 6 characters).');
      return;
    }

    setCreatingQuickPromo(true);
    try {
      const existingPub = await getDoc(doc(db, 'promo_codes_public', cleanCode));
      if (existingPub.exists()) {
        setAdminActionMsg(`Promo code "${cleanCode}" already exists. Choose a different code.`);
        return;
      }
      const promoRef = doc(collection(db, 'promo_codes'));
      const batch = writeBatch(db);
      batch.set(promoRef, {
        requesterUid: user.uid,
        requesterName: cleanName,
        requesterEmail: user.email,
        requesterPhone: cleanPhone,
        momoNumber: cleanMomo,
        socialPlatform: 'B-Express Direct',
        socialHandle: cleanName,
        followersCount: 0,
        code: cleanCode,
        discountPercent,
        commissionPerRideZmw,
        paidOutZmw: 0,
        status: 'active',
        reviewedByAdmin: user.email,
        approvalMessage: `Start getting your earnings now by promoting your promo code ${cleanCode}`,
        activatedAt: Date.now(),
        deactivationReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'promo_codes_public', cleanCode), {
        code: cleanCode,
        ownerUid: user.uid,
        discountPercent,
        commissionPerRideZmw,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setQuickPromoCode('');
      setQuickPromoName('');
      setQuickPromoPhone('');
      setQuickPromoMomo('');
      setAdminActionMsg(
        `Created and activated promo code ${cleanCode} (${discountPercent}% off · K${commissionPerRideZmw}/ride) immediately!`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'promo_codes');
    } finally {
      setCreatingQuickPromo(false);
    }
  };

  const handleSearchPromoInDb = async () => {
    const cleanCode = sanitizePromoCode(promoSearch);
    if (cleanCode.length < 2) return;
    setSearchingPromoDb(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'promo_codes'), where('code', '==', cleanCode), limit(25))
      );
      const found = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PromoCodeRecord, 'id'>),
      }));
      if (found.length > 0) {
        setSearchedPromoCodes((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]));
          for (const f of found) map.set(f.id, f);
          return Array.from(map.values());
        });
        setAdminActionMsg(`Found ${found.length} matching promo code record for "${cleanCode}".`);
      } else {
        setAdminActionMsg(`No exact promo code "${cleanCode}" found in database.`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'promo_codes');
    } finally {
      setSearchingPromoDb(false);
    }
  };

  const handleDeletePromoCode = async (promo: PromoCodeRecord, isReject = false) => {
    if (!user?.email || !isAuthorized) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'promo_codes', promo.id));
      batch.delete(doc(db, 'promo_codes_public', promo.code));
      const deletedAlertIds = new Set<string>();
      // Permanently remove all matching promo approval alerts in memory
      for (const alert of adminAlerts) {
        if (
          alert.alertType === 'promo_approval' &&
          (alert.reason.includes(promo.code) || alert.uid === promo.requesterUid)
        ) {
          batch.delete(doc(db, 'admin_alerts', alert.id));
          deletedAlertIds.add(alert.id);
        }
      }
      // Also query Firestore directly so older alerts beyond the local 100-item slice are permanently removed
      try {
        const alertSnap = await getDocs(
          query(collection(db, 'admin_alerts'), where('uid', '==', promo.requesterUid), limit(100))
        );
        for (const d of alertSnap.docs) {
          const data = d.data() as Partial<AdminAlert>;
          if (
            !deletedAlertIds.has(d.id) &&
            (data.alertType === 'promo_approval' ||
              (data.reason || '').toLowerCase().includes('promo code'))
          ) {
            batch.delete(doc(db, 'admin_alerts', d.id));
            deletedAlertIds.add(d.id);
          }
        }
      } catch {
        // Proceed with deleting promo docs even if alert query fails
      }
      await batch.commit();
      onPromoResolved?.(promo.id);
      setPendingPromoCodes((prev) => prev.filter((p) => p.id !== promo.id));
      setRecentPromoCodes((prev) => prev.filter((p) => p.id !== promo.id));
      setSearchedPromoCodes((prev) => prev.filter((p) => p.id !== promo.id));
      setPromoEdits((prev) => {
        const next = { ...prev };
        delete next[promo.id];
        return next;
      });
      setConfirmDeletePromoId(null);
      setAdminActionMsg(
        isReject
          ? `Rejected & permanently deleted promo code ${promo.code} (${promo.requesterName}) from the system.`
          : `Permanently deleted promo code ${promo.code} (${promo.requesterName}) and all related alerts from the system.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `promo_codes/${promo.id}`);
    }
  };

  // Permanently delete every rejected promo code directly from Firestore so none stay in the system
  const handleDeleteAllRejectedPromos = async () => {
    if (!isAuthorized) return;
    setDeletingRejectedPromosBatch(true);
    try {
      let totalDeleted = 0;
      for (let round = 0; round < 10; round++) {
        const snap = await getDocs(
          query(collection(db, 'promo_codes'), where('status', '==', 'rejected'), limit(200))
        );
        if (snap.empty) break;
        const batch = writeBatch(db);
        for (const d of snap.docs) {
          const data = d.data() as Partial<PromoCodeRecord>;
          batch.delete(doc(db, 'promo_codes', d.id));
          if (data.code) {
            batch.delete(doc(db, 'promo_codes_public', data.code));
          }
          totalDeleted++;
        }
        await batch.commit();
        if (snap.size < 200) break;
      }
      setRecentPromoCodes((prev) => prev.filter((p) => p.status !== 'rejected'));
      setSearchedPromoCodes((prev) => prev.filter((p) => p.status !== 'rejected'));
      setConfirmDeleteAllRejectedPromos(false);
      setAdminActionMsg(
        totalDeleted > 0
          ? `Permanently deleted ${totalDeleted} rejected promo code${totalDeleted === 1 ? '' : 's'} from the system.`
          : 'No rejected promo codes remain in the system.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'promo_codes');
    } finally {
      setDeletingRejectedPromosBatch(false);
    }
  };

  // Deep-scan Firestore for ALL clicked/unapproved promo codes (excluding rejected ones),
  // normalize any stuck/legacy/missing-timestamp promo docs & recover orphaned promo alerts,
  // and forward every single one into Admin Pending Approvals + Notification Alarm.
  const handleSyncAllPendingApprovals = async (silent = false) => {
    if (!isAuthorized || !user) return;
    setSyncingPendingApprovals(true);
    try {
      const [allPromosSnap, allPubPromosSnap, allAlertsSnap, subSnap, drvSnap] = await Promise.all([
        getDocs(query(collection(db, 'promo_codes'), limit(1000))),
        getDocs(query(collection(db, 'promo_codes_public'), limit(1000))),
        getDocs(query(collection(db, 'admin_alerts'), limit(500))),
        getDocs(
          query(
            collection(db, 'subscriptions'),
            where('status', 'in', ['pending', 'code_issued']),
            limit(200)
          )
        ),
        getDocs(query(collection(db, 'drivers'), where('status', '==', 'pending'), limit(200))),
      ]);

      const allPromos = allPromosSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PromoCodeRecord, 'id'>),
      }));
      const activePublicCodes = new Set<string>();
      allPubPromosSnap.forEach((d) => {
        const data = d.data() as { code?: string; status?: string };
        if (data.status === 'active') {
          activePublicCodes.add((data.code || d.id).toUpperCase());
        }
      });
      const existingAlerts = allAlertsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AdminAlert, 'id'>),
      }));

      const knownCodes = new Set<string>();
      const knownRequesterUids = new Set<string>();
      const rejectedCodes = new Set<string>();
      const rejectedUids = new Set<string>();

      for (const p of allPromos) {
        const upperCode = sanitizePromoCode(p.code || '');
        const bxCode = formatPromoCodeWithBX(upperCode);
        if (upperCode) knownCodes.add(upperCode);
        if (bxCode) knownCodes.add(bxCode);
        if (p.requesterUid) knownRequesterUids.add(p.requesterUid);
        if (isRejectedPromo(p)) {
          if (upperCode) rejectedCodes.add(upperCode);
          if (bxCode) rejectedCodes.add(bxCode);
          if (p.requesterUid) rejectedUids.add(p.requesterUid);
        }
      }

      const unreadPromoAlerts = existingAlerts.filter(
        (a) =>
          !a.read &&
          (a.alertType === 'promo_approval' ||
            (a.reason || '').toLowerCase().includes('promo code'))
      );

      let forwardedExistingCount = 0;
      let recoveredFromAlertsCount = 0;
      let backfilledAlertsCount = 0;
      const forwardList: PromoCodeRecord[] = [];

      // Pass 1: Normalize & forward every non-rejected, non-active promo doc in promo_codes
      for (const promo of allPromos) {
        if (isRejectedPromo(promo) || isActivePromo(promo)) {
          continue;
        }
        if (!shouldForwardPromoForApproval(promo, true)) {
          continue;
        }

        const bxCode = formatPromoCodeWithBX(promo.code || 'PROMOBX');
        const needsDocNormalization =
          promo.status !== 'pending' ||
          promo.code !== bxCode ||
          !promo.createdAt ||
          !promo.requesterPhone ||
          promo.requesterPhone.length < 6;

        let effectivePromo: PromoCodeRecord = promo;

        if (needsDocNormalization) {
          const normalized = buildNormalizedPendingPromoPayload(promo, {
            defaultDiscountPercent: appConfig.defaultPromoDiscountPercent,
            defaultCommissionZmw: appConfig.defaultPromoCommissionZmw,
          });
          if (normalized.requesterUid) {
            try {
              await setDoc(doc(db, 'promo_codes', promo.id), {
                ...normalized,
                createdAt: promo.createdAt || serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              forwardedExistingCount++;
              effectivePromo = {
                ...promo,
                ...normalized,
                status: 'pending',
                code: normalized.code,
              };
            } catch {
              // Keep surfacing in UI even if legacy doc cannot be normalized
            }
          }
        }

        forwardList.push(effectivePromo);

        // Ensure an unread Notification Alarm alert exists for every forwarded promo code
        const hasUnreadAlert = unreadPromoAlerts.some(
          (a) =>
            (effectivePromo.code && a.reason.includes(effectivePromo.code)) ||
            (effectivePromo.requesterUid && a.uid === effectivePromo.requesterUid)
        );
        if (!hasUnreadAlert && effectivePromo.requesterUid) {
          try {
            const safeEmail =
              effectivePromo.requesterEmail && effectivePromo.requesterEmail.trim().length >= 3
                ? effectivePromo.requesterEmail.trim().slice(0, 160)
                : 'creator@bexpress.zm';
            await addDoc(collection(db, 'admin_alerts'), {
              uid: effectivePromo.requesterUid,
              email: safeEmail,
              name: (effectivePromo.requesterName || 'Promo Creator').slice(0, 100),
              photoUrl: '',
              reason:
                `Forwarded promo code ${effectivePromo.code} pending approval — ${effectivePromo.requesterName} (${effectivePromo.socialPlatform} ${effectivePromo.socialHandle})`.slice(
                  0,
                  160
                ),
              alertType: 'promo_approval',
              read: false,
              createdAt: serverTimestamp(),
            });
            backfilledAlertsCount++;
          } catch {
            // Continue forwarding remaining codes
          }
        }
      }

      // Pass 2: Search historical promo_approval alerts for any clicked promo request
      // that never got saved to promo_codes (strictly skipping rejected or already-active codes)
      const recoveredCodesThisRun = new Set<string>();
      for (const alert of existingAlerts) {
        const parsed = parsePromoAlertForRecovery(alert);
        if (!parsed) continue;
        if (
          rejectedCodes.has(parsed.code) ||
          (alert.uid && rejectedUids.has(alert.uid)) ||
          activePublicCodes.has(parsed.code) ||
          knownCodes.has(parsed.code) ||
          (alert.uid && knownRequesterUids.has(alert.uid)) ||
          recoveredCodesThisRun.has(parsed.code)
        ) {
          continue;
        }
        if (!alert.uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(alert.uid)) continue;

        recoveredCodesThisRun.add(parsed.code);
        knownCodes.add(parsed.code);
        knownRequesterUids.add(alert.uid);

        const newPromoRef = doc(collection(db, 'promo_codes'));
        const normalized = buildNormalizedPendingPromoPayload(
          {
            requesterUid: alert.uid,
            requesterName: parsed.requesterName,
            requesterEmail: alert.email || '',
            requesterPhone: 'Pending Verify',
            momoNumber: 'Pending Verify',
            socialPlatform: parsed.socialPlatform,
            socialHandle: parsed.socialHandle,
            followersCount: 0,
            code: parsed.code,
            discountPercent: appConfig.defaultPromoDiscountPercent,
            commissionPerRideZmw: appConfig.defaultPromoCommissionZmw,
            paidOutZmw: 0,
            status: 'pending',
            reviewedByAdmin: '',
          },
          {
            defaultDiscountPercent: appConfig.defaultPromoDiscountPercent,
            defaultCommissionZmw: appConfig.defaultPromoCommissionZmw,
          }
        );

        try {
          await setDoc(newPromoRef, {
            ...normalized,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const recoveredRecord: PromoCodeRecord = {
            id: newPromoRef.id,
            ...normalized,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          forwardList.push(recoveredRecord);
          recoveredFromAlertsCount++;

          if (alert.read) {
            try {
              await addDoc(collection(db, 'admin_alerts'), {
                uid: alert.uid,
                email:
                  alert.email && alert.email.trim().length >= 3
                    ? alert.email.trim().slice(0, 160)
                    : 'creator@bexpress.zm',
                name: normalized.requesterName,
                photoUrl: (alert.photoUrl || '').slice(0, 500),
                reason:
                  `Recovered promo code ${normalized.code} pending approval — ${normalized.requesterName}`.slice(
                    0,
                    160
                  ),
                alertType: 'promo_approval',
                read: false,
                createdAt: serverTimestamp(),
              });
              backfilledAlertsCount++;
            } catch {
              // Ignore alert backfill error
            }
          }
        } catch {
          // Continue scanning remaining alerts
        }
      }

      const fetchedSubs = subSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SubscriptionRecord, 'id'>),
      }));
      const fetchedPendingDrivers = drvSnap.docs.map((d) => d.data() as DriverProfile);

      setPendingPromoCodes(forwardList);
      setPendingSubscriptions(fetchedSubs);
      if (fetchedPendingDrivers.length > 0) {
        setDrivers((prev) => {
          const map = new Map(prev.map((d) => [d.uid, d]));
          for (const pd of fetchedPendingDrivers) map.set(pd.uid, pd);
          return Array.from(map.values());
        });
      }

      const totalRecoveredOrNormalized = forwardedExistingCount + recoveredFromAlertsCount;
      if (!silent || totalRecoveredOrNormalized > 0 || backfilledAlertsCount > 0) {
        setAdminActionMsg(
          `Promo scan complete (rejected excluded): ${forwardList.length} pending promo code${forwardList.length === 1 ? '' : 's'} ready for approval` +
            (totalRecoveredOrNormalized > 0
              ? ` (${totalRecoveredOrNormalized} recovered & forwarded)`
              : '') +
            (backfilledAlertsCount > 0 ? ` · ${backfilledAlertsCount} alarm alert${backfilledAlertsCount === 1 ? '' : 's'} raised` : '') +
            ` · ${fetchedSubs.length} pending subscription${fetchedSubs.length === 1 ? '' : 's'} · ${fetchedPendingDrivers.length} pending driver${fetchedPendingDrivers.length === 1 ? '' : 's'}.`
        );
      }
    } catch (err) {
      if (!silent) {
        handleFirestoreError(err, OperationType.LIST, 'promo_codes');
      }
    } finally {
      setSyncingPendingApprovals(false);
    }
  };

  // Automatically scan & forward any missing/unapproved (non-rejected) promo codes once Admin signs in
  useEffect(() => {
    if (!isAuthorized || !user || autoPromoRecoveryRanRef.current) return;
    autoPromoRecoveryRanRef.current = true;
    void handleSyncAllPendingApprovals(true);
  }, [isAuthorized, user]);

  const handleRecordPromoPayout = async (
    promo: PromoCodeRecord,
    amountToPay: number,
    method: 'cash' | 'momo'
  ) => {
    const cleanAmount = Math.round(Number(amountToPay));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      setAdminActionMsg('Enter a payout amount greater than K0.');
      return;
    }
    try {
      await updateDoc(doc(db, 'promo_codes', promo.id), {
        paidOutZmw: Number(promo.paidOutZmw || 0) + cleanAmount,
        lastPayoutMethod: method,
        lastPayoutAmountZmw: cleanAmount,
        updatedAt: serverTimestamp(),
      });
      setPromoEdits((prev) => {
        const current = prev[promo.id];
        if (!current) return prev;
        return {
          ...prev,
          [promo.id]: { ...current, payoutInput: undefined },
        };
      });
      setAdminActionMsg(
        method === 'cash'
          ? `Recorded K${cleanAmount} CASH payout to ${promo.requesterName} (${promo.code}).`
          : `Recorded K${cleanAmount} MOBILE MONEY payout to ${promo.requesterName} (${promo.momoNumber}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `promo_codes/${promo.id}`);
    }
  };

  const handleSaveRideEdit = async (ride: RideRecord) => {
    const distanceKm = Math.max(0, Math.min(500, Number(rideEditDraft.distanceKm)));
    const priceZmw = Math.max(0, Math.min(10000, Math.round(Number(rideEditDraft.priceZmw))));
    const promoDiscountZmw = Math.max(0, Math.min(2000, Math.round(Number(rideEditDraft.promoDiscountZmw))));
    const promoCommissionZmw = Math.max(0, Math.min(500, Math.round(Number(rideEditDraft.promoCommissionZmw))));
    const trimmedEndedName = rideEditDraft.endedLocationName.trim().slice(0, 160);
    const updatePayload: Record<string, unknown> = {
      distanceKm,
      priceZmw,
      promoDiscountZmw,
      promoCommissionZmw,
      updatedAt: serverTimestamp(),
    };
    if (trimmedEndedName) {
      updatePayload.endedLocationName = trimmedEndedName;
      if (!Number.isFinite(ride.endedLat) || !Number.isFinite(ride.endedLng)) {
        updatePayload.endedLat = ride.dropoffLat;
        updatePayload.endedLng = ride.dropoffLng;
      }
    }
    try {
      await updateDoc(doc(db, 'rides', ride.id), updatePayload);
      setEditingRideId(null);
      setAdminActionMsg(`Updated ride for ${ride.customerName}: ${distanceKm} km · K${priceZmw}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${ride.id}`);
    }
  };

  const handleDeleteRide = async (ride: RideRecord) => {
    if (!isAuthorized) return;
    try {
      await deleteDoc(doc(db, 'rides', ride.id));
      setRides((prev) => prev.filter((r) => r.id !== ride.id));
      setConfirmDeleteRideId(null);
      if (editingRideId === ride.id) {
        setEditingRideId(null);
      }
      setAdminActionMsg(
        `Permanently deleted ${ride.status} ride record for ${ride.customerName}${ride.driverName ? ` / ${ride.driverName}` : ''}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `rides/${ride.id}`);
    }
  };

  const handleDeleteDriver = async (drv: DriverProfile) => {
    if (!isAuthorized) return;
    setDeletingDriverId(drv.uid);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'drivers', drv.uid));
      batch.delete(doc(db, 'drivers_public', drv.uid));
      await batch.commit();
      setConfirmDeleteDriverId(null);
      setAdminActionMsg(
        `Permanently deleted driver ${drv.name} (${drv.carPlate}) from the system.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `drivers/${drv.uid}`);
    } finally {
      setDeletingDriverId(null);
    }
  };

  const handleDeleteCustomer = async (cust: CustomerProfile) => {
    if (!isAuthorized) return;
    setDeletingCustomerUid(cust.uid);
    try {
      await deleteDoc(doc(db, 'users_customers', cust.uid));
      setConfirmDeleteCustomerUid(null);
      setAdminActionMsg(`Deleted customer login profile for ${cust.name} (${cust.email}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users_customers/${cust.uid}`);
    } finally {
      setDeletingCustomerUid(null);
    }
  };

  const handleDeleteSubscription = async (sub: SubscriptionRecord) => {
    if (!isAuthorized) return;
    setDeletingSubId(sub.id);
    try {
      await deleteDoc(doc(db, 'subscriptions', sub.id));
      setConfirmDeleteSubId(null);
      setAdminActionMsg(
        `Deleted ${sub.status} subscription log for ${sub.driverName} (${sub.planType === 'monthly' ? 'Monthly' : 'Weekly'} · K${sub.amountZmw}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `subscriptions/${sub.id}`);
    } finally {
      setDeletingSubId(null);
    }
  };

  const handleDeleteAllExpiredSubscriptions = async () => {
    if (!isAuthorized) return;
    const expiredList = subscriptions.filter(
      (s) =>
        s.status === 'expired' ||
        s.status === 'rejected' ||
        (s.status === 'active' && s.endDate <= nowMs)
    );
    if (expiredList.length === 0) return;
    setDeletingExpiredSubsBatch(true);
    try {
      const batch = writeBatch(db);
      for (const s of expiredList.slice(0, 450)) {
        batch.delete(doc(db, 'subscriptions', s.id));
      }
      await batch.commit();
      setConfirmDeleteAllExpiredSubs(false);
      setAdminActionMsg(
        `Deleted ${expiredList.length} expired/rejected subscription log${expiredList.length === 1 ? '' : 's'}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'subscriptions');
    } finally {
      setDeletingExpiredSubsBatch(false);
    }
  };

  const handleClearAllAlerts = async () => {
    if (!isAuthorized || adminAlerts.length === 0) return;
    setClearingAllAlerts(true);
    try {
      const batch = writeBatch(db);
      for (const a of adminAlerts.slice(0, 450)) {
        batch.delete(doc(db, 'admin_alerts', a.id));
      }
      await batch.commit();
      setConfirmClearAllAlerts(false);
      setAdminActionMsg(`Deleted ${adminAlerts.length} alert${adminAlerts.length === 1 ? '' : 's'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'admin_alerts');
    } finally {
      setClearingAllAlerts(false);
    }
  };

  // Permanently delete ALL cancelled rides directly from Firestore (not just the local 100-item slice) so they never reappear
  const handleDeleteAllCancelledRides = async () => {
    if (!isAuthorized) return;
    setDeletingCancelledBatch(true);
    try {
      let totalDeleted = 0;
      for (let round = 0; round < 10; round++) {
        const snap = await getDocs(
          query(collection(db, 'rides'), where('status', '==', 'cancelled'), limit(450))
        );
        if (snap.empty) break;
        const batch = writeBatch(db);
        for (const d of snap.docs) {
          batch.delete(doc(db, 'rides', d.id));
          totalDeleted++;
        }
        await batch.commit();
        if (snap.size < 450) break;
      }
      setRides((prev) => prev.filter((r) => r.status !== 'cancelled'));
      setConfirmDeleteAllCancelled(false);
      setAdminActionMsg(
        totalDeleted > 0
          ? `Permanently deleted all ${totalDeleted} cancelled ride${totalDeleted === 1 ? '' : 's'} from the system.`
          : 'No cancelled rides remain in the system.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'rides');
    } finally {
      setDeletingCancelledBatch(false);
    }
  };

  const handleAddHelperAdmin = async (
    emailInput: string,
    helperName?: string,
    markAlertId?: string
  ) => {
    if (!user?.email || !isMainAdmin) return;
    const emailLower = emailInput.trim().toLowerCase();
    if (!/^[^/\s]+@[^/\s]+\.[^/\s]+$/.test(emailLower) || emailLower.length > 160) {
      setAdminActionMsg('Enter a valid Google email address for the Helper Admin.');
      return;
    }
    if (emailLower === MAIN_ADMIN_EMAIL.toLowerCase()) {
      setAdminActionMsg('Main Admin is already permanently authorized.');
      return;
    }
    setSavingHelperAdmin(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'admins', emailLower), {
        email: emailLower,
        addedBy: user.email,
        role: 'admin',
        ...(helperName && helperName.trim() ? { name: helperName.trim().slice(0, 100) } : {}),
        createdAt: serverTimestamp(),
      });
      if (markAlertId) {
        batch.update(doc(db, 'admin_alerts', markAlertId), { read: true });
      }
      await batch.commit();
      setNewHelperAdminEmail('');
      setNewHelperAdminName('');
      setAdminActionMsg(
        `Added ${emailLower} as an authorized Helper Admin (full Admin access).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${emailLower}`);
    } finally {
      setSavingHelperAdmin(false);
    }
  };

  const handleRemoveHelperAdmin = async (emailToRemove: string) => {
    if (!isMainAdmin) return;
    const emailLower = emailToRemove.trim().toLowerCase();
    try {
      await deleteDoc(doc(db, 'admins', emailLower));
      setConfirmRemoveHelperAdminEmail(null);
      setAdminActionMsg(`Removed Helper Admin access for ${emailLower}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${emailLower}`);
    }
  };

  const handleSaveAppConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setSavingConfig(true);
    try {
      await setDoc(doc(db, 'settings', 'app_config'), {
        showIntroPage: Boolean(configDraft.showIntroPage),
        introTitle: configDraft.introTitle.trim() || 'B-Express · Nakonde Only',
        introSubtitle: configDraft.introSubtitle.trim() || 'Nakonde Town & Border Rides',
        introButtonText: configDraft.introButtonText.trim() || 'Enter B-Express Nakonde',
        homeTitle: configDraft.homeTitle.trim() || 'Your Nakonde Ride & Border Mobility Hub',
        homeSubtitle: configDraft.homeSubtitle.trim() || 'Book nearest cars or motorbikes in Nakonde.',
        promoBannerEnabled: Boolean(configDraft.promoBannerEnabled),
        promoBannerTitle: configDraft.promoBannerTitle.trim(),
        promoBannerText: configDraft.promoBannerText.trim(),
        requestRideButtonText: configDraft.requestRideButtonText.trim() || 'REQUEST RIDE',
        carButtonText: configDraft.carButtonText.trim() || 'Car Taxi',
        motoButtonText: configDraft.motoButtonText.trim() || 'Motorbike',
        truckButtonText: (configDraft.truckButtonText || '').trim() || 'Ride Truck',
        driverPortalButtonText: configDraft.driverPortalButtonText.trim() || 'Driver Portal',
        promoButtonText: configDraft.promoButtonText.trim() || 'Promo Codes',
        motorcyclesEnabled: Boolean(configDraft.motorcyclesEnabled),
        trucksEnabled: Boolean(configDraft.trucksEnabled ?? true),
        promoCodesEnabled: Boolean(configDraft.promoCodesEnabled),
        allowNewDriverSignups: Boolean(configDraft.allowNewDriverSignups),
        defaultPromoDiscountPercent: Number(configDraft.defaultPromoDiscountPercent || 10),
        defaultPromoCommissionZmw: Number(configDraft.defaultPromoCommissionZmw || 5),
        updatedBy: user.email,
        updatedAt: serverTimestamp(),
      });
      setAdminActionMsg('App buttons, Intro/Home pages, Promotions & Access settings saved live.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/app_config');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRejectSubscription = async (sub: SubscriptionRecord) => {
    if (!user?.email) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'subscriptions', sub.id), {
        status: 'rejected',
        approvedByAdmin: user.email,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers', sub.driverId), {
        subscriptionPlan: 'none',
        subscriptionStatus: 'none',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', sub.driverId), {
        subscriptionPlan: 'none',
        subscriptionStatus: 'none',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      for (const alert of adminAlerts) {
        if (
          !alert.read &&
          (alert.alertType === 'subscription_approval' ||
            alert.reason.toLowerCase().includes('subscription')) &&
          alert.uid === sub.driverId
        ) {
          batch.update(doc(db, 'admin_alerts', alert.id), { read: true });
        }
      }
      await batch.commit();
      onSubscriptionResolved?.(sub.id);
      setPendingSubscriptions((prev) => prev.filter((s) => s.id !== sub.id));
      setAdminActionMsg(`Rejected payment receipt for ${sub.driverName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `subscriptions/${sub.id}`);
    }
  };

  const handleMarkAlertRead = async (alertId: string) => {
    try {
      await updateDoc(doc(db, 'admin_alerts', alertId), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admin_alerts/${alertId}`);
    }
  };

  const handleDeleteAlert = async (alertId: string) => {
    try {
      await deleteDoc(doc(db, 'admin_alerts', alertId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admin_alerts/${alertId}`);
    }
  };

  const handleSavePricing = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setSavingPricing(true);
    try {
      await setDoc(doc(db, 'settings', 'pricing'), {
        baseFare: Number(priceDraft.baseFare),
        perKmRate: Number(priceDraft.perKmRate),
        withinTownFlat: Number(priceDraft.withinTownFlat),
        marketToBorderPrice: Number(priceDraft.marketToBorderPrice),
        townToTundumaPrice: Number(priceDraft.townToTundumaPrice),
        shortTripMin: Number(priceDraft.shortTripMin),
        shortTripMax: Number(priceDraft.shortTripMax),
        longTripMin: Number(priceDraft.longTripMin),
        longTripMax: Number(priceDraft.longTripMax),
        motorcycleDiscountRatio: Number(priceDraft.motorcycleDiscountRatio ?? 0.7),
        // Separate Vehicle (Car) tier multipliers
        carEconomyMultiplier: Number(priceDraft.carEconomyMultiplier ?? 0.85),
        carComfortMultiplier: Number(priceDraft.carComfortMultiplier ?? 1.0),
        carExecutiveMultiplier: Number(priceDraft.carExecutiveMultiplier ?? 1.45),
        // Separate Motorbike rate segment & tier multipliers
        motoBaseFare: Number(priceDraft.motoBaseFare ?? 15),
        motoPerKmRate: Number(priceDraft.motoPerKmRate ?? 5),
        motoWithinTownFlat: Number(priceDraft.motoWithinTownFlat ?? 20),
        motoMarketToBorderPrice: Number(priceDraft.motoMarketToBorderPrice ?? 25),
        motoBudgetMultiplier: Number(priceDraft.motoBudgetMultiplier ?? 1.0),
        motoExpressMultiplier: Number(priceDraft.motoExpressMultiplier ?? 1.35),
        // Separate Ride Trucks (Goods & Cargo) rate segment & tier multipliers
        truckBaseFare: Number(priceDraft.truckBaseFare ?? 80),
        truckPerKmRate: Number(priceDraft.truckPerKmRate ?? 25),
        truckWithinTownFlat: Number(priceDraft.truckWithinTownFlat ?? 120),
        truckMarketToBorderPrice: Number(priceDraft.truckMarketToBorderPrice ?? 180),
        truckPickupMultiplier: Number(priceDraft.truckPickupMultiplier ?? 1.0),
        truckCanterMultiplier: Number(priceDraft.truckCanterMultiplier ?? 1.65),
        truckHeavyMultiplier: Number(priceDraft.truckHeavyMultiplier ?? 2.6),
        // Peak Hours segment (+5% default)
        peakHoursEnabled: Boolean(priceDraft.peakHoursEnabled ?? true),
        peakHoursForceActive: Boolean(priceDraft.peakHoursForceActive ?? false),
        peakMorningStartHour: Number(priceDraft.peakMorningStartHour ?? 7),
        peakMorningEndHour: Number(priceDraft.peakMorningEndHour ?? 9),
        peakEveningStartHour: Number(priceDraft.peakEveningStartHour ?? 17),
        peakEveningEndHour: Number(priceDraft.peakEveningEndHour ?? 20),
        peakSurchargePercent: Number(priceDraft.peakSurchargePercent ?? 5),
        // Subscriptions & Admin contact
        weeklySubscriptionZmw: Number(priceDraft.weeklySubscriptionZmw),
        monthlySubscriptionZmw: Number(priceDraft.monthlySubscriptionZmw ?? 350),
        motoWeeklySubscriptionZmw: Number(priceDraft.motoWeeklySubscriptionZmw ?? 60),
        motoMonthlySubscriptionZmw: Number(priceDraft.motoMonthlySubscriptionZmw ?? 200),
        truckWeeklySubscriptionZmw: Number(priceDraft.truckWeeklySubscriptionZmw ?? 150),
        truckMonthlySubscriptionZmw: Number(priceDraft.truckMonthlySubscriptionZmw ?? 500),
        adminMomoNumber: priceDraft.adminMomoNumber.trim() || ADMIN_CONTACT_PHONE,
        adminMomoName: priceDraft.adminMomoName.trim() || 'B-Express Nakonde Admin',
        updatedBy: user.email,
        updatedAt: serverTimestamp(),
      });
      setAdminActionMsg(
        'Motorbikes, Taxi Cars, Ride Trucks, Peak Hours (+' +
          Number(priceDraft.peakSurchargePercent ?? 5) +
          '%), and subscription rates updated live.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/pricing');
    } finally {
      setSavingPricing(false);
    }
  };

  if (!user) {
    return (
      <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-blue-200 rounded-3xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-blue-200 shadow-sm flex items-center justify-center p-2">
            <RealIcon name="shield" alt="Admin Access" tile={false} className="w-12 h-12" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-blue-950">Admin Restricted Access</h2>
            <p className="text-sm text-slate-600 mt-2">
              Only the Main Admin (<span className="font-mono font-semibold text-blue-900">{MAIN_ADMIN_EMAIL}</span>) or an authorized Helper Admin email added by Main Admin can access this panel. Other attempts are logged under Notification Alarm &amp; Alerts.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm rounded-xl transition-colors"
          >
            Sign In with Admin Google Account
          </button>
        </div>
      </div>
    );
  }

  if (checkingAuth) {
    return (
      <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6 text-sm font-semibold text-blue-700">
        Verifying B-Express Admin credentials...
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6 overflow-y-auto">
        <div className="max-w-md w-full bg-white border-2 border-red-200 rounded-3xl p-7 text-center space-y-5 shadow-sm">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white border-2 border-red-200 shadow-xs flex items-center justify-center p-2">
            <RealIcon name="shield" alt="Restricted" tile={false} className="w-12 h-12" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-red-700">Access Denied - Not an Admin</h2>
            <p className="text-sm text-slate-600 mt-2">
              Signed in as <span className="font-mono font-semibold text-slate-900">{user.email}</span>. This account is not authorized for the B-Express Admin Panel. Ask the Main Admin (<span className="font-mono font-semibold text-blue-900">{MAIN_ADMIN_EMAIL}</span>) to add your email under Helper Admins if needed.
            </p>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm rounded-xl transition-colors"
          >
            Sign Out &amp; Switch Account
          </button>
        </div>
      </div>
    );
  }

  const activeSection: AdminSection =
    section === 'admins' && !isMainAdmin ? 'overview' : section;

  const filteredSubs = subscriptions.filter((s) => {
    if (subFilter === 'pending') return s.status === 'pending' || s.status === 'code_issued';
    if (subFilter === 'active') return s.status === 'active' && s.endDate > nowMs;
    return s.status === 'expired' || (s.status === 'active' && s.endDate <= nowMs) || s.status === 'rejected';
  });

  const pendingApprovalsTotal =
    allPendingPromos.length + kpis.pendingPayments + kpis.pendingDriverApprovals;
  const totalNotificationAlarmCount = pendingApprovalsTotal + kpis.unreadAlerts;

  const sidebarItems: { id: AdminSection; label: string; icon: RealIconName; alertCount?: number }[] = [
    { id: 'overview', label: 'Overview & Map', icon: 'home' },
    {
      id: 'alerts',
      label: `Notification Alarm (${totalNotificationAlarmCount})`,
      icon: 'shield',
      alertCount: totalNotificationAlarmCount,
    },
    {
      id: 'subscriptions',
      label: `Subscriptions (${kpis.pendingPayments})`,
      icon: 'cash',
      alertCount: kpis.pendingPayments,
    },
    {
      id: 'promos',
      label: `Promo Codes (${allPendingPromos.length})`,
      icon: 'promoGift',
      alertCount: allPendingPromos.length,
    },
    {
      id: 'drivers',
      label: `Drivers (${kpis.pendingDriverApprovals})`,
      icon: 'car',
      alertCount: kpis.pendingDriverApprovals,
    },
    {
      id: 'adverts',
      label: `Home Adverts (${homepageAdverts.filter((a) => a.status === 'active' && a.endDate > nowMs).length})`,
      icon: 'star',
    },
    { id: 'rides', label: 'Rides & Pickups', icon: 'moto' },
    { id: 'rankings', label: 'Weekly Top Drivers', icon: 'star' },
    { id: 'pricing', label: 'Rates & Peak Hours', icon: 'clock' },
    { id: 'app_controls', label: 'App Controls CMS', icon: 'settings' },
    ...(isMainAdmin
      ? [
          {
            id: 'admins' as const,
            label: `Admin & Helpers (${helperAdmins.length})`,
            icon: 'phone' as const,
          },
        ]
      : []),
  ];

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full overflow-hidden bg-blue-50/30">
      {/* Admin Sidebar */}
      <aside className="lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-blue-100 p-3 lg:p-4 flex lg:flex-col gap-1.5 overflow-x-auto shrink-0">
        {sidebarItems.map((item) => {
          const active = activeSection === item.id;
          const hasAlarm = (item.alertCount || 0) > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-700 text-white shadow-sm'
                  : hasAlarm && item.id === 'alerts'
                    ? 'bg-red-50 text-red-900 border border-red-300 hover:bg-red-100'
                    : 'text-blue-950 hover:bg-blue-50'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <RealIcon name={item.icon} alt={item.label} className="w-5 h-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {hasAlarm && !active && (
                <span className="px-1.5 py-0.5 rounded-md bg-red-600 text-white font-mono text-[10px] font-extrabold leading-none">
                  {item.alertCount}
                </span>
              )}
            </button>
          );
        })}
      </aside>

      {/* Main Admin Workspace */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
        {adminActionMsg && (
          <div className="bg-blue-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center justify-between shadow-sm">
            <span>{adminActionMsg}</span>
            <button type="button" onClick={() => setAdminActionMsg(null)} className="p-1">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Unified Live Notification Alarm for EVERYTHING Needing Admin Approval */}
        {(pendingApprovalsTotal > 0 || kpis.unreadAlerts > 0) && (
          <div className="bg-red-50 border-2 border-red-400 rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-red-950">
                <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-red-950">
                    Notification Alarm — {pendingApprovalsTotal} Pending Approval{pendingApprovalsTotal === 1 ? '' : 's'}
                    {kpis.unreadAlerts > 0 ? ` · ${kpis.unreadAlerts} Unread Alert${kpis.unreadAlerts === 1 ? '' : 's'}` : ''}
                  </div>
                  <div className="text-[11px] font-semibold text-red-800">
                    Every promo code request, driver subscription, and driver registration needing approval appears here instantly.
                  </div>
                </div>
              </div>
              {activeSection !== 'alerts' && (
                <button
                  type="button"
                  onClick={() => setSection('alerts')}
                  className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold rounded-xl shrink-0"
                >
                  Open Notification Alarm
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {allPendingPromos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('promos');
                    setPromoFilter('pending');
                  }}
                  className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-950 font-extrabold rounded-xl inline-flex items-center gap-1.5"
                >
                  <span>Promo Codes Pending: {allPendingPromos.length}</span>
                </button>
              )}
              {kpis.pendingPayments > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('subscriptions');
                    setSubFilter('pending');
                  }}
                  className="px-3 py-1.5 bg-blue-100 hover:bg-blue-200 border border-blue-400 text-blue-950 font-extrabold rounded-xl inline-flex items-center gap-1.5"
                >
                  <span>Driver Subscriptions Pending: {kpis.pendingPayments}</span>
                </button>
              )}
              {kpis.pendingDriverApprovals > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('drivers');
                    setDriverFilter('pending');
                  }}
                  className="px-3 py-1.5 bg-emerald-100 hover:bg-emerald-200 border border-emerald-400 text-emerald-950 font-extrabold rounded-xl inline-flex items-center gap-1.5"
                >
                  <span>New Drivers Pending: {kpis.pendingDriverApprovals}</span>
                </button>
              )}
            </div>

            {/* Instant 1-Click Promo Code Approvals right inside the Alarm */}
            {allPendingPromos.length > 0 && activeSection !== 'promos' && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-red-200">
                <span className="text-[11px] font-extrabold text-red-900">
                  Instant Promo Approvals:
                </span>
                {allPendingPromos.slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    className="inline-flex items-center gap-2 bg-white border border-amber-300 rounded-xl px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-mono font-extrabold text-blue-950">{p.code}</span>
                    <span className="text-slate-500 text-[11px]">{p.requesterName}</span>
                    <button
                      type="button"
                      onClick={() => void handlePromoStatus(p, 'active')}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold rounded-lg inline-flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" />
                      Approve Now
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Admin KPI Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Total Customers</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-950 mt-1">
              {kpis.totalCustomers}
            </div>
          </div>
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Drivers (Bikes, Cars &amp; Trucks)</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-950 mt-1">
              {kpis.totalDrivers}
            </div>
          </div>
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Activated Drivers</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-700 mt-1">
              {kpis.activeDriversCount}{' '}
              <span className="text-xs font-semibold text-slate-500">
                ({kpis.onlineCount} online)
              </span>
            </div>
          </div>
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Clients Picked Up</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
              {kpis.totalPickedUp}{' '}
              <span className="text-xs font-semibold text-slate-500">
                ({kpis.pickedUpActiveCount} active)
              </span>
            </div>
          </div>
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Fleet Fares (Admin)</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-950 mt-1">
              K{kpis.totalRideRevenueZmw}
            </div>
          </div>
          <div className="bg-white border border-emerald-200 rounded-2xl p-4 bg-emerald-50/30">
            <div className="text-xs font-semibold text-emerald-800">Subscriptions Revenue</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
              K{kpis.totalCashSubsZmw}
            </div>
          </div>
        </div>

        {/* Section 1: Overview & Live Nakonde Fleet Map */}
        {activeSection === 'overview' && (() => {
          const onlineMotos = onlineDriversPublic.filter((d) => d.vehicleType === 'motorcycle');
          const onlineCars = onlineDriversPublic.filter((d) => d.vehicleType === 'car');
          const onlineTrucks = onlineDriversPublic.filter((d) => d.vehicleType === 'truck');

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-blue-950">
                    Live Nakonde Fleet Map ({onlineDriversPublic.length} Online)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Live motorbike, taxi car &amp; ride truck positions with driver names and online counts per place.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-900">
                    <RealIcon name="moto" alt="Motorbikes" tile={false} className="w-4 h-4 rounded-full" />
                    <span>{onlineMotos.length} Moto</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-900">
                    <RealIcon name="car" alt="Taxi Cars" tile={false} className="w-4 h-4 rounded-full" />
                    <span>{onlineCars.length} Car</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900">
                    <RealIcon name="truck" alt="Ride Trucks" tile={false} className="w-4 h-4 rounded-full" />
                    <span>{onlineTrucks.length} Truck</span>
                  </span>
                </div>
              </div>
              <div className="h-[460px] rounded-2xl overflow-hidden border border-blue-200 bg-white">
                <NakondeMap
                  userLocation={null}
                  pickup={null}
                  dropoff={null}
                  onlineDrivers={onlineDriversPublic}
                  showDriverNamesOnMap={true}
                  focusTarget={adminMapFocus}
                  showAllLandmarks={true}
                />
              </div>
              {onlineDriversPublic.length > 0 && (
                <div className="bg-white border border-blue-100 rounded-2xl p-3 space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-900">
                    Online Drivers on Map (Tap to Focus)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {onlineDriversPublic.map((drv) => {
                      const iconName =
                        drv.vehicleType === 'truck'
                          ? 'truck'
                          : drv.vehicleType === 'motorcycle'
                            ? 'moto'
                            : 'car';
                      return (
                        <button
                          key={drv.uid}
                          type="button"
                          onClick={() => setAdminMapFocus({ lat: drv.lat, lng: drv.lng })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50/70 hover:bg-blue-100 border border-blue-200 text-xs font-bold text-blue-950 transition-colors"
                        >
                          <RealIcon name={iconName} alt={drv.displayName} tile={false} className="w-4 h-4 rounded-full" />
                          <span>{drv.displayName}</span>
                          <span className="font-mono text-[10px] text-slate-600">{drv.carPlate}</span>
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Section 2: Driver Subscription Requests & Instant Activation */}
        {activeSection === 'subscriptions' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-blue-950">
                  Driver Subscriptions &amp; Instant Activation
                </h2>
                <p className="text-xs text-slate-500">
                  Car: K{pricing.weeklySubscriptionZmw}/7d · K{pricing.monthlySubscriptionZmw ?? 350}/30d | Motorbike: K{pricing.motoWeeklySubscriptionZmw ?? 60}/7d · K{pricing.motoMonthlySubscriptionZmw ?? 200}/30d | Ride Truck: K{pricing.truckWeeklySubscriptionZmw ?? 150}/7d · K{pricing.truckMonthlySubscriptionZmw ?? 500}/30d. Clicking Accept &amp; Activate immediately activates the driver on their chosen plan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const pendingSubCount = subscriptions.filter(
                    (s) => s.status === 'pending' || s.status === 'code_issued'
                  ).length;
                  const activeSubCount = subscriptions.filter(
                    (s) => s.status === 'active' && s.endDate > nowMs
                  ).length;
                  const expiredSubCount = subscriptions.filter(
                    (s) =>
                      s.status === 'expired' ||
                      s.status === 'rejected' ||
                      (s.status === 'active' && s.endDate <= nowMs)
                  ).length;
                  return (
                    <>
                      <div className="flex items-center gap-1 p-1 bg-blue-100/70 rounded-xl">
                        {[
                          { id: 'pending', label: `Asking (${pendingSubCount})` },
                          { id: 'active', label: `Active (${activeSubCount})` },
                          { id: 'expired', label: `Expired (${expiredSubCount})` },
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() =>
                              setSubFilter(tab.id as 'pending' | 'active' | 'expired')
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                              subFilter === tab.id ? 'bg-blue-700 text-white shadow-sm' : 'text-blue-900'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {expiredSubCount > 0 && (
                        confirmDeleteAllExpiredSubs ? (
                          <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                            <button
                              type="button"
                              disabled={deletingExpiredSubsBatch}
                              onClick={() => void handleDeleteAllExpiredSubscriptions()}
                              className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {deletingExpiredSubsBatch
                                ? 'Deleting...'
                                : `Confirm Delete ${expiredSubCount} Expired`}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAllExpiredSubs(false)}
                              className="px-2 py-1 text-xs font-bold text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAllExpiredSubs(true)}
                            className="px-3 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Expired Logs ({expiredSubCount})
                          </button>
                        )
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            {filteredSubs.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                No {subFilter} subscription records found.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredSubs.map((sub) => {
                  const requestedPlan: SubscriptionPlan =
                    sub.planType === 'monthly' ? 'monthly' : 'weekly';
                  const matchedPlan: SubscriptionPlan = matchedPlanEdits[sub.id] || requestedPlan;
                  const matchingDriver = drivers.find((d) => d.uid === sub.driverId);
                  const isSubExpiredOrRejected =
                    sub.status === 'expired' ||
                    sub.status === 'rejected' ||
                    (sub.status === 'active' && sub.endDate <= nowMs);
                  const driverCurrentlyActive = matchingDriver
                    ? matchingDriver.status === 'active' &&
                      isSubscriptionCurrentlyActive(
                        matchingDriver.subscriptionStatus,
                        matchingDriver.subscriptionEndDate,
                        nowMs
                      )
                    : false;

                  return (
                    <div
                      key={sub.id}
                      className={`bg-white border rounded-2xl p-4 space-y-3 ${
                        isSubExpiredOrRejected ? 'border-red-200' : 'border-blue-100'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-extrabold text-blue-950">
                              {sub.driverName}
                            </h3>
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-extrabold uppercase">
                              {requestedPlan === 'monthly' ? 'Monthly · 30 Days' : 'Weekly · 7 Days'}
                            </span>
                            {sub.vehicleType && (
                              <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-extrabold uppercase">
                                {formatVehicleTypeLabel(sub.vehicleType)}
                              </span>
                            )}
                            {isSubExpiredOrRejected && (
                              <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-extrabold uppercase">
                                {sub.status === 'rejected' ? 'Rejected' : 'Expired'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {sub.driverPhone} · {sub.driverCar}
                          </p>
                        </div>
                        <span className="font-mono font-extrabold text-sm text-blue-950">
                          K{sub.amountZmw}
                        </span>
                      </div>

                      <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-3 text-xs space-y-1">
                        <div>
                          <span className="font-semibold">Driver Selected Plan:</span>{' '}
                          <span className="font-extrabold text-blue-950">
                            {requestedPlan === 'monthly'
                              ? 'Monthly Subscription (30 Days)'
                              : 'Weekly Subscription (7 Days)'}
                          </span>
                        </div>
                        {sub.promoCode && (
                          <div className="text-emerald-800 font-semibold">
                            Promo Code Applied:{' '}
                            <span className="font-mono font-bold">{sub.promoCode}</span> (-K
                            {sub.promoDiscountZmw || 0})
                          </div>
                        )}
                        {sub.status === 'active' && sub.endDate > nowMs && (
                          <div className="text-emerald-700 font-bold font-mono tabular-nums">
                            {formatSubscriptionCountdown(sub.endDate, nowMs)}
                          </div>
                        )}
                        {sub.endDate > 0 && (
                          <div className="text-slate-500">
                            {isSubExpiredOrRejected ? 'Expired on:' : 'Ends:'}{' '}
                            {new Date(sub.endDate).toLocaleString()}
                          </div>
                        )}
                      </div>

                      {sub.status === 'active' && sub.endDate > nowMs && matchingDriver && (
                        <SubscriptionCalendar
                          driverStatus={matchingDriver.status}
                          subscriptionStatus={matchingDriver.subscriptionStatus}
                          subscriptionPlan={matchingDriver.subscriptionPlan}
                          startDate={matchingDriver.subscriptionStartDate}
                          endDate={matchingDriver.subscriptionEndDate}
                          nowMs={nowMs}
                          compact={true}
                        />
                      )}

                      {(sub.status === 'pending' || sub.status === 'code_issued') && (
                        <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-3 space-y-2.5">
                          <div className="text-[11px] font-extrabold text-blue-950">
                            Asking for Subscription · Selected Plan in Driver Panel:
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(['weekly', 'monthly'] as SubscriptionPlan[]).map((planOpt) => {
                              const active = matchedPlan === planOpt;
                              const isDriverChoice = requestedPlan === planOpt;
                              return (
                                <button
                                  key={planOpt}
                                  type="button"
                                  onClick={() =>
                                    setMatchedPlanEdits((prev) => ({
                                      ...prev,
                                      [sub.id]: planOpt,
                                    }))
                                  }
                                  className={`p-2 rounded-lg border text-left text-[11px] font-bold transition-colors ${
                                    active
                                      ? 'bg-blue-700 text-white border-blue-700'
                                      : 'bg-white text-blue-950 border-blue-200'
                                  }`}
                                >
                                  <div>
                                    {planOpt === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)'}
                                  </div>
                                  {isDriverChoice && (
                                    <div
                                      className={`text-[10px] font-semibold ${
                                        active ? 'text-blue-100' : 'text-emerald-700'
                                      }`}
                                    >
                                      ✓ Chosen by Driver
                                    </div>
                                  )}
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleRejectSubscription(sub)}
                              className="min-h-[40px] border border-red-200 bg-white text-red-700 hover:bg-red-50 rounded-xl text-xs font-bold"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={activatingDriverId === sub.driverId}
                              onClick={() => void handleAcceptAndActivateSubscription(sub)}
                              className="min-h-[40px] px-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold"
                            >
                              {activatingDriverId === sub.driverId
                                ? 'Activating...'
                                : 'Accept & Activate Driver'}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Admin Delete Provisions for Subscription Logs & Expired Drivers */}
                      {isAuthorized && (
                        <div className="pt-2 border-t border-blue-100 flex flex-wrap items-center justify-between gap-2">
                          {isSubExpiredOrRejected && matchingDriver && !driverCurrentlyActive ? (
                            confirmDeleteDriverId === matchingDriver.uid ? (
                              <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-300 rounded-lg px-2 py-1">
                                <button
                                  type="button"
                                  disabled={deletingDriverId === matchingDriver.uid}
                                  onClick={() => void handleDeleteDriver(matchingDriver)}
                                  className="px-2 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded text-[11px] font-extrabold whitespace-nowrap"
                                >
                                  {deletingDriverId === matchingDriver.uid
                                    ? 'Deleting...'
                                    : 'Confirm Delete Driver'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteDriverId(null)}
                                  className="px-1.5 py-1 text-[11px] font-bold text-slate-600"
                                >
                                  Keep
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDriverId(matchingDriver.uid)}
                                className="px-2.5 py-1.5 bg-amber-50 hover:bg-red-600 text-amber-900 hover:text-white border border-amber-300 hover:border-red-600 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                title="Delete expired driver from system or leave them kept to renew later"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete Expired Driver
                              </button>
                            )
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {isSubExpiredOrRejected
                                ? matchingDriver
                                  ? 'Driver renewed & kept'
                                  : 'Driver removed from system'
                                : 'Top Admin Log Control'}
                            </span>
                          )}

                          {confirmDeleteSubId === sub.id ? (
                            <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1 ml-auto">
                              <button
                                type="button"
                                disabled={deletingSubId === sub.id}
                                onClick={() => void handleDeleteSubscription(sub)}
                                className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded text-[11px] font-extrabold whitespace-nowrap"
                              >
                                {deletingSubId === sub.id ? 'Deleting...' : 'Confirm Delete Log'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSubId(null)}
                                className="px-1.5 py-1 text-[11px] font-bold text-slate-600"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSubId(sub.id)}
                              className="px-2.5 py-1.5 bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ml-auto whitespace-nowrap transition-colors"
                              title="Delete subscription log"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete Log
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 3: Driver Management -> Instant Activation Matching Driver's Selected Plan */}
        {activeSection === 'drivers' && (() => {
          const activeDriversCount = drivers.filter(
            (d) =>
              d.status === 'active' &&
              isSubscriptionCurrentlyActive(d.subscriptionStatus, d.subscriptionEndDate, nowMs)
          ).length;
          const expiredDriversCount = drivers.filter(
            (d) =>
              d.status === 'blocked' ||
              d.subscriptionStatus === 'expired' ||
              (d.subscriptionStatus === 'active' && d.subscriptionEndDate <= nowMs)
          ).length;
          const pendingDriversCount = drivers.length - activeDriversCount - expiredDriversCount;
          const visibleDrivers = drivers.filter((d) => {
            const isAct =
              d.status === 'active' &&
              isSubscriptionCurrentlyActive(d.subscriptionStatus, d.subscriptionEndDate, nowMs);
            const isExp =
              d.status === 'blocked' ||
              d.subscriptionStatus === 'expired' ||
              (d.subscriptionStatus === 'active' && d.subscriptionEndDate <= nowMs);
            if (driverFilter === 'active') return isAct;
            if (driverFilter === 'expired') return isExp;
            if (driverFilter === 'pending') return !isAct && !isExp;
            return true;
          });

          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-blue-950">
                  Nakonde Drivers &amp; Subscription Activation ({drivers.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Activate weekly (7-day) or monthly (30-day) drivers, keep or renew expired drivers, suspend drivers, or permanently delete any driver with confirmation.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-blue-100/70 rounded-xl">
                {(
                  [
                    { id: 'all', label: `All (${drivers.length})` },
                    { id: 'active', label: `Active (${activeDriversCount})` },
                    { id: 'pending', label: `Pending (${Math.max(0, pendingDriversCount)})` },
                    { id: 'expired', label: `Expired / Suspended (${expiredDriversCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDriverFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      driverFilter === tab.id ? 'bg-blue-700 text-white shadow-sm' : 'text-blue-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            {visibleDrivers.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                No drivers match this filter.
              </div>
            ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {visibleDrivers.map((drv) => {
                const subValid = isSubscriptionCurrentlyActive(
                  drv.subscriptionStatus,
                  drv.subscriptionEndDate,
                  nowMs
                );
                const isActivatedDriver = drv.status === 'active' && subValid;
                const isMoto = drv.vehicleType === 'motorcycle';
                const isTruck = drv.vehicleType === 'truck';
                const vehType: VehicleType = isTruck ? 'truck' : isMoto ? 'motorcycle' : 'car';
                const drvWeeklyFee = getSubscriptionAmountZmw('weekly', pricing, vehType);
                const drvMonthlyFee = getSubscriptionAmountZmw('monthly', pricing, vehType);
                const pendingSubForDriver = subscriptions.find(
                  (s) =>
                    s.driverId === drv.uid &&
                    (s.status === 'pending' || s.status === 'code_issued')
                );
                const isBlockedOrExpired =
                  drv.status === 'blocked' || drv.subscriptionStatus === 'expired';
                const driverSelectedPlan: SubscriptionPlan | null = pendingSubForDriver
                  ? pendingSubForDriver.planType === 'monthly'
                    ? 'monthly'
                    : 'weekly'
                  : drv.subscriptionPlan === 'monthly'
                    ? 'monthly'
                    : drv.subscriptionPlan === 'weekly'
                      ? 'weekly'
                      : null;
                const planLabel =
                  drv.subscriptionPlan === 'monthly'
                    ? 'Monthly (30d)'
                    : drv.subscriptionPlan === 'weekly'
                      ? 'Weekly (7d)'
                      : 'No Plan';

                const flow = activationFlow[drv.uid] ?? {};
                const selectedFee = flow.plan
                  ? getSubscriptionAmountZmw(flow.plan, pricing, vehType)
                  : drvWeeklyFee;

                const pendingRequestedPlan: SubscriptionPlan =
                  pendingSubForDriver?.planType === 'monthly' ? 'monthly' : 'weekly';
                const pendingMatchedPlan: SubscriptionPlan = pendingSubForDriver
                  ? matchedPlanEdits[pendingSubForDriver.id] || pendingRequestedPlan
                  : 'weekly';

                // Admin-Only Driver Earnings & Subscription Totals
                const drvCompletedRides = rides.filter(
                  (r) => r.driverId === drv.uid && r.status === 'completed'
                );
                const drvRideEarningsZmw = drvCompletedRides.reduce(
                  (sum, r) => sum + (r.priceZmw || 0),
                  0
                );
                const drvPaidSubsZmw = subscriptions
                  .filter(
                    (s) =>
                      s.driverId === drv.uid &&
                      (s.status === 'active' || s.status === 'expired')
                  )
                  .reduce((sum, s) => sum + (s.amountZmw || 0), 0);

                return (
                  <div
                    key={drv.uid}
                    className={`bg-white rounded-2xl p-4 space-y-3 border ${
                      isActivatedDriver
                        ? 'border-emerald-300'
                        : isBlockedOrExpired
                          ? 'border-red-300'
                          : 'border-blue-100'
                    }`}
                  >
                    {/* Activated Driver / Expired / Inactive Status Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-blue-50">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-extrabold uppercase tracking-wide ${
                          isActivatedDriver
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : isBlockedOrExpired
                              ? 'bg-red-100 text-red-900 border border-red-300'
                              : 'bg-blue-100 text-blue-900 border border-blue-200'
                        }`}
                      >
                        <RealIcon name="shield" alt="Status" className="w-4 h-4 shrink-0" />
                        {isActivatedDriver
                          ? 'ACTIVATED DRIVER'
                          : isBlockedOrExpired
                            ? 'SUBSCRIPTION DONE · DEACTIVATED'
                            : drv.subscriptionStatus === 'pending' ||
                                drv.subscriptionStatus === 'code_issued'
                              ? 'ASKING FOR SUBSCRIPTION'
                              : 'INACTIVE · NEEDS ACTIVATION'}
                      </span>

                      <div className="text-[11px] font-mono font-bold text-blue-950">
                        Admin Earnings View: K{drvRideEarningsZmw} fares · K{drvPaidSubsZmw} subs
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <img
                        src={drv.driverPhoto || DEFAULT_DRIVER_PHOTO}
                        alt={drv.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover border-2 border-blue-500 shrink-0"
                      />
                      <img
                        src={drv.carPhoto || DEFAULT_CAR_PHOTO}
                        alt={drv.carModel}
                        referrerPolicy="no-referrer"
                        className="w-16 h-12 rounded-xl object-cover border border-blue-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-extrabold text-blue-950 truncate">
                            {drv.name}
                          </h3>
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 text-[10px] font-bold shrink-0">
                            <RealIcon
                              name={isTruck ? 'truck' : isMoto ? 'moto' : 'car'}
                              alt={formatVehicleTypeLabel(vehType)}
                              className="w-5 h-3.5"
                            />
                            {formatVehicleTypeLabel(vehType)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 truncate">
                          {drv.carModel} · <span className="font-mono font-bold">{drv.carPlate}</span>
                        </p>
                        <p className="text-xs text-slate-500 font-mono">
                          {drv.phone} · MoMo: {drv.momoNumber}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {drv.status === 'active' && subValid && drv.isOnline ? (
                            drv.isBusy ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                On Mission · Busy
                              </span>
                            ) : drv.isMoving ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-sky-100 text-sky-900 text-[10px] font-extrabold">
                                Moving ({drv.speedKmh ?? 0} km/h)
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                                Free &amp; Parked · Dispatch Ready
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                              Offline
                            </span>
                          )}
                          {drv.referralPromoCode && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-mono font-bold">
                              <RealIcon name="promoGift" alt="Promo" className="w-4 h-4" />
                              Promo Used: {drv.referralPromoCode}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-blue-50/40 border border-blue-100 rounded-xl p-2.5">
                      <div>
                        <span className="text-slate-500">NRC:</span>{' '}
                        <span className="font-mono font-semibold">{drv.nrc}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">License:</span>{' '}
                        <span className="font-mono font-semibold">{drv.licenseNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Completed Trips:</span>{' '}
                        <span className="font-mono font-bold text-blue-950">{drvCompletedRides.length}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">{planLabel}:</span>{' '}
                        <span className="font-mono font-bold text-blue-950">
                          {subValid
                            ? formatSubscriptionCountdown(drv.subscriptionEndDate, nowMs)
                            : drv.subscriptionStatus.toUpperCase()}
                        </span>
                      </div>
                    </div>

                    <SubscriptionCalendar
                      driverStatus={drv.status}
                      subscriptionStatus={drv.subscriptionStatus}
                      subscriptionPlan={drv.subscriptionPlan}
                      startDate={drv.subscriptionStartDate}
                      endDate={drv.subscriptionEndDate}
                      nowMs={nowMs}
                      compact={true}
                    />

                    {/* Expired Subscription Prompt */}
                    {isBlockedOrExpired && (
                      <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-[11px] font-semibold text-red-900">
                        Subscription days finished — driver was automatically deactivated. Click <span className="font-extrabold">Activate Driver</span> below to immediately reactivate and start counting days again.
                      </div>
                    )}

                    {/* Driver Asking for Subscription -> 1-Click Accept & Activate Driver */}
                    {pendingSubForDriver && (
                      <div className="bg-blue-50/70 border-2 border-blue-500 rounded-xl p-3 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-extrabold text-blue-950">
                            Asking for Subscription ·{' '}
                            {pendingRequestedPlan === 'monthly'
                              ? 'Monthly (30 Days)'
                              : 'Weekly (7 Days)'}
                          </span>
                          <span className="font-mono font-bold text-blue-800">
                            K{pendingSubForDriver.amountZmw}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['weekly', 'monthly'] as SubscriptionPlan[]).map((planOpt) => {
                            const active = pendingMatchedPlan === planOpt;
                            const isDriverChoice = pendingRequestedPlan === planOpt;
                            return (
                              <button
                                key={planOpt}
                                type="button"
                                onClick={() =>
                                  setMatchedPlanEdits((prev) => ({
                                    ...prev,
                                    [pendingSubForDriver.id]: planOpt,
                                  }))
                                }
                                className={`p-2 rounded-lg border text-left text-[11px] font-bold transition-colors ${
                                  active
                                    ? 'bg-blue-700 text-white border-blue-700'
                                    : 'bg-white text-blue-950 border-blue-200'
                                }`}
                              >
                                <div>
                                  {planOpt === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)'}
                                </div>
                                {isDriverChoice && (
                                  <div
                                    className={`text-[10px] font-semibold ${
                                      active ? 'text-blue-100' : 'text-emerald-700'
                                    }`}
                                  >
                                    ✓ Driver Choice
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleRejectSubscription(pendingSubForDriver)}
                            className="min-h-[38px] border border-red-200 bg-white text-red-700 hover:bg-red-50 rounded-lg text-xs font-bold"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={activatingDriverId === drv.uid}
                            onClick={() =>
                              void handleAcceptAndActivateSubscription(pendingSubForDriver)
                            }
                            className="min-h-[38px] px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold whitespace-nowrap"
                          >
                            {activatingDriverId === drv.uid
                              ? 'Activating...'
                              : 'Accept & Activate Driver'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Direct Activate Driver Button — Automatically Uses Driver's Selected Plan */}
                    <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-3 space-y-2.5">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <button
                          type="button"
                          disabled={activatingDriverId === drv.uid}
                          onClick={() => void handleDirectActivateDriver(drv)}
                          className="flex-1 min-h-[42px] px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                        >
                          <RealIcon name="shield" alt="Activate" className="w-5 h-5 shrink-0" />
                          {activatingDriverId === drv.uid
                            ? 'Activating Driver...'
                            : driverSelectedPlan
                              ? `${isActivatedDriver ? 'Renew & Activate' : 'Activate Driver'} (${driverSelectedPlan === 'monthly' ? 'Monthly · 30 Days' : 'Weekly · 7 Days'})`
                              : 'Activate Driver'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActivationFlow((prev) => {
                              const cur = prev[drv.uid] ?? {};
                              return {
                                ...prev,
                                [drv.uid]: {
                                  ...cur,
                                  open: !cur.open,
                                  plan: !cur.open
                                    ? cur.plan || driverSelectedPlan || 'weekly'
                                    : undefined,
                                },
                              };
                            })
                          }
                          className="min-h-[42px] px-3 bg-white hover:bg-blue-100 text-blue-950 border border-blue-300 rounded-xl text-xs font-bold whitespace-nowrap"
                        >
                          {flow.open ? 'Close Plans' : 'Choose Plan'}
                        </button>
                      </div>

                      {flow.open && (
                        <div className="space-y-2.5 pt-2 border-t border-blue-200">
                          <div className="text-[11px] font-extrabold text-blue-950 uppercase tracking-wide">
                            Select Plan to Activate Immediately ({isMoto ? 'Motorbike' : 'Car'}):
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setActivationFlow((prev) => ({
                                  ...prev,
                                  [drv.uid]: { ...prev[drv.uid], open: true, plan: 'weekly' },
                                }))
                              }
                              className={`p-2.5 rounded-xl border-2 text-left transition-colors ${
                                flow.plan === 'weekly'
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-blue-950 border-blue-200 hover:bg-blue-50'
                              }`}
                            >
                              <div className="text-xs font-extrabold">Weekly Plan</div>
                              <div className="text-sm font-mono font-extrabold mt-0.5">
                                K{drvWeeklyFee} · 7 Days
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setActivationFlow((prev) => ({
                                  ...prev,
                                  [drv.uid]: { ...prev[drv.uid], open: true, plan: 'monthly' },
                                }))
                              }
                              className={`p-2.5 rounded-xl border-2 text-left transition-colors ${
                                flow.plan === 'monthly'
                                  ? 'bg-sky-700 text-white border-sky-700'
                                  : 'bg-white text-blue-950 border-blue-200 hover:bg-blue-50'
                              }`}
                            >
                              <div className="text-xs font-extrabold">Monthly Plan</div>
                              <div className="text-sm font-mono font-extrabold mt-0.5">
                                K{drvMonthlyFee} · 30 Days
                              </div>
                            </button>
                          </div>

                          {flow.plan && (
                            <button
                              type="button"
                              disabled={activatingDriverId === drv.uid}
                              onClick={() =>
                                void handleDirectActivateDriver(
                                  drv,
                                  flow.plan as SubscriptionPlan
                                )
                              }
                              className="w-full min-h-[42px] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5"
                            >
                              <Check className="w-4 h-4" />
                              {activatingDriverId === drv.uid
                                ? 'Activating Driver...'
                                : `Activate Driver Now (${flow.plan === 'monthly' ? '30 Days' : '7 Days'} · K${selectedFee})`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {drv.status !== 'blocked' && (
                        <button
                          type="button"
                          onClick={() => handleSetDriverStatus(drv.uid, 'blocked')}
                          className="flex-1 min-h-[38px] px-3 border border-amber-300 bg-amber-50/50 text-amber-900 hover:bg-amber-100 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Ban className="w-3.5 h-3.5 shrink-0" />
                          Block / Suspend
                        </button>
                      )}

                      {confirmDeleteDriverId === drv.uid ? (
                        <div className="flex-1 min-w-[200px] flex items-center gap-1.5 bg-red-50 border border-red-300 rounded-xl p-1">
                          <button
                            type="button"
                            disabled={deletingDriverId === drv.uid}
                            onClick={() => void handleDeleteDriver(drv)}
                            className="flex-1 min-h-[34px] px-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            {deletingDriverId === drv.uid ? 'Deleting...' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDriverId(null)}
                            className="px-2.5 min-h-[34px] text-xs font-bold text-slate-600 hover:text-slate-900"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDriverId(drv.uid)}
                          className="flex-1 min-h-[38px] px-3 border border-red-200 bg-red-50/40 text-red-700 hover:bg-red-600 hover:text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          Delete Driver
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
          );
        })()}

        {/* Section 3B: Promo Codes, Social Creators, Customer & Driver Attribution, and Admin-Only Cash/MoMo Payouts */}
        {activeSection === 'promos' && (() => {
          const pendingCount = promoCodes.filter((p) => p.status === 'pending').length;
          const activeCount = promoCodes.filter((p) => p.status === 'active').length;
          const pausedCount = promoCodes.filter((p) => p.status === 'paused').length;
          const rejectedCount = promoCodes.filter((p) => p.status === 'rejected').length;
          const qLower = promoSearch.trim().toLowerCase();
          const filteredPromoCodes = promoCodes.filter((p) => {
            if (promoFilter !== 'all' && p.status !== promoFilter) return false;
            if (!qLower) return true;
            return (
              p.code.toLowerCase().includes(qLower) ||
              p.requesterName.toLowerCase().includes(qLower) ||
              p.socialHandle.toLowerCase().includes(qLower) ||
              p.momoNumber.toLowerCase().includes(qLower)
            );
          });
          const hasMorePromos =
            recentPromoCodes.length >= promoFetchLimit ||
            (totalPromoCount !== null && recentPromoCodes.length < totalPromoCount);

          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-blue-950">
                  Promo Codes, Instant Approvals &amp; Payouts ({totalPromoCount ?? promoCodes.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Unlimited promo codes system-wide (no limit on approved codes). Every promo code automatically ends with BX, shows immediately under Pending Approval &amp; Notification Alarm, and auto-deactivates after 30 days with zero income.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={syncingPendingApprovals}
                  onClick={() => void handleSyncAllPendingApprovals(false)}
                  className="min-h-[40px] px-3.5 bg-amber-100 hover:bg-amber-200 disabled:opacity-60 border border-amber-300 text-amber-950 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingPendingApprovals ? 'animate-spin' : ''}`} />
                  {syncingPendingApprovals ? 'Scanning & Forwarding...' : 'Search & Forward Missing Promos'}
                </button>
                {rejectedCount > 0 && (
                  confirmDeleteAllRejectedPromos ? (
                    <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                      <button
                        type="button"
                        disabled={deletingRejectedPromosBatch}
                        onClick={() => void handleDeleteAllRejectedPromos()}
                        className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {deletingRejectedPromosBatch
                          ? 'Deleting...'
                          : `Confirm Delete ${rejectedCount} Rejected`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAllRejectedPromos(false)}
                        className="px-2 py-1 text-xs font-bold text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAllRejectedPromos(true)}
                      className="min-h-[40px] px-3 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Rejected ({rejectedCount})
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => setShowQuickCreatePromo((prev) => !prev)}
                  className="min-h-[40px] px-4 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {showQuickCreatePromo ? 'Hide Create Form' : 'Create Active Promo Code'}
                </button>
              </div>
            </div>

            {showQuickCreatePromo && (
              <form
                onSubmit={handleAdminCreatePromo}
                className="bg-white border border-blue-200 rounded-2xl p-4 shadow-xs space-y-3"
              >
                <div className="text-xs font-extrabold text-blue-950">
                  Create Instant Active Promo Code (Unlimited — Ends with BX Automatically)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Promo Code (BX auto) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={24}
                      value={quickPromoCode}
                      onChange={(e) => setQuickPromoCode(sanitizePromoCode(e.target.value))}
                      onBlur={() => {
                        if (quickPromoCode.trim()) {
                          setQuickPromoCode(formatPromoCodeWithBX(quickPromoCode));
                        }
                      }}
                      placeholder="NAKONDE20BX"
                      className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono font-extrabold uppercase outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Creator / Campaign *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={quickPromoName}
                      onChange={(e) => setQuickPromoName(e.target.value)}
                      placeholder="e.g. Nakonde Weekend"
                      className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Phone
                    </label>
                    <input
                      type="tel"
                      maxLength={32}
                      value={quickPromoPhone}
                      onChange={(e) => setQuickPromoPhone(e.target.value)}
                      placeholder="0977 123 456"
                      className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      MoMo Number
                    </label>
                    <input
                      type="tel"
                      maxLength={32}
                      value={quickPromoMomo}
                      onChange={(e) => setQuickPromoMomo(e.target.value)}
                      placeholder="Same as phone"
                      className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Discount (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={quickPromoDiscount}
                      onChange={(e) => setQuickPromoDiscount(Number(e.target.value))}
                      className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono font-bold outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Grant / Ride (K)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={quickPromoCommission}
                      onChange={(e) => setQuickPromoCommission(Number(e.target.value))}
                      className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono font-bold outline-none focus:bg-white focus:border-blue-600"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={creatingQuickPromo}
                    className="min-h-[38px] px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold whitespace-nowrap"
                  >
                    {creatingQuickPromo ? 'Creating...' : 'Activate Promo Code Now'}
                  </button>
                  <span className="text-[11px] text-slate-500">
                    Immediately usable by riders and drivers.
                  </span>
                </div>
              </form>
            )}

            {/* Status Filter Tabs + Instant Search */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-blue-200 rounded-xl">
                {(
                  [
                    { id: 'all', label: `All (${promoCodes.length})` },
                    { id: 'pending', label: `Promo Codes Pending Approval (${pendingCount})` },
                    { id: 'active', label: `Active Promo Codes — Ready to Be Used (${activeCount})` },
                    { id: 'paused', label: `Deactivated / Paused (${pausedCount})` },
                    { id: 'rejected', label: `Rejected (${rejectedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPromoFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      promoFilter === tab.id
                        ? tab.id === 'active'
                          ? 'bg-emerald-600 text-white'
                          : tab.id === 'pending' && pendingCount > 0
                            ? 'bg-amber-600 text-white'
                            : 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:text-blue-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 flex-1 max-w-sm min-w-[220px]">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={promoSearch}
                    onChange={(e) => setPromoSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchPromoInDb();
                      }
                    }}
                    placeholder="Filter or find exact promo code..."
                    className="w-full min-h-[38px] pl-8 pr-3 bg-white border border-blue-200 rounded-xl text-xs outline-none focus:border-blue-600"
                  />
                </div>
                {promoSearch.trim().length >= 2 && (
                  <button
                    type="button"
                    disabled={searchingPromoDb}
                    onClick={() => void handleSearchPromoInDb()}
                    className="min-h-[38px] px-3 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 rounded-xl text-xs font-extrabold whitespace-nowrap"
                  >
                    {searchingPromoDb ? '...' : 'Find in DB'}
                  </button>
                )}
              </div>
            </div>

            {filteredPromoCodes.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                {promoCodes.length === 0
                  ? 'No promo code requests submitted yet.'
                  : 'No promo codes match the selected tab or search filter.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {filteredPromoCodes.map((promo) => {
                  const matchedRides = rides.filter((r) => r.promoCode === promo.code);
                  const activePromoRides = matchedRides.filter((r) => r.status !== 'cancelled');
                  const uniqueCustomerCount = new Set(activePromoRides.map((r) => r.customerId)).size;
                  const referredDriverSet = new Set<string>(
                    drivers.filter((d) => d.referralPromoCode === promo.code).map((d) => d.uid)
                  );
                  for (const s of subscriptions) {
                    if (s.promoCode === promo.code) referredDriverSet.add(s.driverId);
                  }
                  const referredDrivers = drivers.filter((d) => referredDriverSet.has(d.uid));
                  const referredDriverSubs = subscriptions.filter(
                    (s) =>
                      (referredDriverSet.has(s.driverId) || s.promoCode === promo.code) &&
                      (s.status === 'active' || s.status === 'expired')
                  );
                  const driverCashGeneratedZmw = referredDriverSubs.reduce(
                    (acc, s) => acc + (s.amountZmw || 0),
                    0
                  );
                  const totalPeopleUsed = uniqueCustomerCount + referredDrivers.length;
                  const totalDistanceKm = Number(
                    activePromoRides.reduce((acc, r) => acc + (r.distanceKm || 0), 0).toFixed(2)
                  );
                  const rideNetRevenueZmw = activePromoRides.reduce(
                    (acc, r) => acc + (r.priceZmw || 0),
                    0
                  );
                  const rideDiscountsZmw = activePromoRides.reduce(
                    (acc, r) => acc + (r.promoDiscountZmw || 0),
                    0
                  );
                  const totalAppRevenueZmw = rideNetRevenueZmw + driverCashGeneratedZmw;

                  const completedCommission = matchedRides
                    .filter((r) => r.status === 'completed')
                    .reduce((acc, r) => acc + (r.promoCommissionZmw || promo.commissionPerRideZmw || 0), 0);

                  const payoutCalc = calculateApproxPromoPayout({
                    completedRideCommissionZmw: completedCommission,
                    referredDriverCashZmw: driverCashGeneratedZmw,
                    paidOutZmw: Number(promo.paidOutZmw || 0),
                  });

                  const editState = promoEdits[promo.id] ?? {
                    code: promo.code,
                    discount: promo.discountPercent,
                    commission: promo.commissionPerRideZmw,
                    momoNumber: promo.momoNumber,
                  };
                  const payoutDraftAmount =
                    editState.payoutInput !== undefined
                      ? Number(editState.payoutInput)
                      : payoutCalc.approxDueZmw;
                  const safeSocialUrl = resolveSocialProfileUrl(
                    promo.socialPlatform,
                    promo.socialHandle,
                    promo.socialLink
                  );
                  const isHighReach = promo.followersCount >= 10000;
                  const activity = promoActivityById.get(promo.id);

                  return (
                    <div
                      key={promo.id}
                      className={`rounded-2xl p-4 space-y-3.5 ${
                        promo.status === 'active'
                          ? 'bg-emerald-50/45 border-2 border-emerald-400 ring-1 ring-emerald-200'
                          : promo.status === 'pending'
                            ? 'bg-white border-2 border-amber-400 ring-1 ring-amber-200'
                            : 'bg-red-50/15 border border-red-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-lg font-mono font-extrabold ${
                                promo.status === 'active' ? 'text-emerald-950' : 'text-blue-950'
                              }`}
                            >
                              {promo.code}
                            </span>
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${
                                promo.status === 'active'
                                  ? 'bg-emerald-600 text-white'
                                  : promo.status === 'pending'
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {promo.status === 'active'
                                ? 'Activated'
                                : promo.status === 'pending'
                                  ? 'Pending Approval'
                                  : promo.status === 'paused'
                                    ? promo.deactivationReason
                                      ? 'Deactivated (30d No Income)'
                                      : 'Paused'
                                    : promo.status}
                            </span>
                            {promo.status === 'active' && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                                Ready to Be Used
                              </span>
                            )}
                            {promo.status === 'active' && activity && (
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                                  activity.daysRemaining <= 5
                                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                                    : 'bg-white border-emerald-200 text-emerald-800'
                                }`}
                              >
                                {activity.daysRemaining}d left in 30d income window
                              </span>
                            )}
                            {promo.lastPayoutMethod && (promo.lastPayoutAmountZmw || 0) > 0 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900">
                                Last Paid: K{promo.lastPayoutAmountZmw} via{' '}
                                {promo.lastPayoutMethod === 'momo' ? 'MoMo' : 'Cash'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-800 mt-0.5">
                            {promo.requesterName} · {promo.requesterPhone}
                          </div>
                          {promo.status === 'paused' && promo.deactivationReason && (
                            <div className="text-[11px] font-semibold text-red-700 mt-1">
                              {promo.deactivationReason} — click Accept / Reactivate to start a fresh 30-day window.
                            </div>
                          )}
                        </div>

                        <div className="text-right text-xs bg-blue-50 border border-blue-100 rounded-xl px-3 py-1.5">
                          <div className="text-[10px] font-bold text-slate-500 uppercase">
                            MoMo Payout Account
                          </div>
                          <div className="font-mono font-extrabold text-blue-950 flex items-center justify-end gap-1.5">
                            <RealIcon name="phone" alt="MoMo" className="w-4 h-4" />
                            <span>{promo.momoNumber}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyReceiptCode(promo.momoNumber)}
                              className="text-[10px] px-1.5 py-0.5 bg-white border border-blue-200 rounded text-blue-800 font-bold"
                            >
                              {copiedCode === promo.momoNumber ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Social Media Profile Link, Followers/Subscribers & Engagement Verification */}
                      <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-900 font-extrabold text-[11px]">
                              {promo.socialPlatform}
                            </span>
                            <span className="font-bold text-slate-800">{promo.socialHandle}</span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono font-extrabold text-[11px] ${
                                isHighReach
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-blue-100 text-blue-900'
                              }`}
                            >
                              <Users className="w-3 h-3" />
                              {promo.followersCount.toLocaleString()} followers / subs
                            </span>
                            {isHighReach && (
                              <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold uppercase">
                                High Reach
                              </span>
                            )}
                          </div>
                          {safeSocialUrl ? (
                            <a
                              href={safeSocialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-[11px] font-extrabold shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Check Profile Link
                            </a>
                          ) : (
                            <span className="text-[11px] text-slate-500 italic">No valid URL link</span>
                          )}
                        </div>
                        {safeSocialUrl && (
                          <div className="text-[11px] text-blue-800 font-mono truncate">
                            Link: {safeSocialUrl}
                          </div>
                        )}
                        {promo.engagementSummary && (
                          <div className="text-[11px] text-slate-700 bg-white border border-sky-100 rounded-lg px-2.5 py-1.5">
                            <span className="font-bold text-sky-950">Engagement:</span>{' '}
                            {promo.engagementSummary}
                          </div>
                        )}
                      </div>

                      {/* Admin-Only Tracking: Usage, Kilometers & Total App Revenue Generated */}
                      <div className="bg-blue-50/60 border border-blue-100 rounded-xl p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-900">
                            Admin-Only Tracking (Kilometers &amp; People Used)
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">
                            Hidden from Creators
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <div className="text-slate-500 text-[11px]">People Used Code</div>
                            <div className="font-mono font-extrabold text-blue-950 text-base">
                              {totalPeopleUsed}
                            </div>
                            <div className="text-[10px] text-slate-600">
                              {uniqueCustomerCount} rider{uniqueCustomerCount === 1 ? '' : 's'} ·{' '}
                              {referredDrivers.length} driver{referredDrivers.length === 1 ? '' : 's'}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[11px]">Rides &amp; Kilometers</div>
                            <div className="font-mono font-extrabold text-blue-950 text-base">
                              {totalDistanceKm} km
                            </div>
                            <div className="text-[10px] text-slate-600">
                              {matchedRides.length} ride{matchedRides.length === 1 ? '' : 's'} · -K
                              {rideDiscountsZmw} off
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[11px]">Generated for App</div>
                            <div className="font-mono font-extrabold text-emerald-700 text-base">
                              K{totalAppRevenueZmw}
                            </div>
                            <div className="text-[10px] text-slate-600">
                              Rides K{rideNetRevenueZmw} + Drv K{driverCashGeneratedZmw}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Admin-Editable Promo Code Name (change before approving) & Settings */}
                      <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <label className="font-extrabold text-amber-950 text-[11px]">
                            Promo Code Name (Admin can rename before approving)
                          </label>
                          {sanitizePromoCode(editState.code) !== promo.code && (
                            <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                              Requested: {promo.code}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          maxLength={24}
                          value={editState.code}
                          onChange={(e) =>
                            setPromoEdits((prev) => ({
                              ...prev,
                              [promo.id]: {
                                ...editState,
                                code: sanitizePromoCode(e.target.value),
                              },
                            }))
                          }
                          placeholder="e.g. NAKONDE10"
                          className="w-full min-h-[38px] px-3 bg-white border border-amber-300 rounded-lg font-mono font-extrabold uppercase text-blue-950 outline-none focus:border-blue-600"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Promo Discount (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={90}
                            value={editState.discount}
                            onChange={(e) =>
                              setPromoEdits((prev) => ({
                                ...prev,
                                [promo.id]: {
                                  ...editState,
                                  discount: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono font-bold outline-none focus:border-blue-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Grant / Ride (K)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={500}
                            value={editState.commission}
                            onChange={(e) =>
                              setPromoEdits((prev) => ({
                                ...prev,
                                [promo.id]: {
                                  ...editState,
                                  commission: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono font-bold outline-none focus:border-blue-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            MoMo Account
                          </label>
                          <input
                            type="text"
                            value={editState.momoNumber}
                            onChange={(e) =>
                              setPromoEdits((prev) => ({
                                ...prev,
                                [promo.id]: {
                                  ...editState,
                                  momoNumber: e.target.value,
                                },
                              }))
                            }
                            className="w-full min-h-[38px] px-2.5 bg-blue-50/40 border border-blue-200 rounded-lg font-mono font-bold outline-none focus:border-blue-600"
                          />
                        </div>
                      </div>

                      {/* Approximate Payout Calculator (Cash or Mobile Money) */}
                      <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-3 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                            <RealIcon name="cash" alt="Calculator" className="w-5 h-5" />
                            Approximate Payout Calculator
                          </span>
                          <span className="font-mono font-extrabold text-emerald-800">
                            Approx. Due: K{payoutCalc.approxDueZmw}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-700 space-y-0.5">
                          <div>
                            Rides grant: <span className="font-mono font-bold">K{payoutCalc.rideGrantZmw}</span>{' '}
                            + Referred Driver share (10% of K{driverCashGeneratedZmw} cash subs):{' '}
                            <span className="font-mono font-bold">K{payoutCalc.driverShareZmw}</span>
                          </div>
                          <div>
                            Approx. Total Earned:{' '}
                            <span className="font-mono font-bold text-blue-950">
                              K{payoutCalc.totalApproxEarnedZmw}
                            </span>{' '}
                            · Already Paid:{' '}
                            <span className="font-mono font-bold text-emerald-800">
                              K{promo.paidOutZmw || 0}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
                          <input
                            type="number"
                            min={1}
                            max={1000000}
                            value={
                              editState.payoutInput !== undefined
                                ? editState.payoutInput
                                : payoutCalc.approxDueZmw
                            }
                            onChange={(e) =>
                              setPromoEdits((prev) => ({
                                ...prev,
                                [promo.id]: {
                                  ...editState,
                                  payoutInput: e.target.value,
                                },
                              }))
                            }
                            aria-label="Payout amount in Kwacha"
                            className="sm:w-28 min-h-[38px] px-2.5 bg-white border border-emerald-300 rounded-lg font-mono font-extrabold text-blue-950 outline-none focus:border-emerald-600"
                          />
                          <button
                            type="button"
                            disabled={!Number.isFinite(payoutDraftAmount) || payoutDraftAmount <= 0}
                            onClick={() => handleRecordPromoPayout(promo, payoutDraftAmount, 'cash')}
                            className="flex-1 min-h-[38px] px-3 bg-blue-900 hover:bg-blue-950 disabled:opacity-50 text-white rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <RealIcon name="cash" alt="Cash" className="w-4 h-4" />
                            Pay Cash (K{Number.isFinite(payoutDraftAmount) ? Math.max(0, Math.round(payoutDraftAmount)) : 0})
                          </button>
                          <button
                            type="button"
                            disabled={!Number.isFinite(payoutDraftAmount) || payoutDraftAmount <= 0}
                            onClick={() => handleRecordPromoPayout(promo, payoutDraftAmount, 'momo')}
                            className="flex-1 min-h-[38px] px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <RealIcon name="phone" alt="MoMo" className="w-4 h-4" />
                            Send MoMo ({promo.momoNumber})
                          </button>
                        </div>
                      </div>

                      {/* Referred Drivers & Rides Used Lists */}
                      {referredDrivers.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold text-slate-600 uppercase">
                            Drivers Using {promo.code} ({referredDrivers.length})
                          </div>
                          <div className="max-h-28 overflow-y-auto divide-y divide-blue-50 border border-blue-100 rounded-xl text-[11px]">
                            {referredDrivers.map((rd) => {
                              const drvPaidCash = subscriptions
                                .filter(
                                  (s) =>
                                    s.driverId === rd.uid &&
                                    (s.status === 'active' || s.status === 'expired')
                                )
                                .reduce((sum, s) => sum + (s.amountZmw || 0), 0);
                              return (
                                <div
                                  key={rd.uid}
                                  className="px-3 py-1.5 flex items-center justify-between gap-2"
                                >
                                  <span className="font-bold text-slate-900 truncate">
                                    {rd.name} ·{' '}
                                    <span className="text-slate-500 font-normal">
                                      {formatVehicleTypeLabel(rd.vehicleType)} ({rd.carPlate})
                                    </span>
                                  </span>
                                  <span className="font-mono font-bold text-emerald-700 shrink-0">
                                    K{drvPaidCash} cash subs
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {matchedRides.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold text-slate-600 uppercase">
                            Rides Using {promo.code} ({matchedRides.length})
                          </div>
                          <div className="max-h-32 overflow-y-auto divide-y divide-blue-50 border border-blue-100 rounded-xl text-[11px]">
                            {matchedRides.map((mr) => (
                              <div
                                key={mr.id}
                                className="px-3 py-1.5 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-900">{mr.customerName}</span>{' '}
                                  <span className="text-slate-500">
                                    ({mr.pickupName} → {mr.dropoffName})
                                  </span>
                                </div>
                                <span className="font-mono font-bold text-blue-800 shrink-0">
                                  {mr.distanceKm} km · K{mr.priceZmw}
                                  {(mr.promoDiscountZmw || 0) > 0 ? ` (-K${mr.promoDiscountZmw})` : ''} · {mr.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Admin Approval, Reject & Delete Actions */}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handlePromoStatus(
                              promo,
                              promo.status === 'pending' ? 'active' : promo.status
                            )
                          }
                          className="flex-1 min-h-[38px] px-3 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {promo.status === 'pending'
                            ? sanitizePromoCode(editState.code) !== promo.code
                              ? `Accept as ${sanitizePromoCode(editState.code)}`
                              : 'Accept & Approve'
                            : 'Save Edits'}
                        </button>
                        {promo.status !== 'active' && promo.status !== 'pending' && (
                          <button
                            type="button"
                            onClick={() => handlePromoStatus(promo, 'active')}
                            className="min-h-[38px] px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold"
                          >
                            Accept / Reactivate
                          </button>
                        )}
                        {promo.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handlePromoStatus(promo, 'paused')}
                            className="min-h-[38px] px-3 border border-blue-200 hover:bg-blue-50 text-blue-900 rounded-xl text-xs font-bold flex items-center gap-1"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                            Pause
                          </button>
                        )}
                        {promo.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => void handlePromoStatus(promo, 'rejected')}
                            className="min-h-[38px] px-3 border border-red-200 hover:bg-red-50 text-red-700 rounded-xl text-xs font-bold"
                          >
                            Reject &amp; Delete
                          </button>
                        )}
                        {confirmDeletePromoId === promo.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDeletePromoCode(promo)}
                              className="min-h-[38px] px-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePromoId(null)}
                              className="min-h-[38px] px-2.5 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-xl text-xs font-bold"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePromoId(promo.id)}
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 ${
                              promo.status === 'rejected'
                                ? 'bg-red-600 hover:bg-red-700 text-white'
                                : 'border border-red-200 text-red-700 hover:bg-red-50'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {promo.status === 'rejected' ? 'Delete Rejected' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {hasMorePromos && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => setPromoFetchLimit((prev) => prev + 200)}
                  className="min-h-[42px] px-5 bg-white hover:bg-blue-50 border border-blue-200 text-blue-900 rounded-xl text-xs font-extrabold shadow-xs transition-colors whitespace-nowrap"
                >
                  Load More Promo Codes (+200){totalPromoCount ? ` · Showing ${recentPromoCodes.length} of ${totalPromoCount}` : ''}
                </button>
              </div>
            )}
          </div>
          );
        })()}

        {/* Section 4: All Rides & Pickups Ledger (Confirmed/Completed Keeper, Dual Faces, Exact Ended Point & Full Delete) */}
        {activeSection === 'rides' && (() => {
          const activeRidesCount = rides.filter(
            (r) => r.status !== 'completed' && r.status !== 'cancelled'
          ).length;
          const completedRidesCount = rides.filter((r) => r.status === 'completed').length;
          const cancelledRidesCount = rides.filter((r) => r.status === 'cancelled').length;
          const visibleRides = rides.filter((r) => {
            if (rideFilter === 'active') return r.status !== 'completed' && r.status !== 'cancelled';
            if (rideFilter === 'completed') return r.status === 'completed';
            if (rideFilter === 'cancelled') return r.status === 'cancelled';
            return true;
          });
          const inspectedRide = editingRideId
            ? rides.find((r) => r.id === editingRideId) || null
            : null;
          const inspectedDriver = inspectedRide?.driverId
            ? drivers.find((d) => d.uid === inspectedRide.driverId)
            : undefined;

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-blue-950">
                    Rides &amp; Pickups Ledger ({rides.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Confirmed &amp; completed rides are kept with both Passenger &amp; Driver faces, exact place where each ride ended, duration, and payment. Click Edit &amp; Details to inspect the exact last point on the map or delete any ride record.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-blue-100/70 rounded-xl">
                    {(
                      [
                        { id: 'all', label: `All (${rides.length})` },
                        { id: 'active', label: `Live (${activeRidesCount})` },
                        { id: 'completed', label: `Completed (${completedRidesCount})` },
                        { id: 'cancelled', label: `Cancelled (${cancelledRidesCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRideFilter(tab.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                          rideFilter === tab.id ? 'bg-blue-700 text-white shadow-sm' : 'text-blue-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {cancelledRidesCount > 0 && (
                    confirmDeleteAllCancelled ? (
                      <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                        <button
                          type="button"
                          disabled={deletingCancelledBatch}
                          onClick={() => void handleDeleteAllCancelledRides()}
                          className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {deletingCancelledBatch
                            ? 'Deleting...'
                            : `Confirm Delete ${cancelledRidesCount}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAllCancelled(false)}
                          className="px-2 py-1 text-xs font-bold text-slate-600 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAllCancelled(true)}
                        className="px-3 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete All Cancelled ({cancelledRidesCount})
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Expanded Ride Edit, Dual Faces & Exact Last Point Where Ride Ended Panel */}
              {inspectedRide && (() => {
                const hasRecordedEndCoords =
                  typeof inspectedRide.endedLat === 'number' &&
                  Number.isFinite(inspectedRide.endedLat) &&
                  typeof inspectedRide.endedLng === 'number' &&
                  Number.isFinite(inspectedRide.endedLng);
                const resolvedEndLat = hasRecordedEndCoords
                  ? (inspectedRide.endedLat as number)
                  : inspectedRide.dropoffLat;
                const resolvedEndLng = hasRecordedEndCoords
                  ? (inspectedRide.endedLng as number)
                  : inspectedRide.dropoffLng;
                const resolvedEndName =
                  inspectedRide.endedLocationName || inspectedRide.dropoffName;
                const inspectedDriverFace =
                  inspectedRide.driverPhoto ||
                  inspectedDriver?.driverPhoto ||
                  DEFAULT_DRIVER_PHOTO;
                const inspectedDuration = formatRideDurationLabel(inspectedRide, nowMs);

                return (
                  <div className="bg-white border-2 border-blue-600 rounded-2xl p-4 sm:p-5 shadow-md space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-blue-100 pb-3">
                      <div>
                        <div className="inline-flex items-center gap-2">
                          <span className="text-xs font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-900">
                            Ride Inspector &amp; Editor
                          </span>
                          <span className="text-[11px] font-mono text-slate-500">
                            ID: {inspectedRide.id.slice(0, 10)}
                          </span>
                        </div>
                        <h3 className="text-base font-extrabold text-blue-950 mt-1">
                          {inspectedRide.pickupName} → {resolvedEndName}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingRideId(null)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        Close Details
                      </button>
                    </div>

                    {/* Two Faces (Passenger + Driver) */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200">
                        <img
                          src={inspectedRide.customerPhoto || DEFAULT_DRIVER_PHOTO}
                          alt={inspectedRide.customerName}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-2xl object-cover border-2 border-blue-500 shrink-0 shadow-sm"
                        />
                        <div className="min-w-0">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">
                            Passenger (Picked Up)
                          </div>
                          <div className="text-sm font-extrabold text-slate-950 truncate">
                            {inspectedRide.customerName}
                          </div>
                          <div className="text-xs font-mono text-slate-600 mt-0.5">
                            {inspectedRide.customerPhone || 'No phone saved'}
                          </div>
                          {inspectedRide.rating > 0 && (
                            <div className="text-[11px] font-bold text-amber-700 mt-1">
                              Rated Driver: {inspectedRide.rating}★
                              {inspectedRide.ratingComment ? ` — “${inspectedRide.ratingComment}”` : ''}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200">
                        {inspectedRide.driverId ? (
                          <img
                            src={inspectedDriverFace}
                            alt={inspectedRide.driverName || 'Driver'}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-500 shrink-0 shadow-sm"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-300 flex items-center justify-center text-xs font-bold text-slate-400 shrink-0">
                            None
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                              Driver Assigned
                            </span>
                            {inspectedRide.driverId && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-extrabold uppercase">
                                {formatVehicleTypeLabel(inspectedRide.driverVehicleType)}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-extrabold text-slate-950 truncate">
                            {inspectedRide.driverName || 'Unassigned'}
                          </div>
                          <div className="text-xs font-mono text-slate-600 mt-0.5">
                            {inspectedRide.driverPhone || '—'}
                            {inspectedRide.driverPlate ? ` · ${inspectedRide.driverPlate}` : ''}
                          </div>
                          {inspectedRide.driverCar && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {inspectedRide.driverCar}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Exact Last Point Where Ride Ended + Interactive Map */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5 space-y-3">
                        <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-3.5 space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                            <MapPin className="w-4 h-4 text-emerald-700 shrink-0" />
                            Exact Last Point Where Ride Ended
                          </div>
                          <div className="text-sm font-extrabold text-slate-950">
                            {resolvedEndName}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-emerald-900 bg-white/80 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                            GPS: {resolvedEndLat.toFixed(6)}, {resolvedEndLng.toFixed(6)}
                            {hasRecordedEndCoords ? ' (Live Completion GPS)' : ' (Planned Dropoff Pin)'}
                          </div>
                          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                            <div className="bg-white/80 rounded-lg p-2 border border-emerald-100">
                              <div className="text-slate-500 font-semibold">Pickup Point</div>
                              <div className="font-bold text-slate-900 truncate" title={inspectedRide.pickupName}>
                                {inspectedRide.pickupName}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                                {inspectedRide.pickupLat.toFixed(5)}, {inspectedRide.pickupLng.toFixed(5)}
                              </div>
                            </div>
                            <div className="bg-white/80 rounded-lg p-2 border border-emerald-100">
                              <div className="text-slate-500 font-semibold">Booked Dropoff</div>
                              <div className="font-bold text-slate-900 truncate" title={inspectedRide.dropoffName}>
                                {inspectedRide.dropoffName}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                                {inspectedRide.dropoffLat.toFixed(5)}, {inspectedRide.dropoffLng.toFixed(5)}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-semibold">Trip Duration</span>
                            <span className="font-extrabold font-mono text-blue-950">
                              {inspectedDuration.primary} ({inspectedRide.distanceKm} km)
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-semibold">Picked Up At</span>
                            <span className="font-mono font-bold text-slate-800">
                              {inspectedRide.pickedUpAt && inspectedRide.pickedUpAt > 0
                                ? new Date(inspectedRide.pickedUpAt).toLocaleString()
                                : 'Not recorded'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-semibold">Completed / Ended At</span>
                            <span className="font-mono font-bold text-emerald-800">
                              {inspectedRide.completedAt && inspectedRide.completedAt > 0
                                ? new Date(inspectedRide.completedAt).toLocaleString()
                                : 'Not completed yet'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-semibold">Customer Payment</span>
                            <span className="font-extrabold font-mono text-blue-950">
                              K{inspectedRide.priceZmw} ·{' '}
                              {inspectedRide.paidMarkedByDriver
                                ? `PAID (${inspectedRide.paymentMethod.toUpperCase()})`
                                : inspectedRide.status === 'cancelled'
                                  ? 'CANCELLED'
                                  : 'UNPAID'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="lg:col-span-7 flex flex-col gap-2">
                        <div className="text-xs font-extrabold text-blue-950 flex items-center justify-between">
                          <span>Map Pin: Blue (Pickup) → Green (Last Point Ride Ended)</span>
                          <span className="text-[11px] font-mono text-emerald-700">
                            {resolvedEndName}
                          </span>
                        </div>
                        <div className="h-[270px] rounded-2xl overflow-hidden border border-blue-200">
                          <NakondeMap
                            userLocation={null}
                            pickup={{
                              name: inspectedRide.pickupName,
                              lat: inspectedRide.pickupLat,
                              lng: inspectedRide.pickupLng,
                            }}
                            dropoff={{
                              name: `Ended: ${resolvedEndName}`,
                              lat: resolvedEndLat,
                              lng: resolvedEndLng,
                            }}
                            onlineDrivers={[]}
                            focusTarget={{ lat: resolvedEndLat, lng: resolvedEndLng }}
                            showAllLandmarks={true}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Editable Ride Fields + Save / Delete Controls */}
                    <div className="border-t border-blue-100 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <label className="block">
                        <span className="text-[11px] font-bold text-slate-600">
                          Ended Place Label
                        </span>
                        <input
                          type="text"
                          maxLength={160}
                          value={rideEditDraft.endedLocationName}
                          onChange={(e) =>
                            setRideEditDraft((prev) => ({
                              ...prev,
                              endedLocationName: e.target.value,
                            }))
                          }
                          placeholder={resolvedEndName}
                          className="mt-1 w-full px-3 py-2 border border-blue-200 rounded-xl text-xs font-semibold bg-white"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-bold text-slate-600">
                          Distance (km)
                        </span>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={500}
                          value={rideEditDraft.distanceKm}
                          onChange={(e) =>
                            setRideEditDraft((prev) => ({
                              ...prev,
                              distanceKm: Number(e.target.value),
                            }))
                          }
                          className="mt-1 w-full px-3 py-2 border border-blue-200 rounded-xl text-xs font-mono font-bold bg-white"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-bold text-slate-600">
                          Fare / Amount Paid (K)
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={rideEditDraft.priceZmw}
                          onChange={(e) =>
                            setRideEditDraft((prev) => ({
                              ...prev,
                              priceZmw: Number(e.target.value),
                            }))
                          }
                          className="mt-1 w-full px-3 py-2 border border-blue-200 rounded-xl text-xs font-mono font-bold bg-white"
                        />
                      </label>
                      {inspectedRide.promoCode ? (
                        <label className="block">
                          <span className="text-[11px] font-bold text-emerald-700">
                            Promo Discount (K) · {inspectedRide.promoCode}
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={2000}
                            value={rideEditDraft.promoDiscountZmw}
                            onChange={(e) =>
                              setRideEditDraft((prev) => ({
                                ...prev,
                                promoDiscountZmw: Number(e.target.value),
                              }))
                            }
                            className="mt-1 w-full px-3 py-2 border border-emerald-300 rounded-xl text-xs font-mono font-bold bg-white"
                          />
                        </label>
                      ) : (
                        <div className="flex items-end">
                          <div className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
                            No promo code used on this trip.
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveRideEdit(inspectedRide)}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          Save Ride Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRideId(null)}
                          className="px-3.5 py-2 border border-blue-200 hover:bg-blue-50 text-slate-700 rounded-xl text-xs font-bold"
                        >
                          Cancel
                        </button>
                      </div>

                      {confirmDeleteRideId === inspectedRide.id ? (
                        <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteRide(inspectedRide)}
                            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Confirm Delete Ride
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRideId(null)}
                            className="px-2 py-1 text-xs font-bold text-slate-600"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRideId(inspectedRide.id)}
                          className="px-3.5 py-2 bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Ride Record
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="bg-white border border-blue-100 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-blue-50/70 border-b border-blue-100 text-blue-950">
                    <tr>
                      <th className="py-3 px-4 font-bold">Passenger &amp; Driver (Two Faces &amp; Names)</th>
                      <th className="py-3 px-4 font-bold">Pickup → Ended Place</th>
                      <th className="py-3 px-4 font-bold text-right">Duration &amp; Distance</th>
                      <th className="py-3 px-4 font-bold text-right">Amount Paid</th>
                      <th className="py-3 px-4 font-bold">Ride Status</th>
                      <th className="py-3 px-4 font-bold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50">
                    {visibleRides.map((r) => {
                      const isPickedUp =
                        r.status === 'in_progress' ||
                        (r.pickedUpAt && r.pickedUpAt > 0) ||
                        r.status === 'completed';
                      const isSelectedForEdit = editingRideId === r.id;
                      const matchingDriver = r.driverId
                        ? drivers.find((d) => d.uid === r.driverId)
                        : undefined;
                      const driverFaceUrl =
                        r.driverPhoto || matchingDriver?.driverPhoto || DEFAULT_DRIVER_PHOTO;
                      const durationInfo = formatRideDurationLabel(r, nowMs);
                      const endedPlaceLabel = r.endedLocationName || r.dropoffName;
                      const hasExactEndGps =
                        typeof r.endedLat === 'number' &&
                        Number.isFinite(r.endedLat) &&
                        typeof r.endedLng === 'number' &&
                        Number.isFinite(r.endedLng);

                      return (
                        <tr
                          key={r.id}
                          className={`hover:bg-blue-50/30 ${
                            isSelectedForEdit
                              ? 'bg-blue-50/70'
                              : r.status === 'cancelled'
                                ? 'bg-red-50/20'
                                : r.status === 'completed'
                                  ? 'bg-emerald-50/15'
                                  : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                              {/* Passenger Face & Name */}
                              <div className="flex items-center gap-2 min-w-[140px]">
                                <img
                                  src={r.customerPhoto || DEFAULT_DRIVER_PHOTO}
                                  alt={r.customerName}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-full object-cover border-2 border-blue-400 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="text-[10px] font-bold uppercase text-blue-700">
                                    Passenger
                                  </div>
                                  <div className="font-extrabold text-slate-900 truncate max-w-[130px]">
                                    {r.customerName}
                                  </div>
                                  {r.customerPhone && (
                                    <div className="text-[10px] text-slate-500 font-mono">
                                      {r.customerPhone}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <span className="hidden sm:inline text-slate-300 font-bold">↔</span>

                              {/* Driver Face & Name */}
                              <div className="flex items-center gap-2 min-w-[155px]">
                                {r.driverId ? (
                                  <img
                                    src={driverFaceUrl}
                                    alt={r.driverName || 'Driver'}
                                    referrerPolicy="no-referrer"
                                    className="w-10 h-10 rounded-full object-cover border-2 border-emerald-500 shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0">
                                    —
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    <span className="text-[10px] font-bold uppercase text-emerald-700">
                                      Driver
                                    </span>
                                    {r.driverId && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-extrabold uppercase">
                                        {formatVehicleTypeLabel(r.driverVehicleType)}
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-extrabold text-slate-900 truncate max-w-[140px]">
                                    {r.driverName || 'Searching / Unassigned'}
                                  </div>
                                  {r.driverPlate && (
                                    <div className="text-[10px] text-slate-500 font-mono">
                                      {r.driverPlate}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4 text-slate-700 max-w-[240px]">
                            <div className="font-semibold text-slate-900">
                              {r.pickupName} → {r.dropoffName}
                            </div>
                            {r.status === 'completed' && (
                              <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold text-[10px]">
                                <MapPin className="w-3 h-3 text-emerald-700 shrink-0" />
                                <span className="truncate max-w-[190px]">
                                  Ended at: {endedPlaceLabel}
                                </span>
                              </div>
                            )}
                            <div className="text-[10px] text-slate-500 mt-0.5 space-x-2">
                              {r.pickedUpAt && r.pickedUpAt > 0 && (
                                <span>
                                  Picked:{' '}
                                  {new Date(r.pickedUpAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                              {r.completedAt && r.completedAt > 0 && (
                                <span>
                                  Ended:{' '}
                                  {new Date(r.completedAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                              {hasExactEndGps && (
                                <span className="font-mono text-emerald-700">GPS Saved</span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <div>
                              <div className="font-extrabold text-blue-950 inline-flex items-center justify-end gap-1">
                                <Clock className="w-3 h-3 text-blue-600" />
                                {durationInfo.primary}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {r.distanceKm} km
                                {durationInfo.secondary ? ` · ${durationInfo.secondary}` : ''}
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <div>
                              <div className="text-sm font-extrabold text-blue-950">
                                K{r.priceZmw}
                              </div>
                              <div className="text-[10px] font-bold">
                                {r.paidMarkedByDriver ? (
                                  <span className="text-emerald-700">
                                    PAID · {r.paymentMethod.toUpperCase()}
                                  </span>
                                ) : r.status === 'cancelled' ? (
                                  <span className="text-red-600">CANCELLED</span>
                                ) : (
                                  <span className="text-amber-700">UNPAID</span>
                                )}
                                {r.rating > 0 ? ` · ${r.rating}★` : ''}
                              </div>
                              {r.promoCode && (
                                <div className="text-[10px] font-bold text-emerald-700">
                                  {r.promoCode} (-K{r.promoDiscountZmw || 0})
                                </div>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            {r.status === 'completed' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold text-[11px] whitespace-nowrap">
                                <Check className="w-3 h-3" />
                                COMPLETED
                              </span>
                            ) : r.status === 'cancelled' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-100 text-red-800 font-extrabold text-[11px] whitespace-nowrap">
                                <X className="w-3 h-3" />
                                CANCELLED
                              </span>
                            ) : isPickedUp ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-extrabold text-[11px] whitespace-nowrap">
                                <RealIcon name="shield" alt="Picked up" className="w-3.5 h-3.5" />
                                PICKED UP
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-extrabold uppercase text-[10px] whitespace-nowrap">
                                {r.status}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isSelectedForEdit) {
                                    setEditingRideId(null);
                                  } else {
                                    setEditingRideId(r.id);
                                    setRideEditDraft({
                                      distanceKm: r.distanceKm || 0,
                                      priceZmw: r.priceZmw || 0,
                                      promoDiscountZmw: r.promoDiscountZmw || 0,
                                      promoCommissionZmw: r.promoCommissionZmw || 0,
                                      endedLocationName: r.endedLocationName || r.dropoffName || '',
                                    });
                                  }
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold whitespace-nowrap ${
                                  isSelectedForEdit
                                    ? 'bg-blue-700 text-white'
                                    : 'border border-blue-200 hover:bg-blue-50 text-blue-800'
                                }`}
                                title="Edit ride & inspect exact last end point"
                              >
                                <Pencil className="w-3 h-3" />
                                {isSelectedForEdit ? 'Viewing' : 'Edit & Details'}
                              </button>

                              {confirmDeleteRideId === r.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteRide(r)}
                                    className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] font-extrabold whitespace-nowrap"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteRideId(null)}
                                    className="px-1.5 py-1 border border-slate-200 rounded text-[11px] font-bold text-slate-600"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteRideId(r.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 rounded text-[11px] font-bold whitespace-nowrap transition-colors"
                                  title="Delete ride record"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {visibleRides.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          No {rideFilter === 'all' ? '' : `${rideFilter} `}rides recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {/* Section 5: Weekly Favorite Drivers Ranking & Dispatch Priority */}
        {activeSection === 'rankings' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">
                Weekly Favorite Drivers Ranking
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ranked by weekly customer star average and completed rides. Expired weekly or monthly drivers can be kept for renewal or permanently deleted with confirmation.
              </p>
            </div>

            {weeklyRankings.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                No approved drivers ranked yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {weeklyRankings.map((rank, index) => {
                  const matchedDrv = drivers.find((d) => d.uid === rank.driverId);
                  const isDrvExpired = matchedDrv
                    ? matchedDrv.status === 'blocked' ||
                      matchedDrv.subscriptionStatus === 'expired' ||
                      !isSubscriptionCurrentlyActive(
                        matchedDrv.subscriptionStatus,
                        matchedDrv.subscriptionEndDate,
                        nowMs
                      )
                    : false;

                  return (
                    <div
                      key={rank.driverId}
                      className={`bg-white border rounded-2xl p-4 space-y-3 ${
                        isDrvExpired ? 'border-red-200' : 'border-blue-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-extrabold text-xs shrink-0 ${
                              index === 0
                                ? 'bg-blue-700 text-white'
                                : index < 3
                                  ? 'bg-blue-100 text-blue-900'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            #{index + 1}
                          </div>
                          <img
                            src={rank.photo}
                            alt={rank.name}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-full object-cover border-2 border-blue-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-sm font-extrabold text-blue-950 truncate">
                                {rank.name}
                              </h3>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-bold">
                                {formatVehicleTypeLabel(rank.vehicleType)}
                              </span>
                              {isDrvExpired && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-800 font-extrabold uppercase">
                                  Expired
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 truncate">
                              {rank.carModel} · <span className="font-mono">{rank.carPlate}</span>
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="inline-flex items-center gap-1 text-sm font-extrabold font-mono text-blue-800">
                            <RealIcon name="star" alt="Rating" tile={false} className="w-5 h-5" />
                            {rank.weeklyAvgRating.toFixed(2)}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 font-mono">
                            {rank.weeklyRides} weekly trip{rank.weeklyRides === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>

                      {matchedDrv && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-blue-50">
                          <span className="text-[11px] text-slate-500">
                            {isDrvExpired
                              ? 'Subscription expired — keep or delete driver'
                              : 'Active weekly/monthly driver'}
                          </span>
                          {confirmDeleteDriverId === matchedDrv.uid ? (
                            <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                              <button
                                type="button"
                                disabled={deletingDriverId === matchedDrv.uid}
                                onClick={() => void handleDeleteDriver(matchedDrv)}
                                className="px-2 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded text-[11px] font-extrabold whitespace-nowrap"
                              >
                                {deletingDriverId === matchedDrv.uid ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDriverId(null)}
                                className="px-1.5 py-1 text-[11px] font-bold text-slate-600"
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDriverId(matchedDrv.uid)}
                              className="px-2.5 py-1 bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete Driver
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 6: Notification Alarm (All Pending Approvals), Security Alerts & Customer Logins */}
        {activeSection === 'alerts' && (() => {
          const searchTerm = customerLoginSearch.trim().toLowerCase();
          const filteredCustomers = searchTerm
            ? customers.filter(
                (c) =>
                  (c.name || '').toLowerCase().includes(searchTerm) ||
                  (c.email || '').toLowerCase().includes(searchTerm) ||
                  (c.phone || '').toLowerCase().includes(searchTerm)
              )
            : customers;
          const pendingSubsList = subscriptions.filter(
            (s) => s.status === 'pending' || s.status === 'code_issued'
          );
          const pendingDriversList = drivers.filter((d) => d.status === 'pending');

          return (
            <div className="space-y-6">
              {/* Part 0: Live Notification Alarm — Everything Needing Approval Right Now */}
              <div className="bg-white border-2 border-red-300 rounded-2xl p-5 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                      <BellRing className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-lg font-extrabold text-red-950">
                        Notification Alarm — Pending Approvals ({pendingApprovalsTotal})
                      </h2>
                      <p className="text-xs text-slate-600">
                        All pending promo codes, driver subscriptions, and driver registrations appear here immediately and stay in the alarm until approved.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={syncingPendingApprovals}
                    onClick={() => void handleSyncAllPendingApprovals(false)}
                    className="px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingPendingApprovals ? 'animate-spin' : ''}`} />
                    {syncingPendingApprovals ? 'Scanning & Forwarding...' : 'Search & Forward Missing Promos'}
                  </button>
                </div>

                {pendingApprovalsTotal === 0 ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs font-bold text-emerald-900">
                    All caught up — no pending promo codes, subscriptions, or driver registrations waiting for approval.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Pending Promo Codes in Alarm */}
                    {allPendingPromos.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                          Promo Codes Pending Approval ({allPendingPromos.length})
                        </div>
                        <div className="space-y-2">
                          {allPendingPromos.map((p) => (
                            <div
                              key={p.id}
                              className="bg-amber-50/70 border border-amber-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <span className="font-mono font-extrabold text-sm text-blue-950">
                                  {p.code}
                                </span>{' '}
                                <span className="font-bold text-slate-800">— {p.requesterName}</span>
                                <span className="text-slate-600">
                                  {' '}
                                  ({p.socialPlatform} {p.socialHandle} · MoMo {p.momoNumber})
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handlePromoStatus(p, 'active')}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Approve Now
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSection('promos');
                                    setPromoFilter('pending');
                                  }}
                                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-lg"
                                >
                                  Inspect
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Pending Subscriptions in Alarm */}
                    {pendingSubsList.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
                          Driver Subscriptions Pending Approval ({pendingSubsList.length})
                        </div>
                        <div className="space-y-2">
                          {pendingSubsList.map((sub) => (
                            <div
                              key={sub.id}
                              className="bg-blue-50/70 border border-blue-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <span className="font-extrabold text-blue-950">{sub.driverName}</span>{' '}
                                <span className="text-slate-600">
                                  ({sub.planType === 'monthly' ? 'Monthly 30d' : 'Weekly 7d'} · K{sub.amountZmw} · Ref: {sub.momoReference || 'N/A'})
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={activatingDriverId === sub.driverId}
                                  onClick={() => void handleAcceptAndActivateSubscription(sub)}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold rounded-lg inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Accept &amp; Activate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSection('subscriptions');
                                    setSubFilter('pending');
                                  }}
                                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-lg"
                                >
                                  Review
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Pending Driver Registrations in Alarm */}
                    {pendingDriversList.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                          New Driver Registrations Pending Approval ({pendingDriversList.length})
                        </div>
                        <div className="space-y-2">
                          {pendingDriversList.map((drv) => (
                            <div
                              key={drv.uid}
                              className="bg-emerald-50/70 border border-emerald-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <span className="font-extrabold text-slate-900">{drv.name}</span>{' '}
                                <span className="text-slate-600">
                                  ({formatVehicleTypeLabel(drv.vehicleType)} · {drv.carModel} · {drv.carPlate})
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleSetDriverStatus(drv.uid, 'active')}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Approve Driver
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSection('drivers');
                                    setDriverFilter('pending');
                                  }}
                                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-lg"
                                >
                                  Inspect
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Part A: Activity & Security Alerts Feed */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-blue-950">
                      Alert History &amp; Security Logins ({adminAlerts.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Live promo code approval notifications and unauthorized Admin login attempts. Admin can delete individual alerts or clear all.
                    </p>
                  </div>

                  {adminAlerts.length > 0 && (
                    confirmClearAllAlerts ? (
                      <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                        <button
                          type="button"
                          disabled={clearingAllAlerts}
                          onClick={() => void handleClearAllAlerts()}
                          className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {clearingAllAlerts ? 'Deleting...' : `Confirm Delete All (${adminAlerts.length})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAllAlerts(false)}
                          className="px-2 py-1 text-xs font-bold text-slate-600 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAllAlerts(true)}
                        className="px-3 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete All Alerts ({adminAlerts.length})
                      </button>
                    )
                  )}
                </div>

                {adminAlerts.length === 0 ? (
                  <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                    No promo approval alerts or security alerts recorded.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {adminAlerts.map((alert) => {
                      const isPromoApprovalAlert =
                        alert.alertType === 'promo_approval' ||
                        alert.reason.toLowerCase().includes('promo code');
                      const isSubApprovalAlert =
                        !isPromoApprovalAlert &&
                        (alert.alertType === 'subscription_approval' ||
                          alert.reason.toLowerCase().includes('subscription'));

                      return (
                        <div
                          key={alert.id}
                          className={`bg-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border ${
                            isPromoApprovalAlert
                              ? alert.read
                                ? 'border-blue-200 bg-blue-50/15'
                                : 'border-amber-400 bg-amber-50/40'
                              : isSubApprovalAlert
                                ? alert.read
                                  ? 'border-blue-200 bg-blue-50/15'
                                  : 'border-blue-400 bg-blue-50/50'
                                : alert.read
                                  ? 'border-blue-100 opacity-80'
                                  : 'border-red-300 bg-red-50/30'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={alert.photoUrl || DEFAULT_DRIVER_PHOTO}
                              alt={alert.name}
                              referrerPolicy="no-referrer"
                              className={`w-10 h-10 rounded-full object-cover border-2 shrink-0 ${
                                isPromoApprovalAlert
                                  ? 'border-amber-400'
                                  : isSubApprovalAlert
                                    ? 'border-blue-400'
                                    : 'border-red-200'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-extrabold text-slate-900 truncate">
                                  {alert.name} (<span className="font-mono text-xs">{alert.email}</span>)
                                </span>
                                <span
                                  className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${
                                    isPromoApprovalAlert
                                      ? 'bg-amber-100 text-amber-900'
                                      : isSubApprovalAlert
                                        ? 'bg-blue-100 text-blue-900'
                                        : 'bg-red-100 text-red-800'
                                  }`}
                                >
                                  {isPromoApprovalAlert
                                    ? 'Promo Approval'
                                    : isSubApprovalAlert
                                      ? 'Subscription Approval'
                                      : 'Security Alert'}
                                </span>
                              </div>
                              <div
                                className={`text-xs font-semibold mt-0.5 ${
                                  isPromoApprovalAlert || isSubApprovalAlert
                                    ? 'text-blue-900'
                                    : 'text-red-700'
                                }`}
                              >
                                {alert.reason}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {isPromoApprovalAlert && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!alert.read) void handleMarkAlertRead(alert.id);
                                  setSection('promos');
                                  setPromoFilter('pending');
                                }}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Review &amp; Approve Promo
                              </button>
                            )}
                            {isSubApprovalAlert && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSection('subscriptions');
                                  setSubFilter('pending');
                                }}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Review &amp; Approve Subscription
                              </button>
                            )}
                            {!alert.read && (
                              <button
                                type="button"
                                onClick={() => handleMarkAlertRead(alert.id)}
                                className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-lg whitespace-nowrap"
                              >
                                Mark Read
                              </button>
                            )}
                            {confirmDeleteAlertId === alert.id ? (
                              <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteAlertId(null);
                                    void handleDeleteAlert(alert.id);
                                  }}
                                  className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] font-extrabold"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAlertId(null)}
                                  className="px-1.5 py-1 text-[11px] font-bold text-slate-600"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAlertId(alert.id)}
                                className="px-2.5 py-1.5 text-red-700 bg-red-50 hover:bg-red-600 hover:text-white border border-red-200 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors"
                                title="Delete alert"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Part B: Registered Customer Logins Management */}
              <div className="space-y-3 pt-2 border-t border-blue-100">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-blue-950">
                      Registered Customer Logins ({customers.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Signed-in passenger login profiles stored in B-Express Nakonde. Top Admin can delete any customer login profile from the system.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={customerLoginSearch}
                      onChange={(e) => setCustomerLoginSearch(e.target.value)}
                      placeholder="Search name, email or phone..."
                      className="w-full pl-8 pr-3 py-2 bg-white border border-blue-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {filteredCustomers.length === 0 ? (
                  <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                    {customers.length === 0
                      ? 'No customer login profiles registered yet.'
                      : 'No customer login profiles match your search.'}
                  </div>
                ) : (
                  <div className="bg-white border border-blue-100 rounded-2xl overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-blue-50/70 border-b border-blue-100 text-blue-950">
                        <tr>
                          <th className="py-3 px-4 font-bold">Customer Face &amp; Name</th>
                          <th className="py-3 px-4 font-bold">Login Email</th>
                          <th className="py-3 px-4 font-bold">Phone</th>
                          <th className="py-3 px-4 font-bold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-blue-50">
                        {filteredCustomers.map((cust) => (
                          <tr key={cust.uid} className="hover:bg-blue-50/30">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={cust.photoUrl || DEFAULT_DRIVER_PHOTO}
                                  alt={cust.name}
                                  referrerPolicy="no-referrer"
                                  className="w-9 h-9 rounded-full object-cover border-2 border-blue-300 shrink-0"
                                />
                                <div className="font-extrabold text-slate-900">
                                  {cust.name || 'Customer'}
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-700">
                              {cust.email}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600">
                              {cust.phone || '—'}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {confirmDeleteCustomerUid === cust.uid ? (
                                <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                                  <button
                                    type="button"
                                    disabled={deletingCustomerUid === cust.uid}
                                    onClick={() => void handleDeleteCustomer(cust)}
                                    className="px-2 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded text-[11px] font-extrabold whitespace-nowrap"
                                  >
                                    {deletingCustomerUid === cust.uid ? 'Deleting...' : 'Confirm Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCustomerUid(null)}
                                    className="px-1.5 py-1 text-[11px] font-bold text-slate-600"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCustomerUid(cust.uid)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete Login
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Section 7: Separate Vehicles vs Motorbikes Rates, Peak Hours (+5%) & Subscription Plans */}
        {activeSection === 'pricing' && (() => {
          const peakNowActive = isPeakHourActive(priceDraft, nowMs);
          const peakPct = priceDraft.peakSurchargePercent ?? 5;
          const carCategories = RIDE_CATEGORIES.filter((c) => c.vehicleType === 'car');
          const motoCategories = RIDE_CATEGORIES.filter((c) => c.vehicleType === 'motorcycle');
          const truckCategories = RIDE_CATEGORIES.filter((c) => c.vehicleType === 'truck');

          return (
            <form
              onSubmit={handleSavePricing}
              className="bg-white border border-blue-100 rounded-2xl p-5 sm:p-6 max-w-4xl space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-blue-950">
                    Motorbikes, Taxi Cars &amp; Ride Trucks Rates, Peak Hours &amp; Subscriptions
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Manage separate Motorbike, Taxi Car, and Ride Truck cargo fare segments, control Peak Hours (+{peakPct}%), and update Weekly/Monthly driver subscriptions live.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border shrink-0 ${
                    peakNowActive
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <RealIcon name="clock" alt="Peak" className="w-4 h-4" />
                  {peakNowActive ? `PEAK ACTIVE (+${peakPct}%)` : 'OFF-PEAK NOW'}
                </span>
              </div>

              {/* SEGMENT A: Peak Hours Control (+5% Default) */}
              <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                      <RealIcon name="clock" alt="Peak Hours" className="w-5 h-5" />
                      Peak Hours Control & Surcharge (%)
                    </div>
                    <p className="text-[11px] text-amber-900/80 mt-0.5">
                      Automatically adds +{peakPct}% during busy morning & evening Nakonde rush hours, or force peak pricing on immediately.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center justify-between gap-3 bg-white border border-amber-200 rounded-xl px-3.5 py-2.5 cursor-pointer">
                    <div>
                      <div className="text-xs font-extrabold text-blue-950">Enable Scheduled Peak Hours</div>
                      <div className="text-[11px] text-slate-500">Apply surcharge automatically during peak windows</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(priceDraft.peakHoursEnabled ?? true)}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({ ...prev, peakHoursEnabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-amber-600"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 bg-white border border-amber-200 rounded-xl px-3.5 py-2.5 cursor-pointer">
                    <div>
                      <div className="text-xs font-extrabold text-blue-950">Force Peak Hours ON Now</div>
                      <div className="text-[11px] text-slate-500">Manual override for rain, holidays, or border rush</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(priceDraft.peakHoursForceActive ?? false)}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({
                          ...prev,
                          peakHoursForceActive: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-amber-600"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Amount Added (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={1}
                      value={priceDraft.peakSurchargePercent ?? 5}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({
                          ...prev,
                          peakSurchargePercent: Number(e.target.value),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 bg-white border border-amber-300 rounded-xl text-sm font-mono font-extrabold text-amber-900 outline-none focus:border-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Morning Start (0–23h)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      step={1}
                      value={priceDraft.peakMorningStartHour ?? 7}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({
                          ...prev,
                          peakMorningStartHour: Number(e.target.value),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 bg-white border border-amber-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Morning End (0–23h)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      step={1}
                      value={priceDraft.peakMorningEndHour ?? 9}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({
                          ...prev,
                          peakMorningEndHour: Number(e.target.value),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 bg-white border border-amber-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Evening Start (0–23h)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      step={1}
                      value={priceDraft.peakEveningStartHour ?? 17}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({
                          ...prev,
                          peakEveningStartHour: Number(e.target.value),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 bg-white border border-amber-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-950 mb-1">
                      Evening End (0–23h)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      step={1}
                      value={priceDraft.peakEveningEndHour ?? 20}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({
                          ...prev,
                          peakEveningEndHour: Number(e.target.value),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 bg-white border border-amber-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-amber-600"
                    />
                  </div>
                </div>
              </div>

              {/* SEGMENT B (TOP): Motorbikes Rate Segment */}
              <div className="bg-sky-50/50 border border-sky-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-sky-950 flex items-center gap-1.5">
                    <RealIcon name="moto" alt="Motorbikes" className="w-7 h-5" />
                    Segment 1: Motorbikes Ride Rates &amp; Categories
                  </div>
                  <span className="text-[11px] font-bold text-sky-700">Cheap → Expensive</span>
                </div>

                {/* 2 Real Motorbike Categories */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {motoCategories.map((cat) => {
                    const fieldKey: keyof PricingSettings =
                      cat.id === 'moto_express' ? 'motoExpressMultiplier' : 'motoBudgetMultiplier';
                    const fallbackVal = cat.id === 'moto_express' ? 1.35 : 1.0;
                    const sampleFare = calculateNakondeFare(
                      'Nakonde Market',
                      'Nakonde Bus Station',
                      'town',
                      2.0,
                      priceDraft,
                      'motorcycle',
                      cat.id,
                      nowMs
                    );
                    return (
                      <div
                        key={cat.id}
                        className="bg-white border border-sky-200 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            src={cat.image}
                            alt={cat.name}
                            referrerPolicy="no-referrer"
                            className="w-16 h-11 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-blue-950 truncate">{cat.name}</div>
                            <div className="text-[10px] font-bold text-sky-700 uppercase tracking-wide">
                              {cat.tierLabel}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Rate Multiplier
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            max={3.0}
                            step={0.05}
                            value={(priceDraft[fieldKey] as number) ?? fallbackVal}
                            onChange={(e) =>
                              setPriceDraft((prev) => ({
                                ...prev,
                                [fieldKey]: Number(e.target.value),
                              }))
                            }
                            className="w-24 min-h-[34px] px-2.5 bg-sky-50/50 border border-sky-200 rounded-lg text-xs font-mono font-extrabold text-right outline-none focus:border-sky-600"
                          />
                        </div>
                        <div className="text-[11px] text-slate-600 flex items-center justify-between border-t border-sky-100 pt-1.5">
                          <span>Town sample:</span>
                          <span className="font-mono font-extrabold text-blue-950">
                            K{sampleFare.priceZmw}
                            {sampleFare.peakHourApplied ? ` (+${sampleFare.peakPercent}%)` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Independent Motorbike Rates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { key: 'motoWithinTownFlat', label: 'Moto Within Town Flat (K)', fallback: 20 },
                    { key: 'motoMarketToBorderPrice', label: 'Moto Market → Border (K)', fallback: 25 },
                    { key: 'motoBaseFare', label: 'Moto Base Fare (K)', fallback: 15 },
                    { key: 'motoPerKmRate', label: 'Moto Price per KM (K)', fallback: 5 },
                  ].map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={(priceDraft[field.key as keyof PricingSettings] as number) ?? field.fallback}
                        onChange={(e) =>
                          setPriceDraft((prev) => ({
                            ...prev,
                            [field.key]: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 bg-white border border-sky-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-sky-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* SEGMENT C (DOWN): Vehicles (Cars) Rate Segment */}
              <div className="bg-blue-50/40 border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-blue-950 flex items-center gap-1.5">
                    <RealIcon name="car" alt="Vehicles" className="w-7 h-5" />
                    Segment 2: Vehicles (Cars) Ride Rates &amp; Categories
                  </div>
                  <span className="text-[11px] font-bold text-blue-700">Cheapest → Most Expensive</span>
                </div>

                {/* 3 Real Car Categories */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {carCategories.map((cat) => {
                    const fieldKey: keyof PricingSettings =
                      cat.id === 'car_economy'
                        ? 'carEconomyMultiplier'
                        : cat.id === 'car_executive'
                        ? 'carExecutiveMultiplier'
                        : 'carComfortMultiplier';
                    const fallbackVal =
                      cat.id === 'car_economy' ? 0.85 : cat.id === 'car_executive' ? 1.45 : 1.0;
                    const sampleFare = calculateNakondeFare(
                      'Nakonde Market',
                      'Nakonde Bus Station',
                      'town',
                      2.0,
                      priceDraft,
                      'car',
                      cat.id,
                      nowMs
                    );
                    return (
                      <div
                        key={cat.id}
                        className="bg-white border border-blue-200 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            src={cat.image}
                            alt={cat.name}
                            referrerPolicy="no-referrer"
                            className="w-16 h-11 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-blue-950 truncate">{cat.name}</div>
                            <div className="text-[10px] font-bold text-blue-700 uppercase tracking-wide">
                              {cat.tierLabel}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Rate Multiplier
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            max={3.0}
                            step={0.05}
                            value={(priceDraft[fieldKey] as number) ?? fallbackVal}
                            onChange={(e) =>
                              setPriceDraft((prev) => ({
                                ...prev,
                                [fieldKey]: Number(e.target.value),
                              }))
                            }
                            className="w-24 min-h-[34px] px-2.5 bg-blue-50/50 border border-blue-200 rounded-lg text-xs font-mono font-extrabold text-right outline-none focus:border-blue-600"
                          />
                        </div>
                        <div className="text-[11px] text-slate-600 flex items-center justify-between border-t border-blue-100 pt-1.5">
                          <span>Town sample:</span>
                          <span className="font-mono font-extrabold text-blue-950">
                            K{sampleFare.priceZmw}
                            {sampleFare.peakHourApplied ? ` (+${sampleFare.peakPercent}%)` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Car Base & Route Prices */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { key: 'withinTownFlat', label: 'Car Within Town Flat (K)', step: 1 },
                    { key: 'marketToBorderPrice', label: 'Car Market → Border (K)', step: 1 },
                    { key: 'townToTundumaPrice', label: 'Car Town → Tunduma (K)', step: 1 },
                    { key: 'baseFare', label: 'Car Base Fare (K)', step: 1 },
                    { key: 'perKmRate', label: 'Car Price per KM (K)', step: 1 },
                    { key: 'shortTripMin', label: 'Car Short Trip Min (K)', step: 1 },
                    { key: 'shortTripMax', label: 'Car Short Trip Max (K)', step: 1 },
                    { key: 'longTripMin', label: 'Car Long Trip Min (K)', step: 1 },
                    { key: 'longTripMax', label: 'Car Long Trip Max (K)', step: 1 },
                  ].map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={field.step}
                        value={(priceDraft[field.key as keyof PricingSettings] as number) ?? 0}
                        onChange={(e) =>
                          setPriceDraft((prev) => ({
                            ...prev,
                            [field.key]: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 bg-white border border-blue-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-blue-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* SEGMENT C2: Ride Trucks (Goods & Cargo) Rate Segment */}
              <div className="bg-amber-50/50 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                    <RealIcon name="truck" alt="Ride Trucks" className="w-7 h-5" />
                    Segment 3: Ride Trucks (Goods &amp; Cargo) Rates &amp; Categories
                  </div>
                  <span className="text-[11px] font-bold text-amber-800">1 Ton → 10 Ton</span>
                </div>

                {/* 3 Real Ride Truck Categories */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {truckCategories.map((cat) => {
                    const fieldKey: keyof PricingSettings =
                      cat.id === 'truck_heavy'
                        ? 'truckHeavyMultiplier'
                        : cat.id === 'truck_canter'
                          ? 'truckCanterMultiplier'
                          : 'truckPickupMultiplier';
                    const fallbackVal =
                      cat.id === 'truck_heavy' ? 2.6 : cat.id === 'truck_canter' ? 1.65 : 1.0;
                    const sampleFare = calculateNakondeFare(
                      'Nakonde Market',
                      'Nakonde Bus Station',
                      'town',
                      2.0,
                      priceDraft,
                      'truck',
                      cat.id,
                      nowMs
                    );
                    return (
                      <div
                        key={cat.id}
                        className="bg-white border border-amber-200 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            src={cat.image}
                            alt={cat.name}
                            referrerPolicy="no-referrer"
                            className="w-16 h-11 rounded-lg object-cover border border-amber-200 bg-white shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-amber-950 truncate">{cat.name}</div>
                            <div className="text-[10px] font-bold text-amber-800 uppercase tracking-wide">
                              {cat.seats}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-slate-600">
                            Rate Multiplier
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            max={5.0}
                            step={0.05}
                            value={(priceDraft[fieldKey] as number) ?? fallbackVal}
                            onChange={(e) =>
                              setPriceDraft((prev) => ({
                                ...prev,
                                [fieldKey]: Number(e.target.value),
                              }))
                            }
                            className="w-24 min-h-[34px] px-2.5 bg-amber-50/50 border border-amber-200 rounded-lg text-xs font-mono font-extrabold text-right outline-none focus:border-amber-600"
                          />
                        </div>
                        <div className="text-[11px] text-slate-600 flex items-center justify-between border-t border-amber-100 pt-1.5">
                          <span>Town cargo sample:</span>
                          <span className="font-mono font-extrabold text-amber-950">
                            K{sampleFare.priceZmw}
                            {sampleFare.peakHourApplied ? ` (+${sampleFare.peakPercent}%)` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Independent Ride Truck Base & Route Rates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { key: 'truckWithinTownFlat', label: 'Truck Within Town Flat (K)', fallback: 120 },
                    { key: 'truckMarketToBorderPrice', label: 'Truck Market → Border (K)', fallback: 180 },
                    { key: 'truckBaseFare', label: 'Truck Base Fare (K)', fallback: 80 },
                    { key: 'truckPerKmRate', label: 'Truck Price per KM (K)', fallback: 25 },
                  ].map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={(priceDraft[field.key as keyof PricingSettings] as number) ?? field.fallback}
                        onChange={(e) =>
                          setPriceDraft((prev) => ({
                            ...prev,
                            [field.key]: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 bg-white border border-amber-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-amber-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* SEGMENT D: Driver Subscription Pricing (Motorbikes, Cars & Ride Trucks) & Admin Contact */}
              <div className="bg-slate-50 border border-blue-100 rounded-2xl p-4 space-y-4">
                <div className="text-xs font-extrabold uppercase tracking-wider text-blue-950 flex items-center gap-1.5">
                  <RealIcon name="cash" alt="Subscriptions" className="w-5 h-5" />
                  Driver Subscription Prices (Motorbikes, Taxi Cars &amp; Ride Trucks) &amp; Admin Contact
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {[
                    { key: 'motoWeeklySubscriptionZmw', label: 'Motorbike Weekly Plan - 7 Days (K)', step: 1, fallback: 60 },
                    { key: 'motoMonthlySubscriptionZmw', label: 'Motorbike Monthly Plan - 30 Days (K)', step: 1, fallback: 200 },
                    { key: 'weeklySubscriptionZmw', label: 'Taxi Car Weekly Plan - 7 Days (K)', step: 1, fallback: 100 },
                    { key: 'monthlySubscriptionZmw', label: 'Taxi Car Monthly Plan - 30 Days (K)', step: 1, fallback: 350 },
                    { key: 'truckWeeklySubscriptionZmw', label: 'Ride Truck Weekly Plan - 7 Days (K)', step: 1, fallback: 150 },
                    { key: 'truckMonthlySubscriptionZmw', label: 'Ride Truck Monthly Plan - 30 Days (K)', step: 1, fallback: 500 },
                  ].map((field) => (
                    <div key={field.key}>
                      <label className="block text-xs font-bold text-blue-950 mb-1">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={10000}
                        step={field.step}
                        value={(priceDraft[field.key as keyof PricingSettings] as number) ?? field.fallback}
                        onChange={(e) =>
                          setPriceDraft((prev) => ({
                            ...prev,
                            [field.key]: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[42px] px-3.5 bg-white border border-blue-200 rounded-xl text-sm font-mono font-extrabold outline-none focus:border-blue-600"
                      />
                    </div>
                  ))}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      B-Express Admin Contact Phone
                    </label>
                    <input
                      type="text"
                      value={priceDraft.adminMomoNumber}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({ ...prev, adminMomoNumber: e.target.value }))
                      }
                      className="w-full min-h-[42px] px-3.5 bg-white border border-blue-200 rounded-xl text-sm font-mono outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      B-Express Office Location / Name
                    </label>
                    <input
                      type="text"
                      value={priceDraft.adminMomoName}
                      onChange={(e) =>
                        setPriceDraft((prev) => ({ ...prev, adminMomoName: e.target.value }))
                      }
                      className="w-full min-h-[42px] px-3.5 bg-white border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPricing}
                className="min-h-[46px] px-6 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-extrabold text-sm rounded-xl transition-colors"
              >
                {savingPricing ? 'Saving Live Rates & Peak Hours...' : 'Save All Motorbikes, Vehicles & Peak Hours Settings'}
              </button>
            </form>
          );
        })()}

        {/* Section 7B: Full App Controls CMS (Buttons, Intro, Home, Promotions & Feature Access) */}
        {activeSection === 'app_controls' && (
          <form
            onSubmit={handleSaveAppConfig}
            className="bg-white border border-blue-100 rounded-2xl p-5 sm:p-6 max-w-3xl space-y-6"
          >
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">
                App Controls, Buttons, Promotions & Feature Access
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Customize every button label, Intro Page, Home promotion banner, and live access toggles across the entire app.
              </p>
            </div>

            {/* Feature Access Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-blue-50/40 border border-blue-100 rounded-2xl p-4">
              {[
                { key: 'showIntroPage', label: 'Show Intro Splash Page on Launch' },
                { key: 'promoBannerEnabled', label: 'Show Home Promotion Banner' },
                { key: 'motorcyclesEnabled', label: 'Enable Motorbike Rides' },
                { key: 'trucksEnabled', label: 'Enable Ride Trucks (Goods & Cargo)' },
                { key: 'promoCodesEnabled', label: 'Enable Promo Codes Access' },
                { key: 'allowNewDriverSignups', label: 'Allow New Driver Registrations' },
              ].map((tog) => (
                <label
                  key={tog.key}
                  className="flex items-center justify-between gap-3 bg-white border border-blue-100 rounded-xl px-3.5 py-2.5 cursor-pointer text-xs font-bold text-blue-950"
                >
                  <span>{tog.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(
                      tog.key === 'trucksEnabled'
                        ? configDraft.trucksEnabled ?? true
                        : configDraft[tog.key as keyof AppConfig]
                    )}
                    onChange={(e) =>
                      setConfigDraft((prev) => ({
                        ...prev,
                        [tog.key]: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-blue-700"
                  />
                </label>
              ))}
            </div>

            {/* Button Text Controls */}
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
                App Button Labels
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {[
                  { key: 'requestRideButtonText', label: 'Primary Request Ride Button' },
                  { key: 'carButtonText', label: 'Car Option Button' },
                  { key: 'motoButtonText', label: 'Motorbike Option Button' },
                  { key: 'truckButtonText', label: 'Ride Truck Option Button' },
                  { key: 'driverPortalButtonText', label: 'Driver Portal Button' },
                  { key: 'promoButtonText', label: 'Promo Codes Button' },
                  { key: 'introButtonText', label: 'Intro Enter Button' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {f.label}
                    </label>
                    <input
                      type="text"
                      required
                      value={String(configDraft[f.key as keyof AppConfig] || '')}
                      onChange={(e) =>
                        setConfigDraft((prev) => ({
                          ...prev,
                          [f.key]: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-semibold outline-none focus:border-blue-600"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Intro & Home Content */}
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
                Intro Page, Home Page & Promotion Banner
              </h3>
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Intro Title</label>
                  <input
                    type="text"
                    required
                    value={configDraft.introTitle}
                    onChange={(e) => setConfigDraft((prev) => ({ ...prev, introTitle: e.target.value }))}
                    className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Intro Subtitle</label>
                  <input
                    type="text"
                    required
                    value={configDraft.introSubtitle}
                    onChange={(e) => setConfigDraft((prev) => ({ ...prev, introSubtitle: e.target.value }))}
                    className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Home Hero Title</label>
                  <input
                    type="text"
                    required
                    value={configDraft.homeTitle}
                    onChange={(e) => setConfigDraft((prev) => ({ ...prev, homeTitle: e.target.value }))}
                    className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Home Hero Subtitle</label>
                  <input
                    type="text"
                    required
                    value={configDraft.homeSubtitle}
                    onChange={(e) => setConfigDraft((prev) => ({ ...prev, homeSubtitle: e.target.value }))}
                    className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Promotion Banner Title
                    </label>
                    <input
                      type="text"
                      value={configDraft.promoBannerTitle}
                      onChange={(e) =>
                        setConfigDraft((prev) => ({ ...prev, promoBannerTitle: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Promotion Banner Text
                    </label>
                    <input
                      type="text"
                      value={configDraft.promoBannerText}
                      onChange={(e) =>
                        setConfigDraft((prev) => ({ ...prev, promoBannerText: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Promo Code Defaults */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Promo Rider Discount (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={configDraft.defaultPromoDiscountPercent}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({
                      ...prev,
                      defaultPromoDiscountPercent: Number(e.target.value),
                    }))
                  }
                  className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Creator Commission / Ride (K)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={configDraft.defaultPromoCommissionZmw}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({
                      ...prev,
                      defaultPromoCommissionZmw: Number(e.target.value),
                    }))
                  }
                  className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-mono font-bold outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              className="min-h-[46px] px-6 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-extrabold text-sm rounded-xl transition-colors"
            >
              {savingConfig ? 'Saving App Controls...' : 'Save Live App Controls'}
            </button>
          </form>
        )}

        {/* Section 8: Main Admin & Helper Admin Emails */}
        {isMainAdmin && activeSection === 'admins' && (
          <div className="space-y-5 max-w-2xl">
            {/* Main Admin Card */}
            <div className="bg-white border border-blue-100 rounded-2xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-lg font-extrabold text-blue-950">
                  Main Admin &amp; Contact
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  The Main Admin (<span className="font-mono font-bold text-blue-900">{MAIN_ADMIN_EMAIL}</span>) owns full control and can add or remove trusted Helper Admin emails below.
                </p>
              </div>

              <div className="border border-blue-200 bg-blue-50/40 rounded-xl px-4 py-3.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-blue-700 shrink-0" />
                  <div>
                    <div className="font-mono font-extrabold text-blue-950">{MAIN_ADMIN_EMAIL}</div>
                    <div className="text-[11px] text-emerald-700 font-bold">
                      Main Admin · Full Access · Locked in Security Rules
                    </div>
                  </div>
                </div>
                <RealIcon name="shield" alt="Verified" className="w-6 h-6 shrink-0" />
              </div>

              <div className="border border-blue-200 bg-white rounded-xl px-4 py-3.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <RealIcon name="phone" alt="Admin Phone" className="w-6 h-6 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500 font-semibold">Admin Contact Number</div>
                    <div className="font-mono font-extrabold text-blue-950 text-sm">
                      {pricing.adminMomoNumber || ADMIN_CONTACT_PHONE}
                    </div>
                  </div>
                </div>
                <a
                  href={`tel:${(pricing.adminMomoNumber || ADMIN_CONTACT_PHONE).replace(/\s+/g, '')}`}
                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-[11px] font-bold"
                >
                  Call
                </a>
              </div>
            </div>

            {/* Helper Admin Emails Provision */}
            <div className="bg-white border border-blue-200 rounded-2xl p-5 sm:p-6 space-y-5">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0" />
                  <h3 className="text-base font-extrabold text-blue-950">
                    Helper Admin Emails ({helperAdmins.length})
                  </h3>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Add trusted Google email addresses who can sign in and help manage the Admin panel (subscriptions, promo code approvals, Notification Alarm, drivers, rides, and settings). Only the Main Admin can add or delete Helper Admin emails.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAddHelperAdmin(newHelperAdminEmail, newHelperAdminName);
                }}
                className="bg-blue-50/50 border border-blue-200 rounded-xl p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Helper Admin Google Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={newHelperAdminEmail}
                      onChange={(e) => setNewHelperAdminEmail(e.target.value)}
                      placeholder="helper@gmail.com"
                      className="w-full min-h-[40px] px-3 bg-white border border-blue-300 rounded-xl text-xs font-mono outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Helper Name (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={newHelperAdminName}
                      onChange={(e) => setNewHelperAdminName(e.target.value)}
                      placeholder="e.g. Nakonde Admin Assistant"
                      className="w-full min-h-[40px] px-3 bg-white border border-blue-300 rounded-xl text-xs outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingHelperAdmin}
                  className="min-h-[40px] px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" />
                  {savingHelperAdmin ? 'Adding Helper Admin...' : 'Add Helper Admin Email'}
                </button>
              </form>

              {helperAdmins.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-4 border border-dashed border-blue-200 rounded-xl">
                  No Helper Admin emails added yet. Add a trusted Google email above to help manage B-Express.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {helperAdmins.map((ha) => (
                    <div
                      key={ha.email}
                      className="border border-blue-100 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-extrabold text-blue-950">
                            {ha.email}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold uppercase">
                            Authorized Admin Helper
                          </span>
                        </div>
                        {ha.name && (
                          <div className="text-[11px] text-slate-600 mt-0.5">{ha.name}</div>
                        )}
                      </div>

                      {confirmRemoveHelperAdminEmail === ha.email ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleRemoveHelperAdmin(ha.email)}
                            className="px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-[11px] font-extrabold"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveHelperAdminEmail(null)}
                            className="px-2.5 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-[11px] font-bold"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveHelperAdminEmail(ha.email)}
                          className="px-2.5 py-1.5 border border-red-200 text-red-700 hover:bg-red-50 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove Admin
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* HOMEPAGE ADVERTS & PROMOTIONS MANAGER */}
        {activeSection === 'adverts' && (
          <AdminAdvertsPanel
            adverts={homepageAdverts}
            adminEmail={user.email || MAIN_ADMIN_EMAIL}
            nowMs={nowMs}
            onStatusMessage={setAdminActionMsg}
          />
        )}
      </main>
    </div>
  );
}
