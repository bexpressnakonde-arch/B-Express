import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Crosshair,
  Power,
  Search,
  Upload,
} from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  ADMIN_CONTACT_PHONE,
  DEFAULT_CAR_PHOTO,
  DEFAULT_DRIVER_PHOTO,
  NAKONDE_CENTER,
  NAKONDE_KEYWORDS,
  VEHICLE_CATEGORY_IMAGES,
  applyPromoDiscount,
  compressImageToDataUrl,
  findNearestNakondePlace,
  formatSubscriptionCountdown,
  formatVehicleTypeLabel,
  getCategoriesForVehicleType,
  getDefaultRideCategoryForVehicleType,
  getDriverRideTierInfo,
  getSubscriptionAmountZmw,
  haversineKm,
  isSubscriptionCurrentlyActive,
  formatPromoCodeWithBX,
  resolveDriverRideCategory,
  sanitizePromoCode,
  searchNakondePlaces,
} from '../data/nakondePlaces';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type {
  AppConfig,
  DriverProfile,
  DriverPublic,
  LatLngLiteral,
  PricingSettings,
  PromoCodePublic,
  RideCategory,
  RideRecord,
  RouteMetrics,
  SubscriptionPlan,
  SubscriptionRecord,
  VehicleType,
} from '../types';
import { NakondeMap } from './NakondeMap';
import { NavigationDirectionsCard } from './NavigationDirectionsCard';
import { SubscriptionCalendar } from './SubscriptionCalendar';
import { submitMissingLocationRequest } from '../utils/locationRequests';
import {
  type PhoneLocationFix,
  analyzeLocationFixQuality,
  captureImmediatePhonePosition,
  checkPhoneLocationPermission,
  clearIncomingPageLocationCommand,
  computeBearingDegrees,
  createPhoneLocationFix,
  enrichFixWithRealPlaceName,
  isValidGeoCoord,
  parseIncomingPageLocationCommand,
  reverseGeocodeCoords,
  startWhatsAppStylePhoneGps,
} from '../utils/phoneLocation';
import {
  type LiveDriverStreamRecord,
  clearDriverLocationOnBackend,
  publishDriverLocationToBackend,
  subscribeToLiveDriverStream,
} from '../utils/driverLocationStream';
import {
  requestDeviceOrientationAccess,
  startDeviceOrientationTracker,
} from '../utils/deviceOrientationTracker';
import {
  speakDriverRideAccepted,
  speakNavigationEnd,
  startDriverRideRingtone,
  stopDriverRideRingtone,
  stopVoiceNavigation,
  unlockVoiceNavigationAudio,
} from '../utils/voiceNavigation';

interface DriverViewProps {
  user: User | null;
  pricing: PricingSettings;
  appConfig: AppConfig;
  onRequireAuth: () => void;
  onSubscriptionRequested?: (sub: SubscriptionRecord) => void;
  onReturnHome?: () => void;
}

type DriverTab = 'dispatch' | 'subscription';

export function DriverView({
  user,
  pricing,
  appConfig,
  onRequireAuth,
  onSubscriptionRequested,
  onReturnHome,
}: DriverViewProps) {
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [activeTab, setActiveTab] = useState<DriverTab>('dispatch');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tripActionBusy, setTripActionBusy] = useState(false);
  const activeTripIdRef = useRef<string | null>(null);

  // Signup / Vehicle state
  const [vehicleType, setVehicleType] = useState<VehicleType>(() =>
    appConfig.motorcyclesEnabled ? 'motorcycle' : 'car'
  );
  const [rideCategory, setRideCategory] = useState<RideCategory>(() =>
    appConfig.motorcyclesEnabled ? 'moto_budget' : 'car_comfort'
  );
  const [savingRideTier, setSavingRideTier] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [nrc, setNrc] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [carModel, setCarModel] = useState('');
  const [carPlate, setCarPlate] = useState('');
  const [momoNumber, setMomoNumber] = useState('');
  const [carPhoto, setCarPhoto] = useState(DEFAULT_CAR_PHOTO);
  const [driverPhoto, setDriverPhoto] = useState(DEFAULT_DRIVER_PHOTO);
  const [referralPromoInput, setReferralPromoInput] = useState('');
  const [verifiedReferralPromo, setVerifiedReferralPromo] = useState<PromoCodePublic | null>(null);
  const [promoVerifyMsg, setPromoVerifyMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [promoVerifyBusy, setPromoVerifyBusy] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Rides, Online Fleet, Navigation & Subscriptions
  const [onlineFleetDrivers, setOnlineFleetDrivers] = useState<DriverPublic[]>([]);
  const [liveBackendLocations, setLiveBackendLocations] = useState<
    Record<string, LiveDriverStreamRecord>
  >({});
  const [incomingOffer, setIncomingOffer] = useState<RideRecord | null>(null);
  const [activeTrip, setActiveTrip] = useState<RideRecord | null>(null);
  const [driverTrips, setDriverTrips] = useState<RideRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics | null>(null);

  // Driver Live GPS Sync + Nakonde Keyword Lookup
  const [gpsNotice, setGpsNotice] = useState<string>('Checking phone GPS...');
  const [gpsStatus, setGpsStatus] = useState<'scanning' | 'active' | 'off'>('off');
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [latestPhoneFix, setLatestPhoneFix] = useState<PhoneLocationFix | null>(null);
  const [liveDriverCoords, setLiveDriverCoords] = useState<LatLngLiteral | null>(null);
  const [driverIsMoving, setDriverIsMoving] = useState(false);
  const [driverSpeedKmh, setDriverSpeedKmh] = useState(0);
  const [driverHeading, setDriverHeading] = useState<number | null>(null);
  const [driverRotationDeg, setDriverRotationDeg] = useState<number | null>(null);
  const [liveTrackingLocked, setLiveTrackingLocked] = useState(false);
  const [gpsFailureReason, setGpsFailureReason] = useState<string | null>(null);
  const [keywordQuery, setKeywordQuery] = useState('');
  const [standMissingNotice, setStandMissingNotice] = useState<string | null>(null);
  const [scanningGps, setScanningGps] = useState(false);
  const [voiceNavActive, setVoiceNavActive] = useState(false);
  const [navStartSignal, setNavStartSignal] = useState(0);
  const [navEndSignal, setNavEndSignal] = useState(0);
  const [ringMuted, setRingMuted] = useState(false);
  const [acceptingOfferBusy, setAcceptingOfferBusy] = useState(false);

  // Subscription plan request state (Admin directly activates driver & starts countdown)
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('weekly');
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [paymentStatusMsg, setPaymentStatusMsg] = useState<string | null>(null);

  const autoExpireTriggeredRef = useRef(false);
  const prevGpsRef = useRef<{ lat: number; lng: number; timeMs: number } | null>(null);
  const lastWrittenHeadingRef = useRef<number>(0);
  const driverRotationDegRef = useRef<number | null>(null);
  const localDriverGpsTimestampRef = useRef<number>(0);
  const activeTripRef = useRef<RideRecord | null>(null);
  const latestPhoneFixRef = useRef<PhoneLocationFix | null>(null);
  const stopDriverGpsRef = useRef<(() => void) | null>(null);
  const scanDriverGpsRef = useRef<((isUserClick?: boolean) => void) | null>(null);
  const driverRef = useRef<DriverProfile | null>(null);
  const driverMetaRef = useRef<{ isOnline: boolean; subActive: boolean }>({
    isOnline: false,
    subActive: false,
  });

  // Live 1-second clock
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Load driver profile
  useEffect(() => {
    if (!user) {
      setDriver(null);
      setLoadingProfile(false);
      return;
    }
    setLoadingProfile(true);
    const unsub = onSnapshot(
      doc(db, 'drivers', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as DriverProfile;
          setDriver(data);
          setVehicleType(data.vehicleType || 'car');
          setRideCategory(resolveDriverRideCategory(data));
          setName((prev) => prev || data.name);
          setPhone((prev) => prev || data.phone);
          setNrc((prev) => prev || data.nrc);
          setLicenseNumber((prev) => prev || data.licenseNumber);
          setCarModel((prev) => prev || data.carModel);
          setCarPlate((prev) => prev || data.carPlate);
          setMomoNumber((prev) => prev || data.momoNumber);
          setCarPhoto(data.carPhoto || DEFAULT_CAR_PHOTO);
          setDriverPhoto(data.driverPhoto || DEFAULT_DRIVER_PHOTO);
        } else {
          setDriver(null);
          setName(user.displayName || '');
          setDriverPhoto(user.photoURL || DEFAULT_DRIVER_PHOTO);
        }
        setLoadingProfile(false);
      },
      (err) => {
        setLoadingProfile(false);
        handleFirestoreError(err, OperationType.GET, `drivers/${user.uid}`);
      }
    );
    return unsub;
  }, [user]);

  // Listen to ALL online active drivers so the Driver Map also displays every online Taxi, Motorbike & Truck with its tier
  useEffect(() => {
    if (!user) {
      setOnlineFleetDrivers([]);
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
        const list = snap.docs
          .map((d) => d.data() as DriverPublic)
          .filter(
            (d) =>
              Number.isFinite(d.lat) &&
              Number.isFinite(d.lng) &&
              isSubscriptionCurrentlyActive(d.subscriptionStatus, d.subscriptionEndDate, Date.now())
          );
        setOnlineFleetDrivers(list);
      },
      () => {
        // Non-fatal fallback if offline
      }
    );
    return unsub;
  }, [user]);

  // Listen to driver's subscriptions
  useEffect(() => {
    if (!user) {
      setSubscriptions([]);
      return;
    }
    const q = query(
      collection(db, 'subscriptions'),
      where('driverId', '==', user.uid),
      limit(25)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubscriptionRecord, 'id'>),
          }))
          .sort((a, b) => {
            const aTs =
              typeof (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis === 'function'
                ? (a.createdAt as { toMillis: () => number }).toMillis()
                : a.startDate || 0;
            const bTs =
              typeof (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis === 'function'
                ? (b.createdAt as { toMillis: () => number }).toMillis()
                : b.startDate || 0;
            return bTs - aTs;
          });
        setSubscriptions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'subscriptions')
    );
    return unsub;
  }, [user]);

  // AUTOMATIC SUBSCRIPTION EXPIRY & ACCESS BLOCK (Weekly 7d or Monthly 30d)
  useEffect(() => {
    if (!user || !driver) return;
    if (
      driver.subscriptionStatus === 'active' &&
      driver.subscriptionEndDate > 0 &&
      nowMs >= driver.subscriptionEndDate &&
      !autoExpireTriggeredRef.current
    ) {
      autoExpireTriggeredRef.current = true;
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', user.uid), {
        status: 'blocked',
        subscriptionStatus: 'expired',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        status: 'blocked',
        subscriptionStatus: 'expired',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      const activeSubs = subscriptions.filter((s) => s.status === 'active');
      for (const activeSub of activeSubs) {
        batch.update(doc(db, 'subscriptions', activeSub.id), {
          status: 'expired',
          updatedAt: serverTimestamp(),
        });
      }
      batch.commit().catch((err) => {
        autoExpireTriggeredRef.current = false;
        handleFirestoreError(err, OperationType.WRITE, `drivers/${user.uid}`);
      });
    } else if (driver.subscriptionStatus === 'active' && driver.subscriptionEndDate > nowMs) {
      autoExpireTriggeredRef.current = false;
    }
  }, [user, driver, nowMs, subscriptions]);

  const subActive = driver
    ? isSubscriptionCurrentlyActive(driver.subscriptionStatus, driver.subscriptionEndDate, nowMs)
    : false;

  // Listen for incoming ride offers for any online, active, subscribed, non-busy driver
  // (works whether parked OR rounding/moving nearby!)
  useEffect(() => {
    if (!user || !driver || driver.status !== 'active' || !subActive || !driver.isOnline) {
      setIncomingOffer(null);
      return;
    }
    const q = query(
      collection(db, 'rides'),
      where('status', '==', 'offered'),
      where('currentOfferDriverId', '==', user.uid),
      limit(1)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (snap.empty) {
          setIncomingOffer(null);
          return;
        }
        const d = snap.docs[0];
        const offer = { id: d.id, ...(d.data() as Omit<RideRecord, 'id'>) };

        // Only bounce if the driver is already busy on another active trip
        if (activeTrip || driver.isBusy) {
          setIncomingOffer(null);
          updateDoc(doc(db, 'rides', offer.id), {
            status: 'searching',
            currentOfferDriverId: '',
            offeredDriverIds: offer.offeredDriverIds || [],
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          return;
        }

        setRingMuted(false);
        setIncomingOffer(offer);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );
    return unsub;
  }, [user, driver, subActive, activeTrip]);

  // Ring the driver's phone loudly & vibrate whenever a ride request pops on top of the screen
  useEffect(() => {
    if (!incomingOffer || activeTrip || driver?.isBusy) {
      stopDriverRideRingtone();
      return;
    }
    if (!ringMuted) {
      startDriverRideRingtone(incomingOffer.customerName);
    } else {
      stopDriverRideRingtone();
    }

    // Trigger system notification banner on top if browser permission was already granted
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`Incoming Ride: ${incomingOffer.customerName}`, {
          body: `K${incomingOffer.priceZmw} · Pickup: ${incomingOffer.pickupName} → ${incomingOffer.dropoffName}`,
          icon: incomingOffer.customerPhoto || undefined,
          tag: `bexpress-ride-${incomingOffer.id}`,
        });
      } catch {
        // Non-fatal
      }
    }

    return () => {
      stopDriverRideRingtone();
    };
  }, [incomingOffer?.id, activeTrip?.id, driver?.isBusy, ringMuted]);

  // Keep activeTripRef updated so GPS sync runs at higher precision during active pickup/trips
  useEffect(() => {
    activeTripRef.current = activeTrip;
  }, [activeTrip]);

  // Listen for driver's assigned rides
  useEffect(() => {
    if (!user || !driver) {
      setActiveTrip(null);
      setDriverTrips([]);
      return;
    }
    const q = query(
      collection(db, 'rides'),
      where('driverId', '==', user.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RideRecord, 'id'>),
          }))
          .sort((a, b) => {
            const aTs =
              typeof (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis === 'function'
                ? (a.createdAt as { toMillis: () => number }).toMillis()
                : a.pickedUpAt || 0;
            const bTs =
              typeof (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis === 'function'
                ? (b.createdAt as { toMillis: () => number }).toMillis()
                : b.pickedUpAt || 0;
            return bTs - aTs;
          });
        setDriverTrips(list);
        const current = list.find((r) =>
          ['accepted', 'arriving', 'in_progress'].includes(r.status)
        );
        const prevId = activeTripIdRef.current;
        if (current) {
          activeTripIdRef.current = current.id;
          setActiveTrip(current);
        } else {
          setActiveTrip(null);
          if (prevId) {
            const endedTrip = list.find((r) => r.id === prevId);
            activeTripIdRef.current = null;
            stopVoiceNavigation();
            setVoiceNavActive(false);
            setActiveTab('dispatch');
            const activeDrv = driverRef.current;
            const canGoOnline = Boolean(
              activeDrv && activeDrv.status === 'active' && driverMetaRef.current.subActive
            );
            driverMetaRef.current.isOnline = canGoOnline;
            setDriverIsMoving(false);
            setDriverSpeedKmh(0);
            // Automatically restore driver back Online & free in Firestore and re-synchronize live GPS
            if (user && activeDrv && activeDrv.status === 'active') {
              const restorePayload = {
                isOnline: canGoOnline,
                isBusy: false,
                isMoving: false,
                speedKmh: 0,
                updatedAt: serverTimestamp(),
              };
              const restoreBatch = writeBatch(db);
              restoreBatch.update(doc(db, 'drivers', user.uid), restorePayload);
              restoreBatch.update(doc(db, 'drivers_public', user.uid), restorePayload);
              restoreBatch.commit().catch(() => {});
            }
            prevGpsRef.current = null;
            latestPhoneFixRef.current = null;
            scanDriverGpsRef.current?.(true);
            setGpsNotice(
              endedTrip?.status === 'completed'
                ? 'Trip completed · Back Online & GPS synchronized for the next nearest ride'
                : 'Ride cancelled · Back Online & GPS synchronized for the next nearest ride'
            );
            onReturnHome?.();
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );
    return unsub;
  }, [user, driver, onReturnHome]);

  // Keep driver's public & private mission-busy lock (isBusy) strictly synchronized with activeTrip
  useEffect(() => {
    if (!user || !driver || driver.status !== 'active') return;
    const shouldBeBusy = Boolean(activeTrip);
    if (Boolean(driver.isBusy) === shouldBeBusy) return;

    const batch = writeBatch(db);
    const busyPayload = shouldBeBusy
      ? { isBusy: true, updatedAt: serverTimestamp() }
      : { isBusy: false, isMoving: false, speedKmh: 0, updatedAt: serverTimestamp() };
    batch.update(doc(db, 'drivers', user.uid), busyPayload);
    batch.update(doc(db, 'drivers_public', user.uid), busyPayload);
    batch.commit().catch(() => {});
  }, [user, driver?.uid, driver?.status, driver?.isBusy, activeTrip]);

  // Sync live customer rating average & ride total back to driver profile for priority dispatch
  useEffect(() => {
    if (!user || !driver || driver.status !== 'active' || driverTrips.length === 0) return;
    const completed = driverTrips.filter((t) => t.status === 'completed');
    const rated = driverTrips.filter(
      (t) => (t.status === 'completed' || t.status === 'cancelled') && t.rating > 0
    );
    const totalRides = completed.length;
    const ratingCount = rated.length;
    const ratingAvg =
      ratingCount > 0
        ? Number((rated.reduce((acc, r) => acc + r.rating, 0) / ratingCount).toFixed(2))
        : 5;

    if (
      totalRides === driver.totalRides &&
      ratingCount === driver.ratingCount &&
      Math.abs(ratingAvg - driver.ratingAvg) < 0.01
    ) {
      return;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'drivers', user.uid), {
      ratingAvg,
      ratingCount,
      totalRides,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'drivers_public', user.uid), {
      displayName: driver.name,
      vehicleType: driver.vehicleType || 'car',
      carModel: driver.carModel,
      carPlate: driver.carPlate,
      carPhoto: driver.carPhoto,
      driverPhoto: driver.driverPhoto,
      ratingAvg,
      ratingCount,
      totalRides,
      updatedAt: serverTimestamp(),
    });
    batch.commit().catch(() => {});
  }, [user, driver, driverTrips]);

  const handleMoveDriverInNakonde = useCallback(
    async (coords: LatLngLiteral, labelOverride?: string) => {
      if (!user || !driver || driver.status !== 'active' || !isValidGeoCoord(coords)) {
        return;
      }
      setLiveDriverCoords(coords);
      const nearest = findNearestNakondePlace(coords);
      let areaLabel =
        nearest.distanceKm <= 8
          ? `Near ${nearest.place.name}`
          : `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;
      prevGpsRef.current = { lat: coords.lat, lng: coords.lng, timeMs: Date.now() };

      setGpsNotice(labelOverride || `Current Location · Parked & Ready: ${areaLabel}`);

      if (!labelOverride && nearest.distanceKm > 8) {
        void reverseGeocodeCoords(coords.lat, coords.lng).then((geo) => {
          if (geo?.shortName) {
            setGpsNotice(`Current Location · Parked & Ready: ${geo.shortName}`);
          }
        });
      }

      try {
        const batch = writeBatch(db);
        const safeOnline = driver.isOnline && subActive;
        batch.update(doc(db, 'drivers', user.uid), {
          isOnline: safeOnline,
          lat: coords.lat,
          lng: coords.lng,
          heading: 0,
          isMoving: false,
          speedKmh: 0,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'drivers_public', user.uid), {
          isOnline: safeOnline,
          lat: coords.lat,
          lng: coords.lng,
          heading: 0,
          isMoving: false,
          speedKmh: 0,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `drivers/${user.uid}`);
      }
    },
    [user, driver, subActive]
  );

  const handleMarkParkedStationary = async () => {
    if (!user || !driver || driver.status !== 'active') return;
    prevGpsRef.current = { lat: driver.lat, lng: driver.lng, timeMs: Date.now() };
    const nearest = findNearestNakondePlace({ lat: driver.lat, lng: driver.lng });
    setGpsNotice(`Parked & Stationary: Near ${nearest.place.name}`);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', user.uid), {
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${user.uid}`);
    }
  };

  // Keep live driver snapshot & online/subscription flags accessible inside continuous GPS watch without restarts
  useEffect(() => {
    driverRef.current = driver;
    driverMetaRef.current = {
      isOnline: Boolean(driver?.isOnline),
      subActive,
    };
  }, [driver, subActive]);

  // Analyze & start continuous live phone GPS tracking for approved drivers.
  // Tracks movement smoothly in real time as long as the driver stays on the app;
  // prompts Turn-On Location / WhatsApp sync if phone Location is OFF.
  const scanDriverGps = useCallback(
    (isUserClick = false) => {
      const currentDriver = driverRef.current;
      if (!user || !currentDriver) return;
      if (!('geolocation' in navigator)) {
        const msg = 'This device does not support phone GPS. Sync your location via WhatsApp below.';
        setScanningGps(false);
        setGpsStatus('off');
        setGpsFailureReason(msg);
        setGpsNotice('Phone GPS unavailable · Enable device Location and tap Synchronize GPS');
        return;
      }
      if (isUserClick) {
        void requestDeviceOrientationAccess();
      }

      if (stopDriverGpsRef.current) {
        stopDriverGpsRef.current();
        stopDriverGpsRef.current = null;
      }

      setScanningGps(true);
      setGpsStatus('scanning');
      setGpsFailureReason(null);

      let lastFirestoreWriteMs = 0;
      let lastBackendStreamMs = 0;
      let firstFixDone = false;
      let watchCancelled = false;
      let writeInFlight = false;

      const rawStop = startWhatsAppStylePhoneGps({
        onFix: (fix) => {
          if (watchCancelled) return;
          const prevFix = latestPhoneFixRef.current;
          const analysis = analyzeLocationFixQuality(fix, prevFix);
          const labelEnriched = Boolean(prevFix && fix.label !== prevFix.label);

          if (firstFixDone && prevFix && !analysis.shouldAcceptUpdate && !labelEnriched) {
            return;
          }

          if (!isValidGeoCoord(fix)) return;

          const now = Date.now();
          const isInitial = !firstFixDone;
          firstFixDone = true;
          latestPhoneFixRef.current = fix;

          setScanningGps(false);
          setGpsStatus('active');
          setGpsFailureReason(null);
          setGpsAccuracyMeters(fix.accuracyMeters);
          setLatestPhoneFix(fix);
          setLiveDriverCoords({ lat: fix.lat, lng: fix.lng });
          setLiveTrackingLocked(true);

          // Compute real bearing & speed so even slight right/left movements and rounding register live
          let speedKmh = 0;
          let computedBearing: number | null = null;
          if (prevGpsRef.current) {
            const elapsedHours = (now - prevGpsRef.current.timeMs) / 3600000;
            const movedKm = haversineKm(
              { lat: prevGpsRef.current.lat, lng: prevGpsRef.current.lng },
              { lat: fix.lat, lng: fix.lng }
            );
            computedBearing = computeBearingDegrees(
              { lat: prevGpsRef.current.lat, lng: prevGpsRef.current.lng },
              { lat: fix.lat, lng: fix.lng }
            );
            if (typeof fix.speedMps === 'number' && fix.speedMps >= 0) {
              speedKmh = fix.speedMps * 3.6;
            } else if (elapsedHours > 0) {
              speedKmh = movedKm > 0.002 ? movedKm / elapsedHours : 0;
            }
          } else if (typeof fix.speedMps === 'number' && fix.speedMps >= 0) {
            speedKmh = fix.speedMps * 3.6;
          }

          const clampedSpeed = Math.min(200, Math.max(0, Number(speedKmh.toFixed(1))));
          const movingNow = clampedSpeed >= 1.5 || (!isInitial && analysis.movedMeters >= 2.5);
          const resolvedHeading =
            typeof fix.heading === 'number' && Number.isFinite(fix.heading)
              ? fix.heading
              : computedBearing !== null
                ? computedBearing
                : lastWrittenHeadingRef.current;

          const headingDeltaAbs = (() => {
            const raw = Math.abs(resolvedHeading - lastWrittenHeadingRef.current) % 360;
            return raw > 180 ? 360 - raw : raw;
          })();

          prevGpsRef.current = { lat: fix.lat, lng: fix.lng, timeMs: now };
          setDriverIsMoving(movingNow);
          setDriverSpeedKmh(movingNow ? clampedSpeed : 0);
          setDriverHeading(resolvedHeading);

          const accSuffix = fix.accuracyMeters ? ` (±${fix.accuracyMeters}m)` : '';
          const areaText =
            fix.nearestDistanceKm <= 8
              ? `near ${fix.nearestPlaceName}`
              : `at ${fix.nearestPlaceName}`;

          setGpsNotice(
            movingNow
              ? `Live Tracking · Moving (${clampedSpeed} km/h) ${areaText}${accSuffix}`
              : `Live GPS Synced${accSuffix} · Ready ${areaText}`
          );

          const activeDrv = driverRef.current;
          if (!activeDrv || activeDrv.status !== 'active') return;
          const safeOnline = driverMetaRef.current.isOnline && driverMetaRef.current.subActive;
          const safeHeading = Math.min(360, Math.max(0, Math.round(resolvedHeading)));

          // Stream authenticated Google driver coordinates + compass rotation directly to backend SSE hub
          localDriverGpsTimestampRef.current = now;
          const liveRotation = driverRotationDegRef.current ?? safeHeading;
          if (
            safeOnline &&
            (isInitial || isUserClick || now - lastBackendStreamMs >= 1100)
          ) {
            lastBackendStreamMs = now;
            void publishDriverLocationToBackend({
              user,
              lat: fix.lat,
              lng: fix.lng,
              heading: safeHeading,
              rotationDeg: liveRotation,
              speedKmh: clampedSpeed,
              accuracyMeters: fix.accuracyMeters,
              isMoving: movingNow,
              vehicleType: activeDrv.vehicleType || 'car',
              rideCategory: resolveDriverRideCategory(activeDrv),
              displayName: activeDrv.name,
              photoUrl: activeDrv.driverPhoto || user.photoURL,
              carModel: activeDrv.carModel,
              carPlate: activeDrv.carPlate,
              source: 'gps',
            });
          }

          // High-sensitivity live Firestore broadcast so Passenger & Admin see even slight right/left turns and rounding
          if (writeInFlight) return;
          const minIntervalMs = activeTripRef.current ? 1400 : 2200;
          const shouldWriteFirestore =
            isInitial ||
            isUserClick ||
            (now - lastFirestoreWriteMs >= minIntervalMs &&
              (analysis.movedMeters >= 2.5 ||
                headingDeltaAbs >= 15 ||
                now - lastFirestoreWriteMs >= 10000));

          if (!shouldWriteFirestore) return;
          lastFirestoreWriteMs = now;
          lastWrittenHeadingRef.current = resolvedHeading;
          writeInFlight = true;

          const batch = writeBatch(db);
          batch.update(doc(db, 'drivers', user.uid), {
            isOnline: safeOnline,
            lat: fix.lat,
            lng: fix.lng,
            heading: safeHeading,
            isMoving: movingNow,
            speedKmh: clampedSpeed,
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'drivers_public', user.uid), {
            isOnline: safeOnline,
            lat: fix.lat,
            lng: fix.lng,
            heading: safeHeading,
            isMoving: movingNow,
            speedKmh: clampedSpeed,
            updatedAt: serverTimestamp(),
          });
          batch
            .commit()
            .catch(() => {})
            .finally(() => {
              writeInFlight = false;
            });
        },
        onError: (msg) => {
          if (watchCancelled) return;
          setScanningGps(false);
          setGpsStatus('off');
          setGpsFailureReason(msg);
          const fallbackCoords = driverRef.current
            ? { lat: driverRef.current.lat, lng: driverRef.current.lng }
            : NAKONDE_CENTER;
          const nearest = findNearestNakondePlace(fallbackCoords);
          setGpsNotice(`Phone GPS OFF · Stand at ${nearest.place.name} (tap Synchronize GPS)`);
        },
      });

      stopDriverGpsRef.current = () => {
        watchCancelled = true;
        rawStop();
      };
    },
    [user]
  );

  // Background stream heartbeat & visibility flush: keeps Google-authenticated driver coordinates
  // synced with `/api/driver-location` even across tab switches / background transitions.
  useEffect(() => {
    if (!user || !driver || driver.status !== 'active' || !driver.isOnline || !subActive) {
      return;
    }

    const flushCurrentCoordinates = () => {
      const currentDrv = driverRef.current;
      if (!currentDrv || currentDrv.status !== 'active') return;
      const latestFix = latestPhoneFixRef.current;
      const lat = latestFix?.lat ?? currentDrv.lat;
      const lng = latestFix?.lng ?? currentDrv.lng;
      if (!isValidGeoCoord({ lat, lng })) return;

      const headingVal = lastWrittenHeadingRef.current || currentDrv.heading || 0;
      void publishDriverLocationToBackend({
        user,
        lat,
        lng,
        heading: headingVal,
        rotationDeg: driverRotationDegRef.current ?? headingVal,
        speedKmh: currentDrv.speedKmh || 0,
        accuracyMeters: latestFix?.accuracyMeters ?? null,
        isMoving: Boolean(currentDrv.isMoving),
        vehicleType: currentDrv.vehicleType || 'car',
        rideCategory: resolveDriverRideCategory(currentDrv),
        displayName: currentDrv.name,
        photoUrl: currentDrv.driverPhoto || user.photoURL,
        carModel: currentDrv.carModel,
        carPlate: currentDrv.carPlate,
        source: 'gps',
      });
    };

    flushCurrentCoordinates();
    const bgHeartbeat = window.setInterval(flushCurrentCoordinates, 15000);
    const onVisibility = () => {
      flushCurrentCoordinates();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onVisibility);

    return () => {
      window.clearInterval(bgHeartbeat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
    };
  }, [user, driver?.uid, driver?.status, driver?.isOnline, subActive]);

  // Continuously capture phone/device compass orientation & rotation and stream turns to backend
  // even while parked, so laptop/customer/admin maps rotate the driver icon smoothly in real time.
  useEffect(() => {
    if (!user || !driver) return;
    let lastOrientationPushMs = 0;
    let lastPushedRotationDeg: number | null = null;

    return startDeviceOrientationTracker(
      (sample) => {
        driverRotationDegRef.current = sample.rotationDeg;
        setDriverRotationDeg(sample.rotationDeg);

        const activeDrv = driverRef.current;
        if (!activeDrv || activeDrv.status !== 'active') return;
        const safeOnline = driverMetaRef.current.isOnline && driverMetaRef.current.subActive;
        if (!safeOnline) return;

        const now = Date.now();
        const delta =
          lastPushedRotationDeg === null
            ? 180
            : Math.abs(((sample.rotationDeg - lastPushedRotationDeg + 540) % 360) - 180);

        if (delta < 8 || now - lastOrientationPushMs < 1200) return;
        const latestFix = latestPhoneFixRef.current;
        const lat = latestFix?.lat ?? activeDrv.lat;
        const lng = latestFix?.lng ?? activeDrv.lng;
        if (!isValidGeoCoord({ lat, lng })) return;

        lastOrientationPushMs = now;
        lastPushedRotationDeg = sample.rotationDeg;
        void publishDriverLocationToBackend({
          user,
          lat,
          lng,
          heading: lastWrittenHeadingRef.current || activeDrv.heading || sample.rotationDeg,
          rotationDeg: sample.rotationDeg,
          speedKmh: activeDrv.speedKmh || 0,
          accuracyMeters: latestFix?.accuracyMeters ?? null,
          isMoving: Boolean(activeDrv.isMoving),
          vehicleType: activeDrv.vehicleType || 'car',
          rideCategory: resolveDriverRideCategory(activeDrv),
          displayName: activeDrv.name,
          photoUrl: activeDrv.driverPhoto || user.photoURL,
          carModel: activeDrv.carModel,
          carPlate: activeDrv.carPlate,
          source: 'gps',
        });
      },
      { minIntervalMs: 180, minDeltaDeg: 4 }
    );
  }, [user, driver?.uid]);

  // Cross-device Google account sync: if the driver is logged in on a laptop while their phone
  // streams live GPS + compass rotation under the same Google account, reflect it automatically.
  useEffect(() => {
    if (!user?.uid) return;
    const myUid = user.uid;
    const applyOwnRemoteDriverFeed = (record: {
      uid: string;
      role: 'driver' | 'customer';
      lat: number;
      lng: number;
      heading: number;
      rotationDeg: number;
      isMoving: boolean;
      speedKmh: number;
      accuracyMeters: number | null;
      updatedAt: number;
    }) => {
      if (record.uid !== myUid || record.role !== 'driver') return;
      if (record.updatedAt <= localDriverGpsTimestampRef.current + 1500) return;
      setLiveDriverCoords({ lat: record.lat, lng: record.lng });
      setDriverHeading(record.heading);
      driverRotationDegRef.current = record.rotationDeg;
      setDriverRotationDeg(record.rotationDeg);
      setDriverIsMoving(record.isMoving);
      setDriverSpeedKmh(record.speedKmh);
      setGpsStatus('active');
      if (record.accuracyMeters !== null) {
        setGpsAccuracyMeters(record.accuracyMeters);
      }
    };

    return subscribeToLiveDriverStream({
      onSnapshot: (records) => {
        const nextMap: Record<string, LiveDriverStreamRecord> = {};
        for (const rec of records) {
          nextMap[rec.uid] = rec;
          applyOwnRemoteDriverFeed(rec);
        }
        setLiveBackendLocations(nextMap);
      },
      onLocationUpdate: (record) => {
        applyOwnRemoteDriverFeed(record);
        setLiveBackendLocations((prev) => ({ ...prev, [record.uid]: record }));
      },
      onDriverOffline: (uid) => {
        setLiveBackendLocations((prev) => {
          if (!prev[uid]) return prev;
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      },
    });
  }, [user?.uid]);

  const applySynchronizedDriverFix = useCallback(
    (fix: PhoneLocationFix) => {
      latestPhoneFixRef.current = fix;
      setGpsAccuracyMeters(fix.accuracyMeters);
      setLatestPhoneFix(fix);
      setLiveDriverCoords({ lat: fix.lat, lng: fix.lng });
      setGpsStatus('active');
      setGpsFailureReason(null);
      setLiveTrackingLocked(true);
      const accSuffix = fix.accuracyMeters ? ` (±${fix.accuracyMeters}m)` : '';
      void handleMoveDriverInNakonde(
        { lat: fix.lat, lng: fix.lng },
        `${fix.label}${accSuffix}`
      );
      if (!stopDriverGpsRef.current) {
        scanDriverGps(false);
      }
    },
    [handleMoveDriverInNakonde, scanDriverGps]
  );

  // Keep scanDriverGpsRef synchronized so ride-cancellation listeners can immediately re-sync GPS
  useEffect(() => {
    scanDriverGpsRef.current = scanDriverGps;
  }, [scanDriverGps]);

  // Silently apply incoming location coordinates (`?wa_loc=lat,lng`) without any WhatsApp dialog
  useEffect(() => {
    if (!user || !driver) return;
    const incomingCoords = parseIncomingPageLocationCommand();
    if (!incomingCoords) return;
    let cancelled = false;
    const baseFix = createPhoneLocationFix(incomingCoords.lat, incomingCoords.lng, {
      accuracyMeters: null,
      source: 'gps',
    });
    clearIncomingPageLocationCommand();
    applySynchronizedDriverFix(baseFix);
    void enrichFixWithRealPlaceName(baseFix).then((enriched) => {
      if (!cancelled) {
        applySynchronizedDriverFix(enriched);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, driver?.uid, applySynchronizedDriverFix]);

  // Automatically sense live Phone GPS immediately on login/open AND whenever returning to the app
  useEffect(() => {
    if (!user || !driver) return;
    let cancelled = false;
    let lastResumeMs = 0;

    const triggerLiveSync = (forceFresh = false) => {
      checkPhoneLocationPermission().then((perm) => {
        if (cancelled) return;
        if (perm === 'granted' || perm === 'prompt') {
          if (forceFresh) {
            latestPhoneFixRef.current = null;
            prevGpsRef.current = null;
          }
          scanDriverGps(false);
        } else {
          setGpsStatus('off');
          setGpsNotice('Phone GPS is OFF · Tap Synchronize GPS to connect live navigation');
        }
      });
    };

    triggerLiveSync(false);

    const handleResume = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastResumeMs < 2500) return;
      lastResumeMs = now;
      triggerLiveSync(true);
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('focus', handleResume);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('focus', handleResume);
      if (stopDriverGpsRef.current) {
        stopDriverGpsRef.current();
        stopDriverGpsRef.current = null;
      }
    };
  }, [user, driver?.uid, scanDriverGps]);

  const handleImagePick = async (
    e: ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void,
    errSetter: (msg: string | null) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    errSetter(null);
    try {
      const compressed = await compressImageToDataUrl(file, 640, 0.7);
      if (compressed.length > 180000) {
        const smaller = await compressImageToDataUrl(file, 480, 0.55);
        setter(smaller);
      } else {
        setter(compressed);
      }
    } catch (err) {
      errSetter(err instanceof Error ? err.message : 'Failed to process image.');
    }
  };

  const lookupReferralPromo = async (rawCode: string): Promise<PromoCodePublic | null> => {
    const clean = sanitizePromoCode(rawCode);
    if (!clean) {
      setVerifiedReferralPromo(null);
      setPromoVerifyMsg(null);
      return null;
    }
    setPromoVerifyBusy(true);
    setPromoVerifyMsg(null);
    try {
      let snap = await getDoc(doc(db, 'promo_codes_public', clean));
      if (!snap.exists() && !clean.endsWith('BX')) {
        const bxCode = formatPromoCodeWithBX(clean);
        if (bxCode) {
          snap = await getDoc(doc(db, 'promo_codes_public', bxCode));
        }
      }
      if (!snap.exists()) {
        setVerifiedReferralPromo(null);
        setPromoVerifyMsg({ type: 'err', text: `Promo code "${clean}" was not found.` });
        return null;
      }
      const data = snap.data() as PromoCodePublic;
      if (data.status !== 'active') {
        setVerifiedReferralPromo(null);
        setPromoVerifyMsg({ type: 'err', text: `Promo code "${data.code}" is currently paused.` });
        return null;
      }
      setReferralPromoInput(data.code);
      setVerifiedReferralPromo(data);
      setPromoVerifyMsg({
        type: 'ok',
        text: `Promo ${data.code} verified — ${data.discountPercent}% off Subscription Plans & promoter linked!`,
      });
      return data;
    } catch {
      setVerifiedReferralPromo(null);
      setPromoVerifyMsg({ type: 'err', text: 'Could not verify promo code right now.' });
      return null;
    } finally {
      setPromoVerifyBusy(false);
    }
  };

  const handleAttachPromoToExistingDriver = async () => {
    if (!user || !driver) return;
    const clean = sanitizePromoCode(referralPromoInput);
    if (!clean) return;
    let promoMatch = verifiedReferralPromo;
    if (!promoMatch || promoMatch.code !== clean) {
      promoMatch = await lookupReferralPromo(clean);
      if (!promoMatch) return;
    }
    if (driver.referralPromoCode) {
      setPromoVerifyMsg({
        type: 'ok',
        text: `Your account already uses ${driver.referralPromoCode}. You can still apply ${promoMatch.code} on cash subscription requests below.`,
      });
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', user.uid), {
        referralPromoCode: promoMatch.code,
        referralPromoOwnerUid: promoMatch.ownerUid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        referralPromoCode: promoMatch.code,
        referralPromoOwnerUid: promoMatch.ownerUid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setPromoVerifyMsg({
        type: 'ok',
        text: `Promo code ${promoMatch.code} saved to your Driver profile (${promoMatch.discountPercent}% off Cash Plans)!`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${user.uid}`);
    }
  };

  const handleRegisterDriver = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setFormError(null);
    if (
      !name.trim() ||
      !phone.trim() ||
      !nrc.trim() ||
      !licenseNumber.trim() ||
      !carModel.trim() ||
      !carPlate.trim() ||
      !momoNumber.trim()
    ) {
      setFormError('Please fill in all required driver & vehicle details.');
      return;
    }

    const cleanReferral = sanitizePromoCode(referralPromoInput);
    let promoMatch = verifiedReferralPromo;
    if (cleanReferral && (!promoMatch || promoMatch.code !== cleanReferral)) {
      promoMatch = await lookupReferralPromo(cleanReferral);
      if (!promoMatch) {
        setFormError('Invalid or paused Promo Code. Clear the promo code box or enter an active code.');
        return;
      }
    }

    setSavingProfile(true);
    try {
      const trucksEnabled = appConfig.trucksEnabled ?? true;
      const chosenVehicle: VehicleType =
        vehicleType === 'truck' && trucksEnabled
          ? 'truck'
          : vehicleType === 'motorcycle' && appConfig.motorcyclesEnabled
            ? 'motorcycle'
            : 'car';
      const validCategoriesForType = getCategoriesForVehicleType(chosenVehicle);
      const chosenRideCategory: RideCategory = validCategoriesForType.some(
        (c) => c.id === rideCategory
      )
        ? rideCategory
        : getDefaultRideCategoryForVehicleType(chosenVehicle);
      const batch = writeBatch(db);
      const liveSignupFix = await captureImmediatePhonePosition(5000);
      const startPos =
        liveSignupFix && isValidGeoCoord(liveSignupFix)
          ? { lat: liveSignupFix.lat, lng: liveSignupFix.lng }
          : NAKONDE_CENTER;
      const referralFields = promoMatch
        ? {
            referralPromoCode: promoMatch.code,
            referralPromoOwnerUid: promoMatch.ownerUid,
          }
        : {};
      batch.set(doc(db, 'drivers', user.uid), {
        uid: user.uid,
        name: name.trim(),
        phone: phone.trim(),
        nrc: nrc.trim(),
        licenseNumber: licenseNumber.trim(),
        vehicleType: chosenVehicle,
        rideCategory: chosenRideCategory,
        carModel: carModel.trim(),
        carPlate: carPlate.trim().toUpperCase(),
        carPhoto,
        driverPhoto,
        momoNumber: momoNumber.trim(),
        isOnline: false,
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        status: 'pending',
        subscriptionPlan: 'none',
        subscriptionStatus: 'none',
        subscriptionStartDate: 0,
        subscriptionEndDate: 0,
        lat: startPos.lat,
        lng: startPos.lng,
        heading: 0,
        ratingAvg: 5,
        ratingCount: 0,
        totalRides: 0,
        ...referralFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'drivers_public', user.uid), {
        uid: user.uid,
        displayName: name.trim(),
        vehicleType: chosenVehicle,
        rideCategory: chosenRideCategory,
        carModel: carModel.trim(),
        carPlate: carPlate.trim().toUpperCase(),
        carPhoto,
        driverPhoto,
        isOnline: false,
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        status: 'pending',
        subscriptionPlan: 'none',
        subscriptionStatus: 'none',
        subscriptionStartDate: 0,
        subscriptionEndDate: 0,
        lat: startPos.lat,
        lng: startPos.lng,
        heading: 0,
        ratingAvg: 5,
        ratingCount: 0,
        totalRides: 0,
        ...referralFields,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `drivers/${user.uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdateDriverRideCategory = async (nextCategory: RideCategory) => {
    if (!user || !driver || savingRideTier) return;
    setSavingRideTier(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', user.uid), {
        rideCategory: nextCategory,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        rideCategory: nextCategory,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setRideCategory(nextCategory);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${user.uid}`);
    } finally {
      setSavingRideTier(false);
    }
  };

  const handleToggleOnline = async () => {
    if (!user || !driver) return;
    if (driver.status !== 'active') return;
    if (!subActive) {
      setActiveTab('subscription');
      return;
    }
    const nextOnline = !driver.isOnline;
    const liveLat = latestPhoneFixRef.current?.lat ?? liveDriverCoords?.lat ?? driver.lat;
    const liveLng = latestPhoneFixRef.current?.lng ?? liveDriverCoords?.lng ?? driver.lng;
    const liveHeading = driverHeading ?? driver.heading ?? 0;
    const liveRotation = driverRotationDegRef.current ?? liveHeading;

    driverMetaRef.current.isOnline = nextOnline;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', user.uid), {
        isOnline: nextOnline,
        lat: liveLat,
        lng: liveLng,
        heading: liveHeading,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        isOnline: nextOnline,
        lat: liveLat,
        lng: liveLng,
        heading: liveHeading,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (nextOnline) {
        // Immediately broadcast live coordinates to Passenger, Driver, and Admin maps
        void publishDriverLocationToBackend({
          user,
          lat: liveLat,
          lng: liveLng,
          heading: liveHeading,
          rotationDeg: liveRotation,
          speedKmh: 0,
          accuracyMeters: latestPhoneFixRef.current?.accuracyMeters ?? gpsAccuracyMeters ?? null,
          isMoving: false,
          vehicleType: driver.vehicleType || 'car',
          rideCategory: resolveDriverRideCategory(driver),
          displayName: driver.name,
          photoUrl: driver.driverPhoto || user.photoURL,
          carModel: driver.carModel,
          carPlate: driver.carPlate,
          source: 'gps',
        });
        scanDriverGps(true);
      } else {
        void clearDriverLocationOnBackend(user);
      }
    } catch (err) {
      driverMetaRef.current.isOnline = driver.isOnline;
      handleFirestoreError(err, OperationType.UPDATE, `drivers/${user.uid}`);
    }
  };

  const handleSubmitSubscriptionRequest = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !driver) return;
    setSubError(null);
    setPaymentStatusMsg(null);
    const driverVehicle: VehicleType =
      driver.vehicleType === 'truck'
        ? 'truck'
        : driver.vehicleType === 'motorcycle'
          ? 'motorcycle'
          : 'car';

    const cleanPromoInput = sanitizePromoCode(referralPromoInput);
    let activePromo: PromoCodePublic | null = null;
    if (cleanPromoInput) {
      activePromo =
        verifiedReferralPromo && verifiedReferralPromo.code === cleanPromoInput
          ? verifiedReferralPromo
          : await lookupReferralPromo(cleanPromoInput);
      if (!activePromo) {
        setSubError('Entered Promo Code is invalid or paused. Clear it or verify an active code.');
        return;
      }
    } else if (driver.referralPromoCode) {
      try {
        const snap = await getDoc(doc(db, 'promo_codes_public', driver.referralPromoCode));
        if (snap.exists() && (snap.data() as PromoCodePublic).status === 'active') {
          activePromo = snap.data() as PromoCodePublic;
        }
      } catch {
        // Optional lookup fallback
      }
    }

    const baseAmountZmw = getSubscriptionAmountZmw(selectedPlan, pricing, driverVehicle);
    const promoCalc = activePromo
      ? applyPromoDiscount(baseAmountZmw, activePromo.discountPercent)
      : { finalPriceZmw: baseAmountZmw, discountZmw: 0 };

    setSubmittingPayment(true);
    try {
      if (activePromo && !driver.referralPromoCode) {
        const promoBatch = writeBatch(db);
        promoBatch.update(doc(db, 'drivers', user.uid), {
          referralPromoCode: activePromo.code,
          referralPromoOwnerUid: activePromo.ownerUid,
          updatedAt: serverTimestamp(),
        });
        promoBatch.update(doc(db, 'drivers_public', user.uid), {
          referralPromoCode: activePromo.code,
          referralPromoOwnerUid: activePromo.ownerUid,
          updatedAt: serverTimestamp(),
        });
        await promoBatch.commit();
      }

      const newSubRef = doc(collection(db, 'subscriptions'));
      const alertRef = doc(collection(db, 'admin_alerts'));
      const batch = writeBatch(db);
      const safeEmail =
        user.email && user.email.trim().length >= 3
          ? user.email.trim().slice(0, 160)
          : 'driver@bexpress.zm';
      const subBase = {
        driverId: user.uid,
        driverName: driver.name,
        driverPhone: driver.phone,
        driverCar: `${formatVehicleTypeLabel(driverVehicle)}: ${driver.carModel} (${driver.carPlate})`,
        vehicleType: driverVehicle,
        planType: selectedPlan,
        amountZmw: promoCalc.finalPriceZmw,
        startDate: 0,
        endDate: 0,
        status: 'pending' as const,
        receiptCode: '',
        receiptImage: '',
        momoReference: 'SUBSCRIPTION REQUEST',
        ...(activePromo
          ? {
              promoCode: activePromo.code,
              promoDiscountZmw: promoCalc.discountZmw,
            }
          : {}),
        approvedByAdmin: '',
      };

      batch.set(newSubRef, {
        ...subBase,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'drivers', user.uid), {
        subscriptionPlan: selectedPlan,
        subscriptionStatus: 'pending',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        subscriptionPlan: selectedPlan,
        subscriptionStatus: 'pending',
        isOnline: false,
        updatedAt: serverTimestamp(),
      });

      batch.set(alertRef, {
        uid: user.uid,
        email: safeEmail,
        name: driver.name.slice(0, 100),
        photoUrl: (user.photoURL || '').slice(0, 500),
        reason: `New ${selectedPlan === 'monthly' ? 'Monthly (30d)' : 'Weekly (7d)'} subscription request (K${promoCalc.finalPriceZmw}) — ${driver.name} (${driver.carPlate})`.slice(
          0,
          160
        ),
        alertType: 'subscription_approval',
        read: false,
        createdAt: serverTimestamp(),
      });

      // Instant 0ms handoff to Admin Notification Alarm
      onSubscriptionRequested?.({
        id: newSubRef.id,
        ...subBase,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      await batch.commit();

      setPaymentStatusMsg(
        `Subscription command sent instantly to Admin & the Notification Alarm (${selectedPlan === 'monthly' ? 'Monthly 30 Days' : 'Weekly 7 Days'}). Once Admin approves, your account activates automatically and you will receive your confirmation message here.`
      );
    } catch (err) {
      console.error('Failed to submit subscription request:', err);
      setSubError(
        err instanceof Error
          ? `Could not send subscription request: ${err.message}. Please try again.`
          : 'Could not send subscription request. Please try again.'
      );
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleAcceptOffer = async () => {
    if (!user || !driver || !incomingOffer || activeTrip || driver.isBusy || acceptingOfferBusy) return;
    unlockVoiceNavigationAudio();
    stopDriverRideRingtone();
    setAcceptingOfferBusy(true);
    const acceptedOffer = incomingOffer;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'rides', acceptedOffer.id), {
        status: 'accepted',
        driverId: user.uid,
        driverName: driver.name,
        driverPhone: driver.phone,
        driverMomo: driver.momoNumber,
        driverVehicleType: driver.vehicleType || 'car',
        driverCar: driver.carModel,
        driverPlate: driver.carPlate,
        driverPhoto: driver.driverPhoto || DEFAULT_DRIVER_PHOTO,
        currentOfferDriverId: '',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers', user.uid), {
        isBusy: true,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        isBusy: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      // Immediately announce acceptance, connect driver to passenger, and kick off pickup voice navigation!
      setIncomingOffer(null);
      setActiveTab('dispatch');
      setVoiceNavActive(true);
      setNavStartSignal((prev) => prev + 1);
      speakDriverRideAccepted(acceptedOffer.customerName, acceptedOffer.pickupName, true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${acceptedOffer.id}`);
    } finally {
      setAcceptingOfferBusy(false);
    }
  };

  const handleRejectOffer = async () => {
    if (!incomingOffer) return;
    stopDriverRideRingtone();
    const declinedOffer = incomingOffer;
    try {
      await updateDoc(doc(db, 'rides', declinedOffer.id), {
        status: 'searching',
        currentOfferDriverId: '',
        offeredDriverIds: declinedOffer.offeredDriverIds,
        updatedAt: serverTimestamp(),
      });
      setIncomingOffer(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${declinedOffer.id}`);
    }
  };

  const handleAdvanceTrip = async (nextStatus: 'arriving' | 'in_progress' | 'completed') => {
    if (!activeTrip || !user || tripActionBusy) return;
    setTripActionBusy(true);
    unlockVoiceNavigationAudio();

    let completionEndPayload: {
      completedAt: number;
      endedLat: number;
      endedLng: number;
      endedLocationName: string;
    } | null = null;

    if (nextStatus === 'completed') {
      const driverPos =
        liveDriverCoords && isValidGeoCoord(liveDriverCoords)
          ? liveDriverCoords
          : driver && isValidGeoCoord({ lat: driver.lat, lng: driver.lng })
            ? { lat: driver.lat, lng: driver.lng }
            : null;
      const endCoords =
        driverPos && isValidGeoCoord(driverPos)
          ? { lat: Number(driverPos.lat.toFixed(6)), lng: Number(driverPos.lng.toFixed(6)) }
          : { lat: activeTrip.dropoffLat, lng: activeTrip.dropoffLng };
      const distFromPlannedDropoffKm = haversineKm(endCoords, {
        lat: activeTrip.dropoffLat,
        lng: activeTrip.dropoffLng,
      });
      const nearestEnd = findNearestNakondePlace(endCoords);
      const livePlaceName = latestPhoneFixRef.current?.nearestPlaceName;
      const endedLocationName = (
        distFromPlannedDropoffKm <= 0.35
          ? activeTrip.dropoffName
          : nearestEnd.distanceKm <= 0.35
            ? nearestEnd.place.name
            : nearestEnd.distanceKm <= 8
              ? `Near ${nearestEnd.place.name}`
              : livePlaceName || `${endCoords.lat.toFixed(4)}, ${endCoords.lng.toFixed(4)}`
      ).slice(0, 160);

      completionEndPayload = {
        completedAt: Date.now(),
        endedLat: endCoords.lat,
        endedLng: endCoords.lng,
        endedLocationName,
      };
    }

    try {
      if (nextStatus === 'completed') {
        activeTripIdRef.current = null;
        stopVoiceNavigation();
        const batch = writeBatch(db);
        batch.update(doc(db, 'rides', activeTrip.id), {
          status: 'completed',
          ...(completionEndPayload ? completionEndPayload : {}),
          paymentMethod: activeTrip.paymentMethod,
          paidMarkedByDriver: activeTrip.paidMarkedByDriver,
          updatedAt: serverTimestamp(),
        });
        const canGoOnline = Boolean(driver && driver.status === 'active' && subActive);
        driverMetaRef.current.isOnline = canGoOnline;
        batch.update(doc(db, 'drivers', user.uid), {
          isOnline: canGoOnline,
          isBusy: false,
          isMoving: false,
          speedKmh: 0,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'drivers_public', user.uid), {
          isOnline: canGoOnline,
          isBusy: false,
          isMoving: false,
          speedKmh: 0,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setVoiceNavActive(false);
        setNavEndSignal((prev) => prev + 1);
        setActiveTrip(null);
        setActiveTab('dispatch');
        setDriverIsMoving(false);
        setDriverSpeedKmh(0);
        prevGpsRef.current = null;
        latestPhoneFixRef.current = null;
        scanDriverGps(true);
        setGpsNotice('Trip completed · Back Online & GPS synchronized for the next nearest ride');
        speakNavigationEnd(
          completionEndPayload?.endedLocationName || activeTrip.dropoffName,
          true,
          true
        );
        onReturnHome?.();
      } else {
        await updateDoc(doc(db, 'rides', activeTrip.id), {
          status: nextStatus,
          ...(nextStatus === 'in_progress' ? { pickedUpAt: Date.now() } : {}),
          paymentMethod: activeTrip.paymentMethod,
          paidMarkedByDriver: activeTrip.paidMarkedByDriver,
          updatedAt: serverTimestamp(),
        });
        if (nextStatus === 'in_progress') {
          setNavStartSignal((prev) => prev + 1);
        }
      }
    } catch (err) {
      if (nextStatus === 'completed') {
        activeTripIdRef.current = activeTrip.id;
      }
      handleFirestoreError(err, OperationType.UPDATE, `rides/${activeTrip.id}`);
    } finally {
      setTripActionBusy(false);
    }
  };

  const handleCancelActiveTrip = async () => {
    if (!activeTrip || !user || tripActionBusy) return;
    setTripActionBusy(true);
    const rideId = activeTrip.id;
    const canGoOnline = Boolean(driver && driver.status === 'active' && subActive);
    try {
      activeTripIdRef.current = null;
      driverMetaRef.current.isOnline = canGoOnline;
      stopVoiceNavigation();
      setVoiceNavActive(false);
      const batch = writeBatch(db);
      batch.update(doc(db, 'rides', rideId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers', user.uid), {
        isOnline: canGoOnline,
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        isOnline: canGoOnline,
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setActiveTrip(null);
      setActiveTab('dispatch');
      setDriverIsMoving(false);
      setDriverSpeedKmh(0);
      prevGpsRef.current = null;
      latestPhoneFixRef.current = null;
      scanDriverGps(true);
      setGpsNotice('Ride cancelled · Back Online & GPS synchronized for the next nearest ride');
      onReturnHome?.();
    } catch (err) {
      activeTripIdRef.current = rideId;
      handleFirestoreError(err, OperationType.UPDATE, `rides/${rideId}`);
    } finally {
      setTripActionBusy(false);
    }
  };

  const handleMarkPaid = async (method: 'cash' | 'momo') => {
    if (!user || !activeTrip) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'rides', activeTrip.id), {
        paymentMethod: method,
        paidMarkedByDriver: true,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers', user.uid), {
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'drivers_public', user.uid), {
        isBusy: false,
        isMoving: false,
        speedKmh: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${activeTrip.id}`);
    }
  };

  // Earnings are tracked exclusively in the Admin panel.

  const keywordMatches = useMemo(() => {
    const q = keywordQuery.trim();
    const list = searchNakondePlaces(q);
    return q ? list.slice(0, 6) : list.slice(0, 5);
  }, [keywordQuery]);

  if (!user) {
    return (
      <div className="flex-1 bg-blue-50/50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-blue-200 rounded-3xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-blue-200 shadow-sm flex items-center justify-center overflow-hidden p-1">
            <RealIcon name="car" alt="Driver Portal" tile={false} className="w-full h-full rounded-xl" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-blue-950">B-Express Driver Portal</h2>
            <p className="text-sm text-slate-600 mt-2">
              Sign in with Google to register your Nakonde motorbike, taxi car, or ride truck, choose Weekly (7 Days) or Monthly (30 Days), and click Subscribe Now for instant Admin activation (Moto K{pricing.motoWeeklySubscriptionZmw ?? 60}/wk · Car K{pricing.weeklySubscriptionZmw}/wk · Truck K{pricing.truckWeeklySubscriptionZmw ?? 150}/wk).
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm rounded-xl transition-colors"
          >
            Continue with Google
          </button>
        </div>
      </div>
    );
  }

  if (loadingProfile) {
    return (
      <div className="flex-1 bg-blue-50/50 flex items-center justify-center p-6 text-sm text-blue-700 font-semibold">
        Loading Nakonde driver profile...
      </div>
    );
  }

  // Driver Registration Form (Supports Car & Motorcycle, gated by Admin allowNewDriverSignups)
  if (!driver) {
    if (!appConfig.allowNewDriverSignups) {
      return (
        <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-blue-200 rounded-3xl p-8 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-blue-200 shadow-xs flex items-center justify-center p-2">
              <RealIcon name="shield" alt="Paused" tile={false} className="w-12 h-12" />
            </div>
            <h2 className="text-xl font-extrabold text-blue-950">Driver Signups Paused</h2>
            <p className="text-sm text-slate-600">
              New Nakonde driver applications are temporarily closed by the B-Express Administrator.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 overflow-y-auto bg-blue-50/40 py-8 px-4 sm:px-6">
        <div className="max-w-2xl mx-auto bg-white border border-blue-200 rounded-3xl p-6 sm:p-8 shadow-sm">
          <div className="mb-6">
            <span className="text-xs font-bold text-blue-600 uppercase tracking-wider">
              Nakonde Driver Onboarding
            </span>
            <h2 className="text-2xl font-extrabold text-blue-950 mt-1">
              Register as a B-Express Driver
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Register your Nakonde Motorbike, Taxi Car, or Cargo Ride Truck, choose a 7-Day Weekly or 30-Day Monthly subscription, and click Subscribe Now so Admin can activate your account immediately.
            </p>
          </div>

          <form onSubmit={handleRegisterDriver} className="space-y-4">
            {/* Vehicle Type Selector (Motorbikes, Taxi Cars & Ride Trucks) */}
            <div>
              <label className="block text-xs font-bold text-blue-950 mb-1.5">Vehicle Type *</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {appConfig.motorcyclesEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setVehicleType('motorcycle');
                      setRideCategory(getDefaultRideCategoryForVehicleType('motorcycle'));
                    }}
                    className={`min-h-[56px] px-3 py-2.5 rounded-xl border-2 flex items-center justify-center gap-2 font-bold text-sm transition-colors ${
                      vehicleType === 'motorcycle'
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-sky-50/40 text-blue-950 border-sky-200 hover:bg-sky-50'
                    }`}
                  >
                    <img
                      src={VEHICLE_CATEGORY_IMAGES.moto_budget}
                      alt="Motorbike"
                      referrerPolicy="no-referrer"
                      className="w-11 h-8 rounded-lg object-cover bg-white border border-white/40 shrink-0"
                    />
                    {appConfig.motoButtonText}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setVehicleType('car');
                    setRideCategory(getDefaultRideCategoryForVehicleType('car'));
                  }}
                  className={`min-h-[56px] px-3 py-2.5 rounded-xl border-2 flex items-center justify-center gap-2 font-bold text-sm transition-colors ${
                    vehicleType === 'car'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-blue-50/40 text-blue-950 border-blue-200 hover:bg-blue-50'
                  }`}
                >
                  <img
                    src={VEHICLE_CATEGORY_IMAGES.car_comfort}
                    alt="Taxi Car"
                    referrerPolicy="no-referrer"
                    className="w-11 h-8 rounded-lg object-cover bg-white border border-white/40 shrink-0"
                  />
                  {appConfig.carButtonText}
                </button>
                {(appConfig.trucksEnabled ?? true) && (
                  <button
                    type="button"
                    onClick={() => {
                      setVehicleType('truck');
                      setRideCategory(getDefaultRideCategoryForVehicleType('truck'));
                    }}
                    className={`min-h-[56px] px-3 py-2.5 rounded-xl border-2 flex items-center justify-center gap-2 font-bold text-sm transition-colors ${
                      vehicleType === 'truck'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-amber-50/50 text-amber-950 border-amber-200 hover:bg-amber-50'
                    }`}
                  >
                    <img
                      src={VEHICLE_CATEGORY_IMAGES.truck_canter}
                      alt="Ride Truck"
                      referrerPolicy="no-referrer"
                      className="w-11 h-8 rounded-lg object-cover bg-white border border-white/40 shrink-0"
                    />
                    {appConfig.truckButtonText || 'Ride Truck'}
                  </button>
                )}
              </div>
            </div>

            {/* Ride Price Tier Selector (Cheaper Ride / Standard Ride / Expensive Ride) */}
            <div>
              <label className="block text-xs font-bold text-blue-950 mb-1.5">
                Ride Tier Shown on Live Maps (Cheaper / Standard / Expensive) *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {getCategoriesForVehicleType(vehicleType).map((cat) => {
                  const tier = getDriverRideTierInfo(cat.id);
                  const active = rideCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setRideCategory(cat.id)}
                      className={`p-2.5 rounded-xl border-2 flex items-center gap-2.5 text-left transition-all ${
                        active
                          ? 'bg-blue-50 border-blue-600 shadow-sm'
                          : 'bg-white border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      <img
                        src={cat.image}
                        alt={cat.name}
                        className="w-12 h-9 rounded-lg object-contain bg-white border border-slate-100 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-blue-950 truncate">
                          {tier.rideTypeLabel}
                        </div>
                        <span
                          className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold border"
                          style={{
                            background: tier.pillBg,
                            color: tier.pillText,
                            borderColor: tier.pillBorder,
                          }}
                        >
                          {tier.tierLabel}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Kelvin Mwansa"
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0977 123 456"
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NRC Number *</label>
                <input
                  type="text"
                  required
                  value={nrc}
                  onChange={(e) => setNrc(e.target.value)}
                  placeholder="123456/45/1"
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Driver&apos;s License Number *</label>
                <input
                  type="text"
                  required
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="ZM-DL-88421"
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {vehicleType === 'truck'
                    ? 'Truck Model & Capacity *'
                    : vehicleType === 'motorcycle'
                      ? 'Motorbike Model *'
                      : 'Car Model *'}
                </label>
                <input
                  type="text"
                  required
                  value={carModel}
                  onChange={(e) => setCarModel(e.target.value)}
                  placeholder={
                    vehicleType === 'truck'
                      ? 'Mitsubishi Fuso Canter 3T (White)'
                      : vehicleType === 'motorcycle'
                        ? 'Honda Ace 125 (Blue)'
                        : 'Toyota Corolla Axio (White)'
                  }
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {vehicleType === 'truck'
                    ? 'Truck Plate *'
                    : vehicleType === 'motorcycle'
                      ? 'Bike Plate *'
                      : 'Car Plate *'}
                </label>
                <input
                  type="text"
                  required
                  value={carPlate}
                  onChange={(e) => setCarPlate(e.target.value)}
                  placeholder="BAZ 4821"
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600 font-mono uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Money Number (for customers paying you directly) *
                </label>
                <input
                  type="tel"
                  required
                  value={momoNumber}
                  onChange={(e) => setMomoNumber(e.target.value)}
                  placeholder="0977 123 456 (MTN / Airtel MoMo)"
                  className="w-full min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                />
              </div>

              {appConfig.promoCodesEnabled && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                    <RealIcon name="promoGift" alt="Promo" className="w-4 h-4" />
                    Promo / Referral Code (Optional — if a promoter referred you)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={referralPromoInput}
                      onChange={(e) => {
                        const clean = sanitizePromoCode(e.target.value);
                        setReferralPromoInput(clean);
                        if (verifiedReferralPromo && verifiedReferralPromo.code !== clean) {
                          setVerifiedReferralPromo(null);
                          setPromoVerifyMsg(null);
                        }
                      }}
                      placeholder="e.g. NAKONDE10"
                      className="flex-1 min-h-[44px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-mono font-bold uppercase outline-none focus:border-blue-600"
                    />
                    <button
                      type="button"
                      disabled={promoVerifyBusy || !referralPromoInput.trim()}
                      onClick={() => void lookupReferralPromo(referralPromoInput)}
                      className="min-h-[44px] px-4 bg-blue-100 hover:bg-blue-200 disabled:opacity-50 text-blue-950 font-bold text-xs rounded-xl whitespace-nowrap"
                    >
                      {promoVerifyBusy ? '...' : 'Verify Code'}
                    </button>
                  </div>
                  {promoVerifyMsg && (
                    <p
                      className={`text-[11px] font-semibold mt-1 ${
                        promoVerifyMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {promoVerifyMsg.text}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="border border-blue-200 rounded-2xl p-3.5 space-y-2.5">
                <span className="block text-xs font-semibold text-slate-700">Driver Face Photo *</span>
                <div className="flex items-center gap-3">
                  <img
                    src={driverPhoto}
                    alt="Driver face preview"
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover border border-blue-200"
                  />
                  <label className="flex-1 min-h-[40px] px-3 bg-blue-50 hover:bg-blue-100 rounded-xl text-xs font-bold text-blue-900 flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Face Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImagePick(e, setDriverPhoto, setFormError)}
                    />
                  </label>
                </div>
              </div>

              <div className="border border-blue-200 rounded-2xl p-3.5 space-y-2.5">
                <span className="block text-xs font-semibold text-slate-700">
                  {vehicleType === 'truck'
                    ? 'Truck Photo *'
                    : vehicleType === 'motorcycle'
                      ? 'Motorbike Photo *'
                      : 'Car Photo *'}
                </span>
                <div className="flex items-center gap-3">
                  <img
                    src={carPhoto}
                    alt="Vehicle preview"
                    referrerPolicy="no-referrer"
                    className="w-16 h-14 rounded-xl object-cover border border-blue-200"
                  />
                  <label className="flex-1 min-h-[40px] px-3 bg-blue-50 hover:bg-blue-100 rounded-xl text-xs font-bold text-blue-900 flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImagePick(e, setCarPhoto, setFormError)}
                    />
                  </label>
                </div>
              </div>
            </div>

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs font-medium rounded-xl px-4 py-2.5">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-extrabold text-sm rounded-xl transition-colors"
            >
              {savingProfile ? 'Submitting Registration...' : 'Submit Driver Application'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const driverVehicle: VehicleType =
    driver.vehicleType === 'truck'
      ? 'truck'
      : driver.vehicleType === 'motorcycle'
        ? 'motorcycle'
        : 'car';
  const baseWeeklyFee = getSubscriptionAmountZmw('weekly', pricing, driverVehicle);
  const baseMonthlyFee = getSubscriptionAmountZmw('monthly', pricing, driverVehicle);
  const promoDiscountPct = verifiedReferralPromo?.discountPercent || 0;
  const weeklyFee = promoDiscountPct > 0 ? applyPromoDiscount(baseWeeklyFee, promoDiscountPct).finalPriceZmw : baseWeeklyFee;
  const monthlyFee = promoDiscountPct > 0 ? applyPromoDiscount(baseMonthlyFee, promoDiscountPct).finalPriceZmw : baseMonthlyFee;
  const carWeeklyFee = getSubscriptionAmountZmw('weekly', pricing, 'car');
  const carMonthlyFee = getSubscriptionAmountZmw('monthly', pricing, 'car');
  const motoWeeklyFee = getSubscriptionAmountZmw('weekly', pricing, 'motorcycle');
  const motoMonthlyFee = getSubscriptionAmountZmw('monthly', pricing, 'motorcycle');
  const truckWeeklyFee = getSubscriptionAmountZmw('weekly', pricing, 'truck');
  const truckMonthlyFee = getSubscriptionAmountZmw('monthly', pricing, 'truck');

  // STRICT ADMIN ACTIVATION & EXPIRY GATE:
  // Prior to Admin accepting/activating the driver's chosen subscription plan,
  // or once the 7-day / 30-day countdown ends, driver access is automatically deactivated.
  const isEffectivelyExpired =
    driver.subscriptionStatus === 'active' &&
    driver.subscriptionEndDate > 0 &&
    nowMs >= driver.subscriptionEndDate;

  if (driver.status !== 'active' || isEffectivelyExpired) {
    const isBlocked =
      driver.status === 'blocked' ||
      driver.subscriptionStatus === 'expired' ||
      isEffectivelyExpired;
    const isAwaitingAdmin =
      (driver.subscriptionStatus === 'pending' || driver.subscriptionStatus === 'code_issued') &&
      !isBlocked;
    return (
      <div className="flex-1 overflow-y-auto bg-blue-50/40 py-8 px-4 sm:px-6">
        <div className="max-w-xl mx-auto bg-white border-2 border-blue-200 rounded-3xl p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="flex items-center gap-4">
            <div
              className={`w-14 h-14 rounded-2xl bg-white border-2 flex items-center justify-center shrink-0 p-1.5 shadow-xs ${
                isBlocked ? 'border-red-300' : 'border-blue-200'
              }`}
            >
              <RealIcon name="shield" alt="Status" tile={false} className="w-10 h-10" />
            </div>
            <div>
              <span
                className={`inline-block text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-md ${
                  isBlocked
                    ? 'bg-red-100 text-red-800'
                    : isAwaitingAdmin
                      ? 'bg-sky-100 text-sky-900'
                      : 'bg-blue-100 text-blue-800'
                }`}
              >
                {isBlocked
                  ? 'Subscription Done · Automatically Deactivated'
                  : isAwaitingAdmin
                    ? 'Request Sent · Awaiting Admin Activation'
                    : 'Inactive · Subscription Required'}
              </span>
              <h2 className="text-xl font-extrabold text-blue-950 mt-1">
                {isBlocked
                  ? 'Subscription Expired · Renew Now'
                  : isAwaitingAdmin
                    ? 'Waiting for Admin to Activate'
                    : 'Choose Subscription Plan'}
              </h2>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            {isBlocked
              ? 'Your subscription days are completed and your account has been automatically deactivated. Select a 7-Day Weekly or 30-Day Monthly plan and click Subscribe Now — once Admin activates you, your countdown will restart immediately.'
              : isAwaitingAdmin
                ? 'Your subscription plan has been sent to the Admin Panel. The moment Admin clicks Activate, your driver account will automatically activate and start counting your subscription days.'
                : 'Choose either 7 Days (Weekly) or 30 Days (Monthly) and click Subscribe Now. The moment Admin accepts and clicks Activate, your driver account activates automatically and starts your day countdown.'}
          </p>

          <div className="bg-blue-50/60 border border-blue-200 rounded-2xl p-4 flex items-center gap-3.5">
            <img
              src={driver.driverPhoto || DEFAULT_DRIVER_PHOTO}
              alt={driver.name}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover border-2 border-blue-600 shrink-0"
            />
            <div className="min-w-0 flex-1 text-xs space-y-1">
              <div className="text-sm font-extrabold text-blue-950 truncate">{driver.name}</div>
              <div className="text-slate-700 font-semibold flex items-center gap-1.5">
                <RealIcon
                  name={
                    driverVehicle === 'truck'
                      ? 'truck'
                      : driverVehicle === 'motorcycle'
                        ? 'moto'
                        : 'car'
                  }
                  alt={formatVehicleTypeLabel(driverVehicle)}
                  className="w-6 h-4"
                />
                {driver.carModel} · <span className="font-mono font-bold">{driver.carPlate}</span>
              </div>
              <div className="text-slate-500 font-mono">
                NRC: {driver.nrc} · License: {driver.licenseNumber}
              </div>
            </div>
          </div>

          {/* Motorbike, Taxi Car & Ride Truck Subscription Pricing Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div
              className={`rounded-xl border p-3 ${
                driverVehicle === 'motorcycle'
                  ? 'bg-sky-50 border-sky-600 ring-1 ring-sky-500'
                  : 'bg-slate-50 border-slate-200 opacity-85'
              }`}
            >
              <div className="font-extrabold text-blue-950 flex items-center gap-1.5">
                <RealIcon name="moto" alt="Motorbike Plans" className="w-6 h-4" /> Motorbike
              </div>
              <div className="font-mono font-bold text-sky-900 mt-1">
                K{motoWeeklyFee}/wk · K{motoMonthlyFee}/mo
              </div>
            </div>
            <div
              className={`rounded-xl border p-3 ${
                driverVehicle === 'car'
                  ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-500'
                  : 'bg-slate-50 border-slate-200 opacity-85'
              }`}
            >
              <div className="font-extrabold text-blue-950 flex items-center gap-1.5">
                <RealIcon name="car" alt="Car Plans" className="w-6 h-4" /> Taxi Car
              </div>
              <div className="font-mono font-bold text-blue-900 mt-1">
                K{carWeeklyFee}/wk · K{carMonthlyFee}/mo
              </div>
            </div>
            <div
              className={`rounded-xl border p-3 ${
                driverVehicle === 'truck'
                  ? 'bg-amber-50 border-amber-600 ring-1 ring-amber-500'
                  : 'bg-slate-50 border-slate-200 opacity-85'
              }`}
            >
              <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                <RealIcon name="truck" alt="Ride Truck Plans" className="w-6 h-4" /> Ride Truck
              </div>
              <div className="font-mono font-bold text-amber-900 mt-1">
                K{truckWeeklyFee}/wk · K{truckMonthlyFee}/mo
              </div>
            </div>
          </div>

          <SubscriptionCalendar
            driverStatus={isBlocked ? 'blocked' : driver.status}
            subscriptionStatus={isEffectivelyExpired ? 'expired' : driver.subscriptionStatus}
            subscriptionPlan={driver.subscriptionPlan}
            startDate={driver.subscriptionStartDate}
            endDate={driver.subscriptionEndDate}
            nowMs={nowMs}
            compact={true}
          />

          {paymentStatusMsg && (
            <div className="bg-blue-50 border border-blue-300 rounded-2xl p-3.5 text-xs text-blue-950 font-semibold">
              {paymentStatusMsg}
            </div>
          )}

          {/* Plan Selection & Subscribe Now Button (Direct Admin Activation) */}
          {isAwaitingAdmin ? (
            <div className="bg-blue-50 border-2 border-blue-400 rounded-2xl p-4 text-xs text-blue-950 font-semibold space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span>
                  Selected Plan:{' '}
                  <span className="font-extrabold">
                    {driver.subscriptionPlan === 'monthly'
                      ? 'Monthly Subscription (30 Days)'
                      : 'Weekly Subscription (7 Days)'}
                  </span>
                </span>
                <span className="px-2 py-0.5 rounded bg-blue-700 text-white text-[10px] font-extrabold uppercase">
                  Awaiting Admin
                </span>
              </div>
              <div className="text-slate-600 font-normal">
                Your selected plan is showing in the Admin Panel. The moment Admin clicks Activate, your driver account activates automatically and starts counting your subscription days.
              </div>
              <div className="pt-1 flex items-center justify-between gap-2 border-t border-blue-200">
                <span className="text-blue-950 font-bold">
                  Admin Contact:{' '}
                  <span className="font-mono font-extrabold">
                    {pricing.adminMomoNumber || ADMIN_CONTACT_PHONE}
                  </span>
                </span>
                <a
                  href={`tel:${(pricing.adminMomoNumber || ADMIN_CONTACT_PHONE).replace(/\s+/g, '')}`}
                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1.5"
                >
                  <RealIcon name="phone" alt="Call Admin" className="w-4 h-4" />
                  Call Admin
                </a>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmitSubscriptionRequest}
              className="border border-blue-300 rounded-2xl p-4 bg-white space-y-3.5"
            >
              <div className="text-sm font-extrabold text-blue-950">
                Choose {isBlocked ? 'Renewal' : 'Subscription'} Plan ({formatVehicleTypeLabel(driverVehicle)})
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedPlan('weekly')}
                  className={`p-3.5 rounded-xl border-2 text-left transition-colors ${
                    selectedPlan === 'weekly'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-blue-950 border-blue-200 hover:bg-blue-50'
                  }`}
                >
                  <div className="text-xs font-extrabold">Weekly (7 Days)</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">K{weeklyFee}</div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      selectedPlan === 'weekly' ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    7-day calendar countdown
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPlan('monthly')}
                  className={`p-3.5 rounded-xl border-2 text-left transition-colors ${
                    selectedPlan === 'monthly'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-blue-950 border-blue-200 hover:bg-blue-50'
                  }`}
                >
                  <div className="text-xs font-extrabold">Monthly (30 Days)</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">K{monthlyFee}</div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      selectedPlan === 'monthly' ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    30-day calendar countdown
                  </div>
                </button>
              </div>

              {appConfig.promoCodesEnabled && (
                <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-3 space-y-2">
                  <label className="block text-[11px] font-bold text-blue-950 flex items-center gap-1.5">
                    <RealIcon name="promoGift" alt="Promo" className="w-4 h-4" />
                    Promo Code (Optional · 10% Off Plan)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={referralPromoInput}
                      onChange={(e) => {
                        const clean = sanitizePromoCode(e.target.value);
                        setReferralPromoInput(clean);
                        if (verifiedReferralPromo && verifiedReferralPromo.code !== clean) {
                          setVerifiedReferralPromo(null);
                          setPromoVerifyMsg(null);
                        }
                      }}
                      placeholder={driver.referralPromoCode || 'e.g. NAKONDE10'}
                      className="flex-1 min-h-[38px] px-3 bg-white border border-blue-200 rounded-lg text-xs font-mono font-bold uppercase outline-none focus:border-blue-600"
                    />
                    <button
                      type="button"
                      disabled={promoVerifyBusy || !referralPromoInput.trim()}
                      onClick={() => void lookupReferralPromo(referralPromoInput)}
                      className="min-h-[38px] px-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs rounded-lg"
                    >
                      {promoVerifyBusy ? '...' : 'Apply'}
                    </button>
                  </div>
                  {promoVerifyMsg && (
                    <p
                      className={`text-[11px] font-semibold ${
                        promoVerifyMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {promoVerifyMsg.text}
                    </p>
                  )}
                </div>
              )}

              {subError && <p className="text-xs text-red-700 font-medium">{subError}</p>}

              <button
                type="submit"
                disabled={submittingPayment}
                className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-xl text-sm font-extrabold transition-colors"
              >
                {submittingPayment
                  ? 'Sending Subscription Request...'
                  : `Subscribe Now (${selectedPlan === 'monthly' ? '30 Days' : '7 Days'} · K${selectedPlan === 'monthly' ? monthlyFee : weeklyFee})`}
              </button>

              <div className="pt-2 border-t border-blue-100 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 font-semibold">
                  Admin Contact:{' '}
                  <span className="font-mono font-extrabold text-blue-950">
                    {pricing.adminMomoNumber || ADMIN_CONTACT_PHONE}
                  </span>
                </span>
                <a
                  href={`tel:${(pricing.adminMomoNumber || ADMIN_CONTACT_PHONE).replace(/\s+/g, '')}`}
                  className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <RealIcon name="phone" alt="Call Admin" className="w-4 h-4" />
                  Call Admin
                </a>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const offerSecondsLeft =
    incomingOffer && incomingOffer.offerExpiresAt > nowMs
      ? Math.ceil((incomingOffer.offerExpiresAt - nowMs) / 1000)
      : 0;

  const isTripStarted = activeTrip?.status === 'in_progress';
  const currentDriverCoords: LatLngLiteral = liveDriverCoords ?? {
    lat: driver.lat,
    lng: driver.lng,
  };

  // Real-time merged online fleet for Driver map (SSE coordinates overlaid onto Firestore fleet)
  const liveOnlineFleetDrivers: DriverPublic[] = onlineFleetDrivers.map((d) => {
    const live = liveBackendLocations[d.uid];
    if (!live || live.role !== 'driver' || nowMs - live.updatedAt > 90_000) return d;
    return {
      ...d,
      lat: Number.isFinite(live.lat) ? live.lat : d.lat,
      lng: Number.isFinite(live.lng) ? live.lng : d.lng,
      heading: Number.isFinite(live.heading) ? live.heading : d.heading,
      speedKmh: Number.isFinite(live.speedKmh) ? live.speedKmh : d.speedKmh,
      isMoving: Boolean(live.isMoving),
    };
  });

  // Active pickup ride (either accepted/arriving trip or live incoming offer upon booking)
  const pickupTargetRide =
    activeTrip && activeTrip.status !== 'completed' ? activeTrip : incomingOffer;

  // Use live passenger GPS feed when available and fresh, falling back to booked pickup pin
  const livePassengerCoords: LatLngLiteral | null = (() => {
    if (!pickupTargetRide) return null;
    const pinnedPickup = { lat: pickupTargetRide.pickupLat, lng: pickupTargetRide.pickupLng };
    const custLive = liveBackendLocations[pickupTargetRide.customerId];
    if (
      custLive &&
      custLive.role === 'customer' &&
      nowMs - custLive.updatedAt <= 90_000 &&
      isValidGeoCoord({ lat: custLive.lat, lng: custLive.lng }) &&
      haversineKm(pinnedPickup, { lat: custLive.lat, lng: custLive.lng }) <= 5
    ) {
      return { lat: custLive.lat, lng: custLive.lng };
    }
    return pinnedPickup;
  })();

  // Trigger BLUE pickup navigation route immediately upon booking (incomingOffer, accepted, arriving)
  // and switch to GREEN destination route once trip starts (in_progress)
  const navOrigin: LatLngLiteral | null = pickupTargetRide ? currentDriverCoords : null;
  const navDest: LatLngLiteral | null =
    activeTrip && activeTrip.status === 'in_progress'
      ? { lat: activeTrip.dropoffLat, lng: activeTrip.dropoffLng }
      : livePassengerCoords;

  // Dynamic Proximity Alert System for Driver's Map (Immediate <= 60m | Approaching 61-250m | Distant > 250m)
  const driverPassengerProximity = (() => {
    if (!pickupTargetRide || !livePassengerCoords || isTripStarted) return null;
    const rideStatus =
      activeTrip && (activeTrip.status === 'accepted' || activeTrip.status === 'arriving')
        ? activeTrip.status
        : incomingOffer
          ? ('offered' as const)
          : null;
    if (!rideStatus) return null;
    const distanceMeters = Math.max(
      0,
      Math.round(haversineKm(currentDriverCoords, livePassengerCoords) * 1000)
    );
    const status: 'immediate' | 'approaching' | 'distant' =
      distanceMeters <= 60 ? 'immediate' : distanceMeters <= 250 ? 'approaching' : 'distant';
    const bearingDeg = computeBearingDegrees(currentDriverCoords, livePassengerCoords) ?? undefined;
    return {
      distanceMeters,
      status,
      passengerName: pickupTargetRide.customerName,
      rideStatus,
      bearingDeg,
    };
  })();

  const currentPlanLabel =
    driver.subscriptionPlan === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)';

  return (
    <div className="flex-1 overflow-y-auto bg-blue-50/30">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
        {/* Top Axis: Approved Driver Controls, Trip State & Subscription Calendar */}
        <div className="bg-white border border-blue-200 rounded-3xl overflow-hidden shadow-sm">
          {/* Driver Header & Online Switch */}
          <div className="p-4 sm:p-5 border-b border-blue-100 space-y-3">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={driver.driverPhoto || DEFAULT_DRIVER_PHOTO}
                alt={driver.name}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-cover border-2 border-blue-600 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-extrabold text-blue-950 truncate">{driver.name}</h2>
                  <RealIcon
                    name={
                      driver.vehicleType === 'truck'
                        ? 'truck'
                        : driver.vehicleType === 'motorcycle'
                          ? 'moto'
                          : 'car'
                    }
                    alt={formatVehicleTypeLabel(driver.vehicleType)}
                    className="w-6 h-4 shrink-0"
                  />
                </div>
                <p className="text-[11px] text-slate-600 truncate">
                  {driver.carModel} · <span className="font-mono font-bold text-blue-950">{driver.carPlate}</span>
                </p>
                <p className="text-[10px] font-bold text-blue-700 font-mono">
                  ★ {(driver.ratingCount > 0 ? driver.ratingAvg : 5).toFixed(1)} · {driver.totalRides} trips
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleOnline}
              disabled={!subActive}
              className={`min-h-[40px] px-3.5 rounded-xl font-extrabold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                driver.isOnline && subActive
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-blue-100 text-blue-900 hover:bg-blue-200 disabled:opacity-60'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {driver.isOnline && subActive ? 'ONLINE' : 'OFFLINE'}
            </button>
          </div>

          {/* Ride Price Tier Switcher (Updates real vehicle icon & Cheaper/Expensive label on ALL maps) */}
          {(() => {
            const activeCategory = resolveDriverRideCategory(driver);
            const tiers = getCategoriesForVehicleType(driver.vehicleType || 'car');
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-[11px] font-extrabold text-slate-700">
                  Map Ride Tier:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {tiers.map((cat) => {
                    const info = getDriverRideTierInfo(cat.id);
                    const isSelected = activeCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        disabled={savingRideTier}
                        onClick={() => void handleUpdateDriverRideCategory(cat.id)}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-extrabold border transition-all ${
                          isSelected
                            ? 'ring-2 ring-blue-500 shadow-xs'
                            : 'opacity-75 hover:opacity-100 bg-white border-slate-200 text-slate-700'
                        }`}
                        style={
                          isSelected
                            ? {
                                background: info.pillBg,
                                color: info.pillText,
                                borderColor: info.pillBorder,
                              }
                            : undefined
                        }
                      >
                        {info.shortBadge}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Subscription Status Banner */}
          {!subActive ? (
            <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-900 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span className="font-semibold truncate">
                  {driver.subscriptionStatus === 'pending' || driver.subscriptionStatus === 'code_issued'
                    ? `${currentPlanLabel} request sent — awaiting Admin activation`
                    : driver.subscriptionStatus === 'expired'
                      ? 'SUBSCRIPTION EXPIRED — Subscribe Now'
                      : 'Weekly / Monthly Subscription Required'}
                </span>
              </div>
              {driver.subscriptionStatus !== 'pending' && driver.subscriptionStatus !== 'code_issued' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('subscription')}
                  className="px-2.5 py-1 bg-blue-700 text-white font-bold rounded-lg text-[11px] shrink-0"
                >
                  Subscribe Now
                </button>
              )}
            </div>
          ) : (
            <div className="bg-emerald-50 border-2 border-emerald-400 rounded-xl px-3 py-2 text-xs text-emerald-950 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-emerald-800">
                  {currentPlanLabel} Activated
                </span>
                <span className="font-mono font-extrabold tabular-nums text-emerald-700">
                  {formatSubscriptionCountdown(driver.subscriptionEndDate, nowMs)}
                </span>
              </div>
              <div className="text-[11px] font-bold text-emerald-900">
                {subscriptions.find((s) => s.status === 'active')?.approvalMessage ||
                  'Congratulations for the subscription! Your B-Express driver account is now activated and ready to go online.'}
              </div>
            </div>
          )}

          {/* Sub-navigation Tabs (No Earnings Tab — Earnings are Admin-Only) */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-blue-50 rounded-xl border border-blue-100">
            <button
              type="button"
              onClick={() => setActiveTab('dispatch')}
              className={`min-h-[36px] rounded-lg text-xs font-bold transition-colors ${
                activeTab === 'dispatch'
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-blue-900 hover:bg-blue-100/70'
              }`}
            >
              Dispatch
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('subscription')}
              className={`min-h-[36px] rounded-lg text-xs font-bold transition-colors ${
                activeTab === 'subscription'
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-blue-900 hover:bg-blue-100/70'
              }`}
            >
              Plans &amp; Promo
            </button>
          </div>
        </div>

        {/* Scrollable Tab Content */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
          {activeTab === 'dispatch' && (
            <>
              {/* Incoming Ride Offer inline backup card (full ringing popup also shows on top of screen) */}
              {incomingOffer && !activeTrip && !driver.isBusy && (
                <div className="border-2 border-emerald-600 bg-emerald-50/70 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                      Ringing · New Ride Request
                    </span>
                    <span className="px-2.5 py-1 bg-blue-700 text-white rounded-lg font-mono font-bold text-xs tabular-nums">
                      {offerSecondsLeft > 0 ? `${offerSecondsLeft}s` : 'LIVE'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 bg-white border border-blue-200 rounded-xl p-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={incomingOffer.customerPhoto || DEFAULT_DRIVER_PHOTO}
                        alt={incomingOffer.customerName}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-cover border-2 border-blue-500 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 truncate">
                          {incomingOffer.customerName}
                        </div>
                        <div className="text-xs font-mono text-blue-700 font-semibold">
                          {incomingOffer.distanceKm} km · ~{incomingOffer.durationMins} mins
                        </div>
                      </div>
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-blue-950 shrink-0">
                      K{incomingOffer.priceZmw}
                    </div>
                  </div>

                  <div className="space-y-1 text-xs bg-white border border-blue-100 rounded-xl p-3">
                    <div>
                      <span className="font-bold text-blue-700">Pickup (Blue):</span>{' '}
                      {incomingOffer.pickupName}
                    </div>
                    <div>
                      <span className="font-bold text-emerald-700">Destination (Green):</span>{' '}
                      {incomingOffer.dropoffName}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleRejectOffer}
                      className="min-h-[44px] bg-white border border-blue-200 hover:bg-blue-50 text-blue-900 font-bold text-sm rounded-xl transition-colors"
                    >
                      REJECT
                    </button>
                    <button
                      type="button"
                      onClick={handleAcceptOffer}
                      className="min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-sm rounded-xl transition-colors"
                    >
                      ACCEPT
                    </button>
                  </div>
                </div>
              )}

              {/* Active Trip Navigation & Controls */}
              {activeTrip ? (
                <div
                  className={`border-2 rounded-2xl p-4 bg-white space-y-3.5 ${
                    isTripStarted ? 'border-emerald-600' : 'border-blue-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-extrabold px-2.5 py-1 rounded-lg text-white ${
                        isTripStarted ? 'bg-emerald-600' : 'bg-blue-700'
                      }`}
                    >
                      {activeTrip.status === 'accepted' && 'Pick Up Ride · Follow Passenger Live'}
                      {activeTrip.status === 'arriving' && 'At Passenger Pickup · Ready to Start'}
                      {activeTrip.status === 'in_progress' && 'Navigation Started (Green) · En Route'}
                      {activeTrip.status === 'completed' && 'Trip Ended · Confirm Payment'}
                    </span>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-extrabold font-mono tabular-nums text-blue-950">
                        K{activeTrip.priceZmw}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {activeTrip.distanceKm} km
                        {(activeTrip.promoDiscountZmw || 0) > 0 && (
                          <span className="text-emerald-700 font-bold ml-1">
                            ({activeTrip.promoCode})
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Dynamic Proximity Alert Banner (Blue/Amber/Emerald/Orange) -> Green Active Navigation Banner */}
                  {activeTrip.status !== 'completed' && (
                    <div
                      className={`rounded-xl px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 transition-colors ${
                        isTripStarted
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : driverPassengerProximity?.status === 'immediate'
                            ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-300'
                            : driverPassengerProximity?.status === 'approaching'
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : activeTrip.status === 'arriving'
                                ? 'bg-orange-600 text-white shadow-sm ring-2 ring-orange-300'
                                : 'bg-blue-700 text-white shadow-xs'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-extrabold flex items-center gap-1.5">
                          {!isTripStarted && driverPassengerProximity && (
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 animate-ping ${
                                driverPassengerProximity.status === 'approaching'
                                  ? 'bg-slate-900'
                                  : 'bg-white'
                              }`}
                            />
                          )}
                          <span>
                            {isTripStarted
                              ? 'Picked Up · Live Green Navigation to Destination'
                              : driverPassengerProximity?.status === 'immediate'
                                ? `Passenger Immediately Nearby · ${driverPassengerProximity.distanceMeters}m away`
                                : driverPassengerProximity?.status === 'approaching'
                                  ? `Passenger Close By · ${driverPassengerProximity.distanceMeters}m away`
                                  : activeTrip.status === 'arriving'
                                    ? `Arrival Proximity Alert · Passenger at a distance (${((driverPassengerProximity?.distanceMeters ?? 0) / 1000).toFixed(2)} km)`
                                    : `Blue Route to Passenger · ${((driverPassengerProximity?.distanceMeters ?? 0) / 1000).toFixed(2)} km away`}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] truncate ${
                            driverPassengerProximity?.status === 'approaching' && !isTripStarted
                              ? 'text-slate-900/90 font-semibold'
                              : isTripStarted
                                ? 'text-emerald-100'
                                : 'text-white/90'
                          }`}
                        >
                          {isTripStarted
                            ? `Heading to ${activeTrip.dropoffName}`
                            : `${activeTrip.pickupName} (${(livePassengerCoords ?? { lat: activeTrip.pickupLat, lng: activeTrip.pickupLng }).lat.toFixed(5)}, ${(livePassengerCoords ?? { lat: activeTrip.pickupLat, lng: activeTrip.pickupLng }).lng.toFixed(5)})`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => scanDriverGps(true)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1 shrink-0 ${
                          driverPassengerProximity?.status === 'approaching' && !isTripStarted
                            ? 'bg-slate-950/15 hover:bg-slate-950/25 text-slate-950'
                            : 'bg-white/15 hover:bg-white/25 text-white'
                        }`}
                      >
                        <Crosshair className={`w-3.5 h-3.5 ${scanningGps ? 'animate-spin' : ''}`} />
                        <span>Synchronize GPS</span>
                      </button>
                    </div>
                  )}

                  {/* Customer Face + Call Button */}
                  <div className="flex items-center justify-between gap-2.5 bg-blue-50/50 border border-blue-200 rounded-xl p-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={activeTrip.customerPhoto || DEFAULT_DRIVER_PHOTO}
                        alt={activeTrip.customerName}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border-2 border-blue-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 truncate">
                          {activeTrip.customerName}
                        </div>
                        <div className="text-xs font-mono text-slate-600 truncate">
                          {activeTrip.customerPhone}
                        </div>
                      </div>
                    </div>
                    <a
                      href={`tel:${activeTrip.customerPhone}`}
                      className={`min-h-[40px] px-3 rounded-xl font-bold text-xs flex items-center gap-1.5 shrink-0 transition-colors ${
                        isTripStarted
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-blue-700 hover:bg-blue-800 text-white'
                      }`}
                    >
                      <RealIcon name="phone" alt="Call Client" className="w-4 h-4" />
                      Call Client
                    </a>
                  </div>

                  {/* Blue (Pickup) -> Green (Start Navigation) B-Express Voice Navigation Directions Card */}
                  {activeTrip.status !== 'completed' && (
                    <NavigationDirectionsCard
                      isTripStarted={Boolean(isTripStarted)}
                      title={
                        isTripStarted
                          ? 'Green Navigation Active · Heading to Destination'
                          : 'Pick Up Ride · Live Directions to Passenger'
                      }
                      subtitle={
                        isTripStarted
                          ? `${activeTrip.dropoffName} · ${routeMetrics?.distanceKm ?? activeTrip.distanceKm} km`
                          : `Exact Pickup: ${activeTrip.pickupName}`
                      }
                      destinationName={isTripStarted ? activeTrip.dropoffName : activeTrip.pickupName}
                      destinationCoords={
                        isTripStarted
                          ? { lat: activeTrip.dropoffLat, lng: activeTrip.dropoffLng }
                          : { lat: activeTrip.pickupLat, lng: activeTrip.pickupLng }
                      }
                      userLocation={liveDriverCoords ?? { lat: driver.lat, lng: driver.lng }}
                      steps={routeMetrics?.steps ?? []}
                      routeSource={routeMetrics?.source}
                      allowAutoVoice={true}
                      autoStartSignal={navStartSignal}
                      autoEndSignal={navEndSignal}
                      onArrived={() => {
                        if (isTripStarted) {
                          void handleAdvanceTrip('completed');
                        }
                      }}
                      onConfirmArrival={() => void handleAdvanceTrip('completed')}
                      onCancelRide={() => void handleCancelActiveTrip()}
                      actionBusy={tripActionBusy}
                      onNavigationStateChange={setVoiceNavActive}
                    />
                  )}

                  <div className="text-xs space-y-1 bg-slate-50 border border-blue-100 rounded-xl p-2.5">
                    <div>
                      <span className="font-bold text-blue-700">Passenger Pickup (Live):</span> {activeTrip.pickupName}
                    </div>
                    <div>
                      <span className="font-bold text-emerald-700">Destination (Green):</span> {activeTrip.dropoffName}
                    </div>
                  </div>

                  {activeTrip.status === 'accepted' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={tripActionBusy}
                        onClick={() => void handleAdvanceTrip('arriving')}
                        className="min-h-[46px] bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-xs sm:text-sm rounded-xl transition-colors disabled:opacity-60"
                      >
                        ARRIVED AT PASSENGER
                      </button>
                      <button
                        type="button"
                        disabled={tripActionBusy}
                        onClick={() => void handleAdvanceTrip('in_progress')}
                        className="min-h-[46px] bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm rounded-xl transition-colors disabled:opacity-60 shadow-xs"
                      >
                        PICKED UP · START NAVIGATION
                      </button>
                    </div>
                  )}

                  {activeTrip.status === 'arriving' && (
                    <button
                      type="button"
                      disabled={tripActionBusy}
                      onClick={() => void handleAdvanceTrip('in_progress')}
                      className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm rounded-xl transition-colors disabled:opacity-60 shadow-xs"
                    >
                      PICKED UP PASSENGER · START NAVIGATION (GREEN)
                    </button>
                  )}

                  {activeTrip.status === 'in_progress' && (
                    <button
                      type="button"
                      disabled={tripActionBusy}
                      onClick={() => void handleAdvanceTrip('completed')}
                      className="w-full min-h-[46px] bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm rounded-xl transition-colors disabled:opacity-60"
                    >
                      {tripActionBusy ? 'ENDING RIDE...' : 'ARRIVED · END TRIP & RELEASE'}
                    </button>
                  )}

                  {['accepted', 'arriving', 'in_progress'].includes(activeTrip.status) && (
                    <button
                      type="button"
                      disabled={tripActionBusy}
                      onClick={() => void handleCancelActiveTrip()}
                      className="w-full min-h-[44px] bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm rounded-xl transition-colors disabled:opacity-60"
                    >
                      {tripActionBusy ? 'Cancelling Ride...' : 'Cancel Ride'}
                    </button>
                  )}

                  {activeTrip.status === 'completed' && !activeTrip.paidMarkedByDriver && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-bold text-blue-950">
                        Collect K{activeTrip.priceZmw} directly from customer & mark payment:
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleMarkPaid('cash')}
                          className="min-h-[44px] bg-blue-900 hover:bg-blue-950 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
                        >
                          <RealIcon name="cash" alt="Cash" className="w-5 h-5" />
                          Paid - Cash
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMarkPaid('momo')}
                          className="min-h-[44px] bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
                        >
                          <RealIcon name="phone" alt="MoMo" className="w-5 h-5" />
                          Paid - MoMo
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                !incomingOffer && (
                  <div className="border border-blue-200 rounded-2xl p-3.5 bg-blue-50/40 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-blue-950">
                        <RealIcon name="mapPin" alt="Live GPS" className="w-5 h-5" />
                        <h3 className="text-xs font-extrabold">
                          {!driver.isOnline || !subActive
                            ? 'Currently Offline'
                            : driver.isMoving
                              ? `Online · Moving (${driver.speedKmh ?? 0} km/h) · Ready for Nearby Rides`
                              : 'Online · Ready for Nearest 1-to-5 Ride Offers'}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => scanDriverGps(true)}
                          className={`min-h-[38px] px-3 border rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors shadow-xs ${
                            gpsStatus === 'active'
                              ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                              : 'bg-blue-700 hover:bg-blue-800 border-blue-700 text-white'
                          }`}
                        >
                          <Crosshair
                            className={`w-3.5 h-3.5 ${scanningGps ? 'animate-spin' : ''}`}
                          />
                          {scanningGps
                            ? 'Synchronizing GPS...'
                            : gpsStatus === 'active'
                              ? `GPS Synchronized${gpsAccuracyMeters ? ` ±${gpsAccuracyMeters}m` : ''}`
                              : 'Synchronize GPS'}
                        </button>
                      </div>
                    </div>

                    {gpsFailureReason && gpsStatus === 'off' && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 text-[11px] font-semibold text-amber-950">
                        {gpsFailureReason}
                      </div>
                    )}

                    {driver.isOnline && subActive && driver.isMoving && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-emerald-900">
                        <span className="font-semibold">
                          Live movement & rounding active — your phone will ring for the nearest passenger requests.
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleMarkParkedStationary()}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg shrink-0"
                        >
                          Mark Parked
                        </button>
                      </div>
                    )}

                    <div className="text-[11px] font-semibold text-blue-800 bg-white border border-blue-100 rounded-xl px-3 py-2 flex items-center gap-2">
                      <RealIcon name="mapPin" alt="Location" className="w-4 h-4 shrink-0" />
                      <span className="truncate">{gpsNotice}</span>
                    </div>

                    {/* Nakonde Keywords & Landmarks Quick-Search */}
                    <div className="space-y-2 pt-1 border-t border-blue-100">
                      <label className="block text-[11px] font-bold text-blue-950">
                        Nakonde Keywords & Stand Locator
                      </label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-blue-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={keywordQuery}
                          onChange={(e) => setKeywordQuery(e.target.value)}
                          placeholder="Search Nakonde Market, Border, Tunduma..."
                          className="w-full min-h-[38px] pl-8 pr-3 bg-white border border-blue-200 rounded-xl text-xs outline-none focus:border-blue-600"
                        />
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {NAKONDE_KEYWORDS.slice(0, 6).map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => setKeywordQuery(kw)}
                            className="px-2 py-0.5 bg-white hover:bg-blue-100 border border-blue-200 rounded-md text-[10px] font-semibold text-blue-900"
                          >
                            {kw}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {keywordMatches.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              void handleMoveDriverInNakonde(
                                { lat: p.lat, lng: p.lng },
                                `Pinned Stand: ${p.name}`
                              )
                            }
                            className="w-full text-left px-2.5 py-1.5 bg-white hover:bg-blue-600 hover:text-white border border-blue-100 rounded-lg text-[11px] font-semibold text-slate-800 flex items-center justify-between transition-colors"
                          >
                            <span className="truncate">{p.name}</span>
                            <span className="text-[10px] opacity-75 shrink-0 ml-2">{p.category}</span>
                          </button>
                        ))}
                        {keywordQuery.trim().length >= 3 && keywordMatches.length === 0 && (
                          <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 space-y-1.5">
                            <div className="text-[11px] font-bold text-amber-950">
                              &quot;{keywordQuery.trim()}&quot; is not on the B-Express map yet.
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const qText = keywordQuery.trim();
                                void submitMissingLocationRequest({
                                  queryText: qText,
                                  role: 'driver',
                                  suggestedCoords: liveDriverCoords ?? { lat: driver.lat, lng: driver.lng },
                                }).then(() => {
                                  setStandMissingNotice(`Admin notified to add "${qText}" to the map.`);
                                });
                              }}
                              className="w-full min-h-[34px] px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[11px] rounded-lg transition-colors"
                            >
                              Notify Admin to Add &quot;{keywordQuery.trim()}&quot;
                            </button>
                          </div>
                        )}
                        {standMissingNotice && (
                          <div className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                            {standMissingNotice}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              )}
            </>
          )}

          {activeTab === 'subscription' && (
            <div className="space-y-4">
              {/* Automatic Subscription Calendar for Approved Drivers */}
              <SubscriptionCalendar
                driverStatus={driver.status}
                subscriptionStatus={driver.subscriptionStatus}
                subscriptionPlan={driver.subscriptionPlan}
                startDate={driver.subscriptionStartDate}
                endDate={driver.subscriptionEndDate}
                nowMs={nowMs}
              />

              {/* Weekly vs Monthly Plan Selector & Status */}
              <div className="border border-blue-200 rounded-2xl p-4 bg-blue-50/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-blue-950 uppercase tracking-wider">
                    Subscription Plans ({formatVehicleTypeLabel(driverVehicle)})
                  </span>
                  <span className="text-[11px] font-bold text-blue-700">
                    {currentPlanLabel}
                  </span>
                </div>

                {/* Motorbike, Taxi Car & Ride Truck Weekly & Monthly Rates */}
                <div className="space-y-2 text-[11px]">
                  <div
                    className={`rounded-xl border p-2 ${
                      driverVehicle === 'motorcycle'
                        ? 'bg-white border-sky-500 font-bold text-sky-950'
                        : 'bg-white/60 border-blue-100 text-slate-500'
                    }`}
                  >
                    Motorbike: Weekly K{motoWeeklyFee} · Monthly K{motoMonthlyFee}
                  </div>
                  <div
                    className={`rounded-xl border p-2 ${
                      driverVehicle === 'car'
                        ? 'bg-white border-blue-400 font-bold text-blue-950'
                        : 'bg-white/60 border-blue-100 text-slate-500'
                    }`}
                  >
                    Taxi Car: Weekly K{carWeeklyFee} · Monthly K{carMonthlyFee}
                  </div>
                  <div
                    className={`rounded-xl border p-2 ${
                      driverVehicle === 'truck'
                        ? 'bg-white border-amber-500 font-bold text-amber-950'
                        : 'bg-white/60 border-blue-100 text-slate-500'
                    }`}
                  >
                    Ride Truck: Weekly K{truckWeeklyFee} · Monthly K{truckMonthlyFee}
                  </div>
                </div>

                {subActive ? (
                  <div className="space-y-1.5 bg-emerald-50 border-2 border-emerald-400 rounded-xl p-3">
                    <div className="flex items-center gap-2 text-emerald-800 font-extrabold text-xs">
                      <RealIcon name="shield" alt="Active" className="w-5 h-5" />
                      ACTIVE {currentPlanLabel.toUpperCase()}
                    </div>
                    <p className="text-xs font-extrabold text-emerald-900">
                      {subscriptions.find((s) => s.status === 'active')?.approvalMessage ||
                        'Congratulations for the subscription! Your B-Express driver account is now activated and ready to go online.'}
                    </p>
                    <p className="text-xs text-slate-700">
                      Countdown:{' '}
                      <span className="font-mono font-bold text-blue-950 tabular-nums">
                        {formatSubscriptionCountdown(driver.subscriptionEndDate, nowMs)}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Auto-deactivates on {new Date(driver.subscriptionEndDate).toLocaleString()}.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="text-xs font-extrabold text-blue-950">
                      {driver.subscriptionStatus === 'pending' || driver.subscriptionStatus === 'code_issued'
                        ? `ASKING FOR SUBSCRIPTION (${currentPlanLabel}) · Awaiting Admin Activation`
                        : driver.subscriptionStatus === 'expired'
                          ? 'SUBSCRIPTION EXPIRED · RENEW BELOW'
                          : 'CHOOSE WEEKLY (7 DAYS) OR MONTHLY (30 DAYS)'}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPlan('weekly')}
                        className={`p-3 rounded-xl border-2 text-left transition-colors ${
                          selectedPlan === 'weekly'
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-blue-950 border-blue-200 hover:bg-blue-50'
                        }`}
                      >
                        <div className="text-xs font-extrabold">Weekly Plan</div>
                        <div className="text-base font-extrabold font-mono mt-0.5">
                          K{weeklyFee}
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            selectedPlan === 'weekly' ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          7 Days Subscription
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedPlan('monthly')}
                        className={`p-3 rounded-xl border-2 text-left transition-colors ${
                          selectedPlan === 'monthly'
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-blue-950 border-blue-200 hover:bg-blue-50'
                        }`}
                      >
                        <div className="text-xs font-extrabold">Monthly Plan</div>
                        <div className="text-base font-extrabold font-mono mt-0.5">
                          K{monthlyFee}
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            selectedPlan === 'monthly' ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          30 Days Subscription
                        </div>
                      </button>
                    </div>

                    {subError && <p className="text-xs text-red-700 font-medium">{subError}</p>}

                    {driver.subscriptionStatus !== 'pending' &&
                      driver.subscriptionStatus !== 'code_issued' && (
                        <button
                          type="button"
                          disabled={submittingPayment}
                          onClick={() => void handleSubmitSubscriptionRequest()}
                          className="w-full min-h-[44px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-extrabold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors"
                        >
                          {submittingPayment
                            ? 'Sending Request...'
                            : `Subscribe Now (${selectedPlan === 'monthly' ? '30 Days' : '7 Days'} · K${selectedPlan === 'monthly' ? monthlyFee : weeklyFee})`}
                        </button>
                      )}
                  </div>
                )}

                {paymentStatusMsg && (
                  <div className="bg-blue-50 border border-blue-300 rounded-xl p-3 text-xs text-blue-950 font-semibold">
                    {paymentStatusMsg}
                  </div>
                )}

                {/* Driver Promo Code Section (usable by both existing drivers and customers) */}
                {appConfig.promoCodesEnabled && (
                  <div className="border border-blue-200 bg-white rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                        <RealIcon name="promoGift" alt="Promo" className="w-4 h-4" />
                        Driver Promo Code (10% Off Plans)
                      </span>
                      {driver.referralPromoCode && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                          Linked: {driver.referralPromoCode}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={referralPromoInput}
                        onChange={(e) => {
                          const clean = sanitizePromoCode(e.target.value);
                          setReferralPromoInput(clean);
                          if (verifiedReferralPromo && verifiedReferralPromo.code !== clean) {
                            setVerifiedReferralPromo(null);
                            setPromoVerifyMsg(null);
                          }
                        }}
                        placeholder="Enter Promo Code (e.g. NAKONDE10)"
                        className="flex-1 min-h-[38px] px-3 bg-blue-50/40 border border-blue-200 rounded-lg text-xs font-mono font-bold uppercase outline-none focus:border-blue-600"
                      />
                      <button
                        type="button"
                        disabled={promoVerifyBusy || !referralPromoInput.trim()}
                        onClick={() => void handleAttachPromoToExistingDriver()}
                        className="min-h-[38px] px-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-lg text-xs font-extrabold"
                      >
                        {promoVerifyBusy ? '...' : 'Use Promo'}
                      </button>
                    </div>
                    {promoVerifyMsg && (
                      <p
                        className={`text-[11px] font-semibold ${
                          promoVerifyMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {promoVerifyMsg.text}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Subscription History */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Subscription History
                </h4>
                {subscriptions.length === 0 ? (
                  <p className="text-xs text-slate-500">No subscription requests submitted yet.</p>
                ) : (
                  <div className="space-y-2">
                    {subscriptions.map((sub) => (
                      <div
                        key={sub.id}
                        className="border border-blue-100 rounded-xl p-3 bg-white flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-bold text-blue-950 font-mono">
                            {sub.planType === 'monthly' ? 'MONTHLY (30D)' : 'WEEKLY (7D)'} · K{sub.amountZmw}
                            {sub.promoCode ? ` · ${sub.promoCode}` : ''}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {sub.status === 'active' && sub.endDate > nowMs
                              ? formatSubscriptionCountdown(sub.endDate, nowMs)
                              : sub.status === 'pending' || sub.status === 'code_issued'
                                ? 'Asking for Subscription · Awaiting Admin Activation'
                                : sub.status.toUpperCase()}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[11px] uppercase ${
                            sub.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : sub.status === 'pending' || sub.status === 'code_issued'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {sub.status === 'code_issued' ? 'PENDING' : sub.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subscription Calendar Shown Automatically When Approved */}
      {activeTab === 'dispatch' && !activeTrip && !incomingOffer && (
        <SubscriptionCalendar
          driverStatus={driver.status}
          subscriptionStatus={driver.subscriptionStatus}
          subscriptionPlan={driver.subscriptionPlan}
          startDate={driver.subscriptionStartDate}
          endDate={driver.subscriptionEndDate}
          nowMs={nowMs}
          compact={true}
        />
      )}

      {/* Larger B-Express 3D Navigation Map Positioned BELOW Driver Controls */}
      <div className="bg-white border border-blue-200 rounded-3xl overflow-hidden shadow-sm">
        <div className="px-4 sm:px-5 py-3 border-b border-blue-100 flex items-center justify-between">
          <span className="text-xs font-extrabold text-blue-950">
            B-Express 3D Live Navigation & Stand Map
          </span>
          <span className="text-[11px] font-semibold text-blue-700">
            {isTripStarted
              ? 'Active Trip · Green Directions'
              : activeTrip
                ? 'Heading to Pickup · Blue Directions'
                : 'Tap map to set stand'}
          </span>
        </div>
        <div className="relative h-[70vh] min-h-[490px] lg:min-h-[560px] w-full">
          <NakondeMap
            userLocation={liveDriverCoords ?? { lat: driver.lat, lng: driver.lng }}
            currentLocationLabel={
              gpsStatus === 'active'
                ? driverIsMoving
                  ? `Moving (${Math.round(driverSpeedKmh)} km/h) · ${latestPhoneFix?.nearestPlaceName || 'Live'}`
                  : `Live Driver GPS · ${latestPhoneFix?.nearestPlaceName || 'Active'}`
                : 'Driver Stand Location'
            }
            gpsAccuracyMeters={gpsAccuracyMeters}
            gpsStatus={scanningGps ? 'scanning' : gpsStatus}
            userIsMoving={driverIsMoving}
            userSpeedKmh={driverSpeedKmh}
            userHeading={driverHeading}
            userRotationDeg={driverRotationDeg}
            followPhoneGps={voiceNavActive || Boolean(isTripStarted) || liveTrackingLocked}
            onRequestPhoneGps={() => {
              void requestDeviceOrientationAccess();
              latestPhoneFixRef.current = null;
              prevGpsRef.current = null;
              scanDriverGps(true);
            }}
            onShareGoogleMapsLocation={(coords) => {
              setLiveTrackingLocked(false);
              setLiveDriverCoords(coords);
              setGpsStatus('active');
              localDriverGpsTimestampRef.current = Date.now();
              void handleMoveDriverInNakonde(coords, 'Google Maps Shared Location');
              if (user && driver.status === 'active' && driver.isOnline && subActive) {
                void publishDriverLocationToBackend({
                  user,
                  lat: coords.lat,
                  lng: coords.lng,
                  heading: driverHeading ?? driver.heading ?? 0,
                  rotationDeg: driverRotationDegRef.current ?? driverHeading ?? driver.heading ?? 0,
                  speedKmh: 0,
                  accuracyMeters: null,
                  isMoving: false,
                  vehicleType: driver.vehicleType || 'car',
                  rideCategory: resolveDriverRideCategory(driver),
                  displayName: driver.name,
                  photoUrl: driver.driverPhoto || user.photoURL,
                  carModel: driver.carModel,
                  carPlate: driver.carPlate,
                  source: 'google_maps_share',
                });
              }
            }}
            pickup={
              pickupTargetRide && livePassengerCoords
                ? {
                    name: pickupTargetRide.pickupName,
                    lat: livePassengerCoords.lat,
                    lng: livePassengerCoords.lng,
                  }
                : null
            }
            dropoff={
              activeTrip
                ? { name: activeTrip.dropoffName, lat: activeTrip.dropoffLat, lng: activeTrip.dropoffLng }
                : incomingOffer
                ? { name: incomingOffer.dropoffName, lat: incomingOffer.dropoffLat, lng: incomingOffer.dropoffLng }
                : null
            }
            routeOrigin={navOrigin}
            routeDestination={navDest}
            isTripStarted={Boolean(isTripStarted)}
            onlineDrivers={liveOnlineFleetDrivers}
            passengerProximity={driverPassengerProximity}
            showDriverNamesOnMap={true}
            assignedDriver={{
              uid: driver.uid,
              name: driver.name,
              carModel: driver.carModel,
              carPlate: driver.carPlate,
              vehicleType: driver.vehicleType || 'car',
              rideCategory: resolveDriverRideCategory(driver),
              isOnline: Boolean(driver.isOnline && subActive),
              lat: (liveDriverCoords ?? driver).lat,
              lng: (liveDriverCoords ?? driver).lng,
              heading: driverHeading ?? driver.heading ?? 0,
              rotationDeg: driverRotationDeg ?? driverHeading ?? driver.heading ?? 0,
              isMoving: driverIsMoving || Boolean(driver.isMoving),
              speedKmh: driverSpeedKmh || driver.speedKmh || 0,
            }}
            focusTarget={liveDriverCoords ?? { lat: driver.lat, lng: driver.lng }}
            onRouteComputed={setRouteMetrics}
            onMapClickSelect={(coords) => {
              setLiveTrackingLocked(false);
              void handleMoveDriverInNakonde(coords);
            }}
          />

          {/* Floating Larger B-Express 3D Voice Navigation Card (Blue before ride starts -> Green after ride starts) */}
          {activeTrip && activeTrip.status !== 'completed' && routeMetrics && (
            <div className="absolute bottom-24 left-3 z-20 w-[360px] max-w-[calc(100%-110px)]">
              <NavigationDirectionsCard
                isTripStarted={Boolean(isTripStarted)}
                title={
                  isTripStarted
                    ? 'Green Navigation · Heading to Destination'
                    : 'Pick Up Ride · Follow Passenger Live'
                }
                subtitle={`${routeMetrics.distanceKm} km · ~${routeMetrics.durationMins} mins`}
                destinationName={isTripStarted ? activeTrip.dropoffName : activeTrip.pickupName}
                destinationCoords={navDest}
                userLocation={liveDriverCoords ?? { lat: driver.lat, lng: driver.lng }}
                steps={routeMetrics.steps}
                routeSource={routeMetrics.source}
                autoStartSignal={navStartSignal}
                autoEndSignal={navEndSignal}
                onNavigationStateChange={setVoiceNavActive}
              />
            </div>
          )}
        </div>
      </div>
    </div>

    {/* TOP-OF-SCREEN RINGING RIDE REQUEST OVERLAY WITH PASSENGER'S FACE (Accept / Deny) */}
    {incomingOffer && !activeTrip && !driver.isBusy && (
      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border-2 border-emerald-500 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          {/* Ringing Header */}
          <div className="bg-emerald-700 text-white px-5 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-3.5 w-3.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-90" />
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-amber-400" />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-100">
                  Incoming Ride Request · Ringing
                </div>
                <div className="text-sm font-extrabold truncate">
                  Nearest Online Driver Match
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setRingMuted((m) => !m)}
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-extrabold text-white transition-colors"
              >
                {ringMuted ? 'Unmute' : 'Mute Ring'}
              </button>
              <span className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-mono font-extrabold text-xs tabular-nums">
                {offerSecondsLeft > 0 ? `${offerSecondsLeft}s` : 'LIVE'}
              </span>
            </div>
          </div>

          {/* Passenger Face Portrait + Details */}
          <div className="p-5 space-y-4">
            <div className="flex flex-col items-center text-center space-y-2">
              <div className="relative">
                <span className="absolute -inset-1.5 rounded-full bg-emerald-400/35 animate-ping" />
                <img
                  src={incomingOffer.customerPhoto || DEFAULT_DRIVER_PHOTO}
                  alt={incomingOffer.customerName}
                  referrerPolicy="no-referrer"
                  className="relative w-24 h-24 rounded-full object-cover border-4 border-emerald-600 shadow-lg bg-slate-100"
                />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Passenger Requesting Ride
                </div>
                <h3 className="text-xl font-extrabold text-slate-950">
                  {incomingOffer.customerName}
                </h3>
                {incomingOffer.customerPhone && (
                  <div className="text-xs font-semibold text-blue-700 mt-0.5">
                    {incomingOffer.customerPhone}
                  </div>
                )}
              </div>
            </div>

            {/* Fare & Distance Strip */}
            <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-3 text-center">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Fare</div>
                <div className="text-lg font-extrabold font-mono text-emerald-700">
                  K{incomingOffer.priceZmw}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">To Pickup</div>
                <div className="text-sm font-extrabold font-mono text-blue-900 mt-0.5">
                  {haversineKm(liveDriverCoords ?? { lat: driver.lat, lng: driver.lng }, {
                    lat: incomingOffer.pickupLat,
                    lng: incomingOffer.pickupLng,
                  }).toFixed(2)}{' '}
                  km
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Trip</div>
                <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">
                  {incomingOffer.distanceKm} km
                </div>
              </div>
            </div>

            {/* Pickup & Dropoff */}
            <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-3.5 space-y-2 text-xs">
              <div className="flex items-start gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 mt-1 shrink-0" />
                <div>
                  <span className="font-extrabold text-blue-900">Pickup: </span>
                  <span className="font-semibold text-slate-800">{incomingOffer.pickupName}</span>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 mt-1 shrink-0" />
                <div>
                  <span className="font-extrabold text-emerald-900">Destination: </span>
                  <span className="font-semibold text-slate-800">{incomingOffer.dropoffName}</span>
                </div>
              </div>
            </div>

            {/* Large Accept / Deny Buttons */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleRejectOffer}
                className="min-h-[54px] rounded-2xl bg-red-50 hover:bg-red-100 border-2 border-red-300 text-red-700 font-extrabold text-base transition-colors"
              >
                DENY
              </button>
              <button
                type="button"
                disabled={acceptingOfferBusy}
                onClick={handleAcceptOffer}
                className="min-h-[54px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base shadow-lg transition-colors"
              >
                {acceptingOfferBusy ? 'ACCEPTING...' : 'ACCEPT RIDE'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
  </div>
  );
}
