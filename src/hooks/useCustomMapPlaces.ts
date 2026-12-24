import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { CustomMapPlace, NakondePlace } from '../types';

type Listener = (places: CustomMapPlace[]) => void;

const listeners = new Set<Listener>();
let cachedPlaces: CustomMapPlace[] = [];
let unsubscribeFirestore: (() => void) | null = null;

function startSharedSubscription() {
  if (unsubscribeFirestore) return;
  const q = query(
    collection(db, 'custom_places'),
    where('status', '==', 'active'),
    limit(200)
  );
  unsubscribeFirestore = onSnapshot(
    q,
    (snap) => {
      const next: CustomMapPlace[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CustomMapPlace, 'id'>),
      }));
      // Most recently added or default view first
      next.sort((a, b) => {
        if (a.isDefaultView !== b.isDefaultView) return a.isDefaultView ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      cachedPlaces = next;
      listeners.forEach((fn) => fn(cachedPlaces));
    },
    () => {
      // Gracefully keep existing cached places if offline or temporarily unavailable
    }
  );
}

function stopSharedSubscriptionIfUnused() {
  if (listeners.size === 0 && unsubscribeFirestore) {
    unsubscribeFirestore();
    unsubscribeFirestore = null;
  }
}

export function customPlaceToNakondePlace(place: CustomMapPlace): NakondePlace {
  return {
    id: `custom-${place.id}`,
    name: place.name,
    category: place.category,
    lat: place.lat,
    lng: place.lng,
    zone: 'town',
    description:
      place.description ||
      (place.kind === 'region'
        ? `Community Region (${place.radiusMeters || 650}m zone)`
        : place.kind === 'area'
          ? `Embedded Area of View (${place.radiusMeters || 300}m radius)`
          : `Embedded ${place.category} location`),
    isCustom: true,
    kind: place.kind,
    zoom: place.zoom,
    radiusMeters: place.radiusMeters,
  };
}

/**
 * Shared real-time subscription to Admin-embedded custom map locations,
 * restaurants, hotels, shops, and areas of view (`custom_places`).
 */
export function useCustomMapPlaces(): CustomMapPlace[] {
  const [places, setPlaces] = useState<CustomMapPlace[]>(cachedPlaces);

  useEffect(() => {
    const handleUpdate: Listener = (next) => setPlaces(next);
    listeners.add(handleUpdate);
    startSharedSubscription();
    if (cachedPlaces.length > 0) {
      setPlaces(cachedPlaces);
    }
    return () => {
      listeners.delete(handleUpdate);
      stopSharedSubscriptionIfUnused();
    };
  }, []);

  return places;
}
