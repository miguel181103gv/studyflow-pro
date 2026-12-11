'use client';

import { createClient } from '@/lib/supabase/client';
function notifyDictionaryUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sf-dictionary-updated'));
  }
}

export interface SyncedDictEntry {
  id: string;
  word: string;
  meaning: string;
  example?: string;
  aliases?: string[];
  subject_id?: string;
  created_at: string;
}

// Fallback em memória caso o localStorage do navegador atinja a cota de 5MB
const memoryDictByProfile = new Map<string, SyncedDictEntry[]>();

export function sanitizeDictEntries<T extends { word?: unknown }>(list: unknown): T[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is T =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as { word?: unknown }).word === 'string' &&
      ((item as { word: string }).word || '').trim().length > 0
  );
}

export function sortDictEntries<T extends { word: string }>(list: T[]): T[] {
  return sanitizeDictEntries<T>(list).sort((a, b) =>
    String(a.word || '').localeCompare(String(b.word || ''), 'pt-BR', { sensitivity: 'base' })
  );
}

/**
 * Libera espaço no localStorage removendo apenas caches descartáveis
 * (snapshots offline já salvos no Supabase, timestamps de YouTube e cache de estilo de banca).
 * Nunca apaga dados criados pelo usuário.
 */
export function evictDisposableLocalStorageCaches(): number {
  if (typeof window === 'undefined') return 0;
  let removed = 0;
  try {
    const disposablePrefixes = [
      'sf_offline_snapshot_v1_',
      'sf_yt_time_',
      'sf_board_style_',
      'sf_board_profile_',
    ];
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && disposablePrefixes.some((p) => k.startsWith(p))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      try {
        localStorage.removeItem(k);
        removed++;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return removed;
}

export function readLocalDictionary(profileId: string): SyncedDictEntry[] {
  if (!profileId) return [];
  const mem = memoryDictByProfile.get(profileId);
  try {
    const raw = localStorage.getItem(`sf_dictionary_${profileId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      const cleaned = sortDictEntries<SyncedDictEntry>(parsed);
      if (mem && mem.length > cleaned.length) {
        return mem;
      }
      memoryDictByProfile.set(profileId, cleaned);
      return cleaned;
    }
  } catch {
    // JSON corrompido ou storage bloqueado — usa fallback em memória
  }
  return mem ? [...mem] : [];
}

/**
 * Salva o dicionário em memória, tenta persistir no localStorage
 * (liberando caches descartáveis se atingir a cota de 5MB) e dispara o evento de atualização.
 * Retorna true se persistiu no localStorage, false se ficou apenas em memória.
 */
export function writeLocalDictionary(profileId: string, entries: SyncedDictEntry[]): boolean {
  if (!profileId) return false;
  const sorted = sortDictEntries(entries);
  memoryDictByProfile.set(profileId, sorted);

  let savedToLocal = false;
  const payload = JSON.stringify(sorted);
  const key = `sf_dictionary_${profileId}`;

  try {
    localStorage.setItem(key, payload);
    savedToLocal = true;
  } catch {
    // Provável QuotaExceededError: limpa caches descartáveis e tenta de novo
    evictDisposableLocalStorageCaches();
    try {
      localStorage.setItem(key, payload);
      savedToLocal = true;
    } catch {
      savedToLocal = false;
    }
  }

  notifyDictionaryUpdated();
  return savedToLocal;
}

export function mergeDictionaryLists(
  localList: SyncedDictEntry[],
  cloudList: SyncedDictEntry[]
): { merged: SyncedDictEntry[]; localHadExtra: boolean } {
  const byKey = new Map<string, SyncedDictEntry>();
  const keyOf = (e: SyncedDictEntry) =>
    String(e.word || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim() || e.id;

  sanitizeDictEntries<SyncedDictEntry>(cloudList).forEach((e) => {
    byKey.set(keyOf(e), e);
  });

  let localHadExtra = false;
  sanitizeDictEntries<SyncedDictEntry>(localList).forEach((e) => {
    const k = keyOf(e);
    if (!byKey.has(k)) {
      byKey.set(k, e);
      localHadExtra = true;
    }
  });

  return {
    merged: sortDictEntries(Array.from(byKey.values())),
    localHadExtra,
  };
}

export async function syncDictionaryToCloud(
  userId: string,
  profileId: string,
  entries: SyncedDictEntry[]
): Promise<boolean> {
  if (!userId || !profileId) return false;
  try {
    const supabase = createClient();
    const payload = JSON.stringify(sortDictEntries(entries));
    const { data: existing, error: selErr } = await supabase
      .from('ai_reports')
      .select('id')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .eq('period_type', '__SYNC_DICT__')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (selErr) return false;

    if (existing?.id) {
      const { error: updErr } = await supabase
        .from('ai_reports')
        .update({ content_markdown: payload })
        .eq('id', existing.id);
      return !updErr;
    } else {
      const { error: insErr } = await supabase.from('ai_reports').insert({
        user_id: userId,
        profile_id: profileId,
        period_type: '__SYNC_DICT__',
        period_label: 'Sincronização Dicionário',
        content_markdown: payload,
      });
      return !insErr;
    }
  } catch {
    return false;
  }
}
