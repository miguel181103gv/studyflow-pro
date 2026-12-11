'use client';

export interface OfflineProfileSnapshot {
  savedAt: number;
  profile: unknown;
  subjects: unknown[];
  topics: unknown[];
  highlights: unknown[];
  studyLogs: unknown[];
  reviews: unknown[];
  errors: unknown[];
  simulados: unknown[];
  reports: unknown[];
  flashcards: unknown[];
  theme?: string;
}

const PREFIX = 'sf_offline_snapshot_v1_';
const MAX_SNAPSHOT_BYTES = 800_000;

export function saveOfflineSnapshot(profileId: string, snapshot: OfflineProfileSnapshot) {
  if (!profileId || typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(snapshot);
    if (serialized.length > MAX_SNAPSHOT_BYTES) {
      // Evita consumir toda a cota de 5MB do localStorage com cache descartável
      localStorage.removeItem(`${PREFIX}${profileId}`);
      return;
    }
    localStorage.setItem(`${PREFIX}${profileId}`, serialized);
  } catch {
    // ignore quota errors
  }
}

export function loadOfflineSnapshot(profileId: string): OfflineProfileSnapshot | null {
  if (!profileId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineProfileSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}
