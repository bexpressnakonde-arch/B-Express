import {
  deleteDoc,
  type DocumentReference,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';

const MAX_REFS_PER_BATCH = 200;

export interface SafeDeleteResult {
  deletedCount: number;
  failedRefs: Array<{ path: string; error: string }>;
}

/**
 * Permanently deletes an arbitrary list of Firestore DocumentReferences in safe chunks
 * (strictly under Firestore's 500-operation batch limit).
 * If a batch fails (e.g. a single doc violates a rule or has an unexpected ID), falls back
 * to per-document `deleteDoc` so every valid document is still permanently expunged.
 */
export async function commitDeletesInSafeChunks(
  refs: DocumentReference[]
): Promise<SafeDeleteResult> {
  if (refs.length === 0) {
    return { deletedCount: 0, failedRefs: [] };
  }

  // Deduplicate by full document path so the same doc is never added twice to a batch
  const uniqueByPath = new Map<string, DocumentReference>();
  for (const ref of refs) {
    if (ref?.path) {
      uniqueByPath.set(ref.path, ref);
    }
  }
  const uniqueRefs = Array.from(uniqueByPath.values());

  let deletedCount = 0;
  const failedRefs: Array<{ path: string; error: string }> = [];

  for (let i = 0; i < uniqueRefs.length; i += MAX_REFS_PER_BATCH) {
    const chunk = uniqueRefs.slice(i, i + MAX_REFS_PER_BATCH);
    try {
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
      deletedCount += chunk.length;
    } catch {
      // Fallback: delete each document individually so one problematic ref never blocks the rest
      const settled = await Promise.allSettled(
        chunk.map(async (ref) => {
          await deleteDoc(ref);
          return ref.path;
        })
      );
      settled.forEach((outcome, idx) => {
        if (outcome.status === 'fulfilled') {
          deletedCount += 1;
        } else {
          const reason = outcome.reason;
          failedRefs.push({
            path: chunk[idx].path,
            error: reason instanceof Error ? reason.message : String(reason),
          });
        }
      });
    }
  }

  return { deletedCount, failedRefs };
}

/**
 * Permanently deletes a single primary Firestore document with clear error propagation.
 */
export async function deletePrimaryDoc(ref: DocumentReference): Promise<void> {
  await deleteDoc(ref);
}

/**
 * Best-effort permanent deletion of optional linked/secondary Firestore documents
 * (e.g. public mirrors, receipts, alerts, or overrides). Never throws so it cannot
 * roll back or hide an already-succeeded primary deletion.
 */
export async function purgeLinkedDocsBestEffort(
  refs: DocumentReference[]
): Promise<SafeDeleteResult> {
  if (refs.length === 0) {
    return { deletedCount: 0, failedRefs: [] };
  }
  try {
    return await commitDeletesInSafeChunks(refs);
  } catch (err) {
    return {
      deletedCount: 0,
      failedRefs: [
        {
          path: refs[0]?.path || 'linked_docs',
          error: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }
}

export function formatDeleteErrorMessage(err: unknown, fallbackLabel: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/permission|insufficient|denied/i.test(raw)) {
    return `Permission denied while deleting ${fallbackLabel}. Please confirm you are signed in with an authorized Admin account.`;
  }
  if (/offline|network|unavailable/i.test(raw)) {
    return `Network error while deleting ${fallbackLabel}. Please check your internet connection and try again.`;
  }
  return `Could not delete ${fallbackLabel}: ${raw.slice(0, 140)}`;
}
