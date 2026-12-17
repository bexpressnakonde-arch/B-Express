import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  Check,
  Mail,
  PauseCircle,
  Pencil,
  Trash2,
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
  applyPromoDiscount,
  calculateApproxPromoPayout,
  calculateNakondeFare,
  computeWeeklyDriverRankings,
  formatSubscriptionCountdown,
  formatVehicleTypeLabel,
  getSubscriptionAmountZmw,
  getSubscriptionDurationMs,
  isInsideNakondeBounds,
  isPeakHourActive,
  isSubscriptionCurrentlyActive,
} from '../data/nakondePlaces';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type {
  AdminAlert,
  AppConfig,
  CustomerProfile,
  DriverProfile,
  DriverPublic,
  PricingSettings,
  PromoCodeRecord,
  RideRecord,
  SubscriptionPlan,
  SubscriptionRecord,
  VehicleType,
} from '../types';
import { NakondeMap } from './NakondeMap';
import { SubscriptionCalendar } from './SubscriptionCalendar';

interface AdminViewProps {
  user: User | null;
  pricing: PricingSettings;
  appConfig: AppConfig;
  onRequireAuth: () => void;
  onSignOut: () => void;
}

type AdminSection =
  | 'overview'
  | 'subscriptions'
  | 'drivers'
  | 'promos'
  | 'rides'
  | 'rankings'
  | 'alerts'
  | 'pricing'
  | 'app_controls'
  | 'admins';

export function AdminView({ user, pricing, appConfig, onRequireAuth, onSignOut }: AdminViewProps) {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [section, setSection] = useState<AdminSection>('overview');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Collections
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCodeRecord[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<AdminAlert[]>([]);

  // UI Helpers
  const [subFilter, setSubFilter] = useState<'pending' | 'active' | 'expired'>('pending');
  const [activationFlow, setActivationFlow] = useState<
    Record<string, { open?: boolean; plan?: SubscriptionPlan }>
  >({});
  const [matchedPlanEdits, setMatchedPlanEdits] = useState<Record<string, SubscriptionPlan>>({});
  const [activatingDriverId, setActivatingDriverId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [adminActionMsg, setAdminActionMsg] = useState<string | null>(null);
  const [promoEdits, setPromoEdits] = useState<
    Record<string, { discount: number; commission: number; momoNumber: string; payoutInput?: string }>
  >({});
  const [editingRideId, setEditingRideId] = useState<string | null>(null);
  const [rideEditDraft, setRideEditDraft] = useState<{
    distanceKm: number;
    priceZmw: number;
    promoDiscountZmw: number;
    promoCommissionZmw: number;
  }>({ distanceKm: 0, priceZmw: 0, promoDiscountZmw: 0, promoCommissionZmw: 0 });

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

  // Verify admin authorization & send notification to /admin_alerts if rejected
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
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Silent fail if unverified or offline
      }
    };

    const verify = () => {
      if (!user || !user.email) {
        setIsAuthorized(false);
        setCheckingAuth(false);
        return;
      }
      const emailLower = user.email.toLowerCase();
      const ok = emailLower === MAIN_ADMIN_EMAIL.toLowerCase() && user.emailVerified;
      setIsAuthorized(ok);
      setCheckingAuth(false);
      if (!ok) {
        void logUnauthorizedAttempt(user);
      }
    };
    verify();
    return () => {
      cancelled = true;
      void cancelled;
    };
  }, [user]);

  // Live listeners when authorized (sole Admin: bexpressnakonde@gmail.com)
  useEffect(() => {
    if (!isAuthorized) return;

    const unsubCustomers = onSnapshot(
      query(collection(db, 'users_customers'), limit(100)),
      (snap) => setCustomers(snap.docs.map((d) => d.data() as CustomerProfile)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'users_customers')
    );

    const unsubDrivers = onSnapshot(
      query(collection(db, 'drivers'), limit(100)),
      (snap) => setDrivers(snap.docs.map((d) => d.data() as DriverProfile)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'drivers')
    );

    const unsubRides = onSnapshot(
      query(collection(db, 'rides'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) =>
        setRides(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RideRecord, 'id'>),
          }))
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );

    const unsubSubs = onSnapshot(
      query(collection(db, 'subscriptions'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) =>
        setSubscriptions(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubscriptionRecord, 'id'>),
          }))
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'subscriptions')
    );

    const unsubPromos = onSnapshot(
      query(collection(db, 'promo_codes'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) =>
        setPromoCodes(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PromoCodeRecord, 'id'>),
          }))
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'promo_codes')
    );

    const unsubAlerts = onSnapshot(
      query(collection(db, 'admin_alerts'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) =>
        setAdminAlerts(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdminAlert, 'id'>),
          }))
        ),
      (err) => handleFirestoreError(err, OperationType.LIST, 'admin_alerts')
    );

    return () => {
      unsubCustomers();
      unsubDrivers();
      unsubRides();
      unsubSubs();
      unsubPromos();
      unsubAlerts();
    };
  }, [isAuthorized]);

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
          isInsideNakondeBounds(d.lat, d.lng)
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
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code);
    }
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

      batch.update(doc(db, 'subscriptions', sub.id), {
        status: 'active',
        planType: matchedPlan,
        amountZmw: finalAmountZmw,
        startDate: startMs,
        endDate: endMs,
        receiptCode: '',
        approvedByAdmin: user.email,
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
      await batch.commit();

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
        `${sub.driverName} is now ACTIVATED on ${matchedPlan === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)'}! Countdown and calendar day tracking started immediately.`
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
      await batch.commit();

      setActivationFlow((prev) => ({
        ...prev,
        [drv.uid]: { open: false, plan: undefined },
      }));
      setAdminActionMsg(
        `${drv.name} is now ACTIVATED on ${plan === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)'}! Countdown and calendar day tracking started immediately.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `drivers/${drv.uid}`);
    } finally {
      setActivatingDriverId(null);
    }
  };

  // Promo Code Management: Approve/Activate, Save Edits, Pause, Reject, Record Cash/MoMo Payout
  const handlePromoStatus = async (
    promo: PromoCodeRecord,
    nextStatus: 'active' | 'paused' | 'rejected' | 'pending'
  ) => {
    if (!user?.email) return;
    const edit = promoEdits[promo.id];
    const discountPercent = Math.max(0, Math.min(90, Number(edit?.discount ?? promo.discountPercent)));
    const commissionPerRideZmw = Math.max(0, Math.min(500, Number(edit?.commission ?? promo.commissionPerRideZmw)));
    const momoNumber = (edit?.momoNumber ?? promo.momoNumber).trim();
    if (momoNumber.length < 6) {
      setAdminActionMsg('Enter a valid Mobile Money number (at least 6 characters).');
      return;
    }

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'promo_codes', promo.id), {
        status: nextStatus,
        discountPercent,
        commissionPerRideZmw,
        momoNumber,
        reviewedByAdmin: user.email,
        updatedAt: serverTimestamp(),
      });

      const pubRef = doc(db, 'promo_codes_public', promo.code);
      if (nextStatus === 'active' || nextStatus === 'paused') {
        batch.set(pubRef, {
          code: promo.code,
          ownerUid: promo.requesterUid,
          discountPercent,
          commissionPerRideZmw,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(pubRef);
      }

      await batch.commit();
      setAdminActionMsg(
        `Saved ${promo.code} (${discountPercent}% discount · K${commissionPerRideZmw}/ride · status: ${nextStatus.toUpperCase()}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `promo_codes/${promo.id}`);
    }
  };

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
    try {
      await updateDoc(doc(db, 'rides', ride.id), {
        distanceKm,
        priceZmw,
        promoDiscountZmw,
        promoCommissionZmw,
        updatedAt: serverTimestamp(),
      });
      setEditingRideId(null);
      setAdminActionMsg(`Updated ride for ${ride.customerName}: ${distanceKm} km · K${priceZmw}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${ride.id}`);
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
      await batch.commit();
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
              Only the sole Admin email (<span className="font-mono font-semibold text-blue-900">{MAIN_ADMIN_EMAIL}</span>) can access B-Express Nakonde Admin. Any other login attempt is automatically rejected and logged.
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
      <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border-2 border-red-200 rounded-3xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white border-2 border-red-200 shadow-xs flex items-center justify-center p-2">
            <RealIcon name="shield" alt="Restricted" tile={false} className="w-12 h-12" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-red-700">Access Denied - Not an Admin</h2>
            <p className="text-sm text-slate-600 mt-2">
              Signed in as <span className="font-mono font-semibold text-slate-900">{user.email}</span>. This account is not authorized for the B-Express Admin Panel, and the Admin has been notified.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm rounded-xl transition-colors"
          >
            Sign Out & Switch Account
          </button>
        </div>
      </div>
    );
  }

  const filteredSubs = subscriptions.filter((s) => {
    if (subFilter === 'pending') return s.status === 'pending' || s.status === 'code_issued';
    if (subFilter === 'active') return s.status === 'active' && s.endDate > nowMs;
    return s.status === 'expired' || (s.status === 'active' && s.endDate <= nowMs) || s.status === 'rejected';
  });

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full overflow-hidden bg-blue-50/30">
      {/* Admin Sidebar */}
      <aside className="lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-blue-100 p-3 lg:p-4 flex lg:flex-col gap-1.5 overflow-x-auto shrink-0">
        {(
          [
            { id: 'overview', label: 'Overview & Map', icon: 'home' },
            {
              id: 'subscriptions',
              label: `Subscriptions (${kpis.pendingPayments})`,
              icon: 'cash',
            },
            {
              id: 'drivers',
              label: `Drivers (${kpis.pendingDriverApprovals})`,
              icon: 'car',
            },
            {
              id: 'promos',
              label: `Promo Codes (${promoCodes.filter((p) => p.status === 'pending').length})`,
              icon: 'promoGift',
            },
            { id: 'rides', label: 'Rides & Pickups', icon: 'moto' },
            { id: 'rankings', label: 'Weekly Top Drivers', icon: 'star' },
            {
              id: 'alerts',
              label: `Security Alerts (${kpis.unreadAlerts})`,
              icon: 'shield',
            },
            { id: 'pricing', label: 'Rates & Peak Hours', icon: 'clock' },
            { id: 'app_controls', label: 'App Controls CMS', icon: 'settings' },
            { id: 'admins', label: 'Sole Admin Email', icon: 'phone' },
          ] as { id: AdminSection; label: string; icon: RealIconName }[]
        ).map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-blue-950 hover:bg-blue-50'
              }`}
            >
              <RealIcon name={item.icon} alt={item.label} className="w-5 h-5 shrink-0" />
              <span>{item.label}</span>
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

        {/* Pending Subscription Requests Banner */}
        {kpis.pendingPayments > 0 && section !== 'subscriptions' && (
          <div className="bg-blue-50 border border-blue-300 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-blue-950 text-xs font-bold">
              <RealIcon name="shield" alt="Pending" className="w-5 h-5 shrink-0" />
              <span>
                {kpis.pendingPayments} driver{kpis.pendingPayments === 1 ? ' is' : 's are'} asking for subscription — Accept to activate immediately and start their countdown.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSection('subscriptions');
                setSubFilter('pending');
              }}
              className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-lg shrink-0"
            >
              Review Requests
            </button>
          </div>
        )}

        {/* Unread Unauthorized Login Notification Banner */}
        {kpis.unreadAlerts > 0 && section !== 'alerts' && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-red-800 text-xs font-bold">
              <RealIcon name="shield" alt="Alert" className="w-5 h-5 shrink-0" />
              <span>
                {kpis.unreadAlerts} rejected unauthorized Admin login attempt
                {kpis.unreadAlerts === 1 ? '' : 's'} detected.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSection('alerts')}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg shrink-0"
            >
              Inspect Alerts
            </button>
          </div>
        )}

        {/* Admin-Only KPI & Earnings Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Total Customers</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-950 mt-1">
              {kpis.totalCustomers}
            </div>
          </div>
          <div className="bg-white border border-blue-100 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-500">Drivers (Cars & Bikes)</div>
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
        {section === 'overview' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-blue-950">
                Live Nakonde Fleet Map ({onlineDriversPublic.length} Online)
              </h2>
              <span className="text-xs text-slate-500">
                Locked to Nakonde Bounds (-9.30 to -9.40, 32.75 to 32.85)
              </span>
            </div>
            <div className="h-[460px] rounded-2xl overflow-hidden border border-blue-200 bg-white">
              <NakondeMap
                userLocation={null}
                pickup={null}
                dropoff={null}
                onlineDrivers={onlineDriversPublic}
                focusTarget={NAKONDE_CENTER}
                showAllLandmarks={true}
              />
            </div>
          </div>
        )}

        {/* Section 2: Driver Subscription Requests & Instant Activation */}
        {section === 'subscriptions' && (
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
              <div className="flex items-center gap-1 p-1 bg-blue-100/70 rounded-xl">
                {[
                  { id: 'pending', label: 'Asking for Subscription' },
                  { id: 'active', label: 'Active' },
                  { id: 'expired', label: 'Expired' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() =>
                      setSubFilter(tab.id as 'pending' | 'active' | 'expired')
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      subFilter === tab.id ? 'bg-blue-700 text-white shadow-sm' : 'text-blue-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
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
                  return (
                    <div
                      key={sub.id}
                      className="bg-white border border-blue-100 rounded-2xl p-4 space-y-3"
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
                        {sub.status === 'active' && (
                          <div className="text-emerald-700 font-bold font-mono tabular-nums">
                            {formatSubscriptionCountdown(sub.endDate, nowMs)}
                          </div>
                        )}
                        {sub.status === 'active' && sub.endDate > 0 && (
                          <div className="text-slate-500">
                            Ends: {new Date(sub.endDate).toLocaleString()}
                          </div>
                        )}
                      </div>

                      {sub.status === 'active' && matchingDriver && (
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
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 3: Driver Management -> Instant Activation Matching Driver's Selected Plan */}
        {section === 'drivers' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-blue-950">
                  Nakonde Drivers &amp; Subscription Activation ({drivers.length})
                </h2>
                <p className="text-xs text-slate-500">
                  When a driver selects Weekly (7 Days) or Monthly (30 Days) in the Driver Panel, clicking <span className="font-bold text-emerald-700">Activate Driver</span> immediately activates them on their chosen plan and starts counting their subscription days. Driver earnings are visible only here in Admin.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {drivers.map((drv) => {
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

                    {drv.status !== 'blocked' && (
                      <button
                        type="button"
                        onClick={() => handleSetDriverStatus(drv.uid, 'blocked')}
                        className="w-full min-h-[38px] border border-red-200 text-red-700 hover:bg-red-50 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Block / Suspend Driver
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Section 3B: Promo Codes, Social Creators, Customer & Driver Attribution, and Admin-Only Cash/MoMo Payouts */}
        {section === 'promos' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">
                Promo Codes, Earnings Analytics &amp; Payout Calculator ({promoCodes.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                All promo earnings and payout totals are visible only here in Admin. Edit 10% discounts, commissions &amp; MoMo numbers, inspect riders &amp; drivers who used each code, and pay via Cash or Mobile Money.
              </p>
            </div>

            {promoCodes.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                No promo code requests submitted yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {promoCodes.map((promo) => {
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
                    discount: promo.discountPercent,
                    commission: promo.commissionPerRideZmw,
                    momoNumber: promo.momoNumber,
                  };
                  const payoutDraftAmount =
                    editState.payoutInput !== undefined
                      ? Number(editState.payoutInput)
                      : payoutCalc.approxDueZmw;

                  return (
                    <div
                      key={promo.id}
                      className="bg-white border border-blue-100 rounded-2xl p-4 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-lg font-mono font-extrabold text-blue-950">
                              {promo.code}
                            </span>
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${
                                promo.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : promo.status === 'pending'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {promo.status}
                            </span>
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
                          <div className="text-xs text-blue-800 font-semibold mt-0.5">
                            {promo.socialPlatform}: {promo.socialHandle} ·{' '}
                            <span className="font-mono font-extrabold">
                              {promo.followersCount.toLocaleString()} followers
                            </span>
                          </div>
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

                      {/* Usage & Total App Revenue Generated (Riders + Drivers) */}
                      <div className="grid grid-cols-3 gap-2 text-xs bg-blue-50/60 border border-blue-100 rounded-xl p-3">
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
                          <div className="text-slate-500 text-[11px]">Rides & Distance</div>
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

                      {/* Admin-Editable Promo Code Settings (Discount %, Commission, MoMo Number) */}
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

                      {/* Admin Approval & Status Actions */}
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
                          {promo.status === 'pending' ? 'Approve & Activate' : 'Save Edits'}
                        </button>
                        {promo.status !== 'active' && promo.status !== 'pending' && (
                          <button
                            type="button"
                            onClick={() => handlePromoStatus(promo, 'active')}
                            className="min-h-[38px] px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold"
                          >
                            Reactivate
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
                            onClick={() => handlePromoStatus(promo, 'rejected')}
                            className="min-h-[38px] px-3 border border-red-200 hover:bg-red-50 text-red-700 rounded-xl text-xs font-bold"
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 4: All Rides Ledger + Distance, Amounts, Promo Edits & Client Picked Up Status */}
        {section === 'rides' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">
                Nakonde Rides, Distances & Amounts ({rides.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspect every ride&apos;s distance (km), fare amount, promo code discount, and client pickup status. Admin can edit ride distances or amounts directly.
              </p>
            </div>
            <div className="bg-white border border-blue-100 rounded-2xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-blue-50/70 border-b border-blue-100 text-blue-950">
                  <tr>
                    <th className="py-3 px-4 font-bold">Customer</th>
                    <th className="py-3 px-4 font-bold">Driver & Vehicle</th>
                    <th className="py-3 px-4 font-bold">Route (Nakonde)</th>
                    <th className="py-3 px-4 font-bold text-right">Distance</th>
                    <th className="py-3 px-4 font-bold text-right">Amount / Promo</th>
                    <th className="py-3 px-4 font-bold">Client Pickup</th>
                    <th className="py-3 px-4 font-bold">Pay / Rating</th>
                    <th className="py-3 px-4 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50">
                  {rides.map((r) => {
                    const isPickedUp =
                      r.status === 'in_progress' ||
                      (r.pickedUpAt && r.pickedUpAt > 0) ||
                      r.status === 'completed';
                    const isEditing = editingRideId === r.id;

                    return (
                      <tr key={r.id} className="hover:bg-blue-50/30">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <img
                              src={r.customerPhoto || DEFAULT_DRIVER_PHOTO}
                              alt={r.customerName}
                              referrerPolicy="no-referrer"
                              className="w-7 h-7 rounded-full object-cover border border-blue-200 shrink-0"
                            />
                            <span className="font-semibold text-slate-900">{r.customerName}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold">{r.driverName || 'Unassigned'}</span>
                            {r.driverId && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-bold uppercase">
                                {r.driverVehicleType === 'truck'
                                  ? 'Truck'
                                  : r.driverVehicleType === 'motorcycle'
                                    ? 'Moto'
                                    : 'Car'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {r.pickupName} → {r.dropoffName}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-blue-900">
                          {isEditing ? (
                            <input
                              type="number"
                              step="0.1"
                              min={0}
                              max={50}
                              value={rideEditDraft.distanceKm}
                              onChange={(e) =>
                                setRideEditDraft((prev) => ({
                                  ...prev,
                                  distanceKm: Number(e.target.value),
                                }))
                              }
                              className="w-16 px-1.5 py-1 border border-blue-300 rounded text-right bg-white"
                            />
                          ) : (
                            `${r.distanceKm} km`
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-blue-950">
                          {isEditing ? (
                            <div className="flex flex-col items-end gap-1">
                              <input
                                type="number"
                                min={0}
                                max={2000}
                                value={rideEditDraft.priceZmw}
                                onChange={(e) =>
                                  setRideEditDraft((prev) => ({
                                    ...prev,
                                    priceZmw: Number(e.target.value),
                                  }))
                                }
                                className="w-20 px-1.5 py-1 border border-blue-300 rounded text-right bg-white"
                              />
                              {r.promoCode && (
                                <input
                                  type="number"
                                  min={0}
                                  max={500}
                                  value={rideEditDraft.promoDiscountZmw}
                                  onChange={(e) =>
                                    setRideEditDraft((prev) => ({
                                      ...prev,
                                      promoDiscountZmw: Number(e.target.value),
                                    }))
                                  }
                                  title="Promo discount (K)"
                                  className="w-20 px-1.5 py-1 border border-emerald-300 rounded text-right bg-white text-[11px]"
                                />
                              )}
                            </div>
                          ) : (
                            <div>
                              <div>K{r.priceZmw}</div>
                              {r.promoCode && (
                                <div className="text-[10px] font-bold text-emerald-700">
                                  {r.promoCode} (-K{r.promoDiscountZmw || 0})
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {isPickedUp ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">
                              <RealIcon name="shield" alt="Picked up" className="w-4 h-4" />
                              Client Picked Up
                              {r.pickedUpAt && r.pickedUpAt > 0
                                ? ` (${new Date(r.pickedUpAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })})`
                                : ''}
                            </span>
                          ) : (
                            <span className="font-bold uppercase text-blue-700">{r.status}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600">
                          {r.paidMarkedByDriver ? r.paymentMethod.toUpperCase() : '—'} ·{' '}
                          {r.rating > 0 ? `${r.rating}★` : 'Unrated'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleSaveRideEdit(r)}
                                className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRideId(null)}
                                className="px-2 py-1 border border-blue-200 rounded text-[11px] font-bold text-slate-600"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRideId(r.id);
                                setRideEditDraft({
                                  distanceKm: r.distanceKm || 0,
                                  priceZmw: r.priceZmw || 0,
                                  promoDiscountZmw: r.promoDiscountZmw || 0,
                                  promoCommissionZmw: r.promoCommissionZmw || 0,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-blue-200 hover:bg-blue-50 rounded text-[11px] font-bold text-blue-800"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {rides.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No rides recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Section 5: Weekly Favorite Drivers Ranking & Dispatch Priority */}
        {section === 'rankings' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">
                Weekly Favorite Drivers Ranking
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ranked by weekly customer star average and completed rides. Top-ranked favorite drivers receive higher priority in Customer dispatch.
              </p>
            </div>

            {weeklyRankings.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                No approved drivers ranked yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {weeklyRankings.map((rank, index) => (
                  <div
                    key={rank.driverId}
                    className="bg-white border border-blue-100 rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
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
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-extrabold text-blue-950 truncate">
                            {rank.name}
                          </h3>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-bold">
                            {formatVehicleTypeLabel(rank.vehicleType)}
                          </span>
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
                ))}
              </div>
            )}
          </div>
        )}

        {/* Section 6: Unauthorized Admin Login Security Alerts */}
        {section === 'alerts' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">
                Admin Security Alerts ({adminAlerts.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Any non-admin Google account that attempts to open the B-Express Admin Panel is automatically rejected and logged here.
              </p>
            </div>

            {adminAlerts.length === 0 ? (
              <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center text-sm text-slate-500">
                No unauthorized Admin login attempts recorded.
              </div>
            ) : (
              <div className="space-y-3">
                {adminAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`bg-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border ${
                      alert.read ? 'border-blue-100 opacity-80' : 'border-red-300 bg-red-50/30'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={alert.photoUrl || DEFAULT_DRIVER_PHOTO}
                        alt={alert.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-red-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 truncate">
                          {alert.name} (<span className="font-mono text-xs">{alert.email}</span>)
                        </div>
                        <div className="text-xs text-red-700 font-semibold">{alert.reason}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!alert.read && (
                        <button
                          type="button"
                          onClick={() => handleMarkAlertRead(alert.id)}
                          className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-lg"
                        >
                          Mark Read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteAlert(alert.id)}
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                        title="Delete alert"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Section 7: Separate Vehicles vs Motorbikes Rates, Peak Hours (+5%) & Subscription Plans */}
        {section === 'pricing' && (() => {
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
        {section === 'app_controls' && (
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

        {/* Section 8: Sole Authorized Admin */}
        {section === 'admins' && (
          <div className="bg-white border border-blue-100 rounded-2xl p-5 sm:p-6 max-w-xl space-y-5">
            <div>
              <h2 className="text-lg font-extrabold text-blue-950">Sole Authorized Admin &amp; Contact</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Only <span className="font-mono font-bold text-blue-900">{MAIN_ADMIN_EMAIL}</span> is authorized to access this Admin Panel. No additional admin emails can be added.
              </p>
            </div>

            <div className="border border-blue-200 bg-blue-50/40 rounded-xl px-4 py-3.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-blue-700 shrink-0" />
                <div>
                  <div className="font-mono font-extrabold text-blue-950">{MAIN_ADMIN_EMAIL}</div>
                  <div className="text-[11px] text-emerald-700 font-bold">
                    Sole Super Admin · Locked in Security Rules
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
        )}
      </main>
    </div>
  );
}
