import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { INDEPENDENT_NAKONDE_DEFAULT_CENTER } from './nakondeCartography';
import type { LatLngLiteral } from '../types';

const sentQueriesSession = new Set<string>();

function normalizeQueryKey(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Sends a real-time notification to Admin (`location_requests` collection) when a
 * customer or driver searches/requests a location that is not yet in the B-Express map system.
 * Deduplicates identical queries per session so Firestore writes remain compact.
 */
export async function submitMissingLocationRequest(params: {
  queryText: string;
  role?: 'customer' | 'driver';
  suggestedCoords?: LatLngLiteral | null;
}): Promise<{ ok: boolean; alreadySent?: boolean; requiresLogin?: boolean }> {
  const cleaned = params.queryText.trim().slice(0, 140);
  if (cleaned.length < 2) return { ok: false };

  const key = normalizeQueryKey(cleaned);
  if (sentQueriesSession.has(key)) {
    return { ok: true, alreadySent: true };
  }

  const user = auth.currentUser;
  if (!user) {
    return { ok: false, requiresLogin: true };
  }

  const lat =
    params.suggestedCoords && Number.isFinite(params.suggestedCoords.lat)
      ? Number(params.suggestedCoords.lat.toFixed(6))
      : INDEPENDENT_NAKONDE_DEFAULT_CENTER.lat;
  const lng =
    params.suggestedCoords && Number.isFinite(params.suggestedCoords.lng)
      ? Number(params.suggestedCoords.lng.toFixed(6))
      : INDEPENDENT_NAKONDE_DEFAULT_CENTER.lng;

  const requestId = `locreq_${user.uid.slice(0, 12)}_${Date.now()}`;
  try {
    await setDoc(doc(db, 'location_requests', requestId), {
      queryText: cleaned,
      requestedByUid: user.uid,
      requestedByName: (user.displayName || user.email || 'B-Express User').slice(0, 100),
      requestedByRole: params.role || 'customer',
      suggestedLat: lat,
      suggestedLng: lng,
      status: 'pending',
      addedPlaceName: '',
      resolvedByAdmin: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    sentQueriesSession.add(key);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
