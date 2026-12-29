'use client';

import { createClient } from '@/lib/supabase/client';

export const CLOUD_SYNC_EVENT = 'studyflow:cloud-sync';

export type CloudSyncScope =
  | 'notes'
  | 'questions'
  | 'lei-seca'
  | 'agenda'
  | 'simulados-gen'
  | 'standby'
  | 'jurisprudencia'
  | 'redacoes'
  | 'cycle-reset';

export function dispatchCloudSync(scope: CloudSyncScope) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT, { detail: { scope, key: scope } }));
}

const syncRowCache = new Map<string, string>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingFns = new Map<string, () => Promise<void>>();

if (typeof window !== 'undefined') {
  const flushAllPending = () => {
    debounceTimers.forEach((timer, key) => {
      clearTimeout(timer);
      debounceTimers.delete(key);
      const fn = pendingFns.get(key);
      pendingFns.delete(key);
      if (fn) void fn();
    });
  };
  window.addEventListener('pagehide', flushAllPending);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAllPending();
  });
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, val: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore quota errors
  }
}

export function trackDeletedIds(scope: CloudSyncScope, profileId: string, ids: string[]) {
  if (!ids.length) return;
  const k = `sf_sync_deleted_${scope}_${profileId}`;
  const prev = safeReadJson<string[]>(k, []);
  const next = Array.from(new Set([...ids, ...prev])).slice(0, 500);
  safeWriteJson(k, next);
}

function getDeletedIds(scope: CloudSyncScope, profileId: string): string[] {
  return safeReadJson<string[]>(`sf_sync_deleted_${scope}_${profileId}`, []);
}

async function upsertSyncRow(
  userId: string,
  profileId: string,
  periodType: string,
  label: string,
  payload: unknown
) {
  if (!userId || !profileId) return;
  try {
    const supabase = createClient();
    const cacheKey = `${profileId}:${periodType}`;
    const content = JSON.stringify(payload);
    const cachedId = syncRowCache.get(cacheKey);
    if (cachedId) {
      const { error } = await supabase
        .from('ai_reports')
        .update({ content_markdown: content })
        .eq('id', cachedId);
      if (!error) return;
    }

    const { data: existing } = await supabase
      .from('ai_reports')
      .select('id')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .eq('period_type', periodType)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      syncRowCache.set(cacheKey, existing.id);
      await supabase
        .from('ai_reports')
        .update({ content_markdown: content })
        .eq('id', existing.id);
    } else {
      const { data: inserted } = await supabase
        .from('ai_reports')
        .insert({
          user_id: userId,
          profile_id: profileId,
          period_type: periodType,
          period_label: label,
          content_markdown: content,
        })
        .select('id')
        .single();
      if (inserted?.id) syncRowCache.set(cacheKey, inserted.id);
    }
  } catch {
    // silencioso se offline
  }
}

function schedulePush(key: string, fn: () => Promise<void>, delayMs = 450) {
  const prev = debounceTimers.get(key);
  if (prev) clearTimeout(prev);
  pendingFns.set(key, fn);
  const t = setTimeout(() => {
    debounceTimers.delete(key);
    pendingFns.delete(key);
    void fn();
  }, delayMs);
  debounceTimers.set(key, t);
}

// ---------------------------------------------------------------------------
// 1. TEXTOS / ANOTAÇÕES DOS TÓPICOS + DIFICULDADE
// ---------------------------------------------------------------------------
interface SyncTopicNoteItem {
  id?: string;
  title?: string;
  rawText?: string;
  formatted?: unknown;
}

interface SyncTopicNoteRecord {
  rawText?: string;
  formatted?: unknown;
  items?: SyncTopicNoteItem[];
  updatedAt?: string;
}

function getRecordContentSize(rec?: SyncTopicNoteRecord): number {
  if (!rec) return 0;
  try {
    return JSON.stringify({
      rawText: rec.rawText || '',
      formatted: rec.formatted || null,
      items: rec.items || [],
    }).length;
  } catch {
    return 0;
  }
}

export function pushTopicNotesToCloud(
  userId: string,
  profileId: string,
  notesOverride?: Record<string, unknown>
) {
  if (!userId || !profileId) return;
  schedulePush(`notes:${profileId}`, async () => {
    const notes =
      notesOverride ??
      safeReadJson<Record<string, unknown>>(`sf_topic_notes_${profileId}`, {});
    const difficulty = safeReadJson<Record<string, unknown>>(
      `sf_topic_difficulty_${profileId}`,
      {}
    );
    await upsertSyncRow(userId, profileId, '__SYNC_NOTES__', 'Sincronização Textos', {
      notes,
      difficulty,
      updatedAt: Date.now(),
    });
  });
}

export function mergeTopicNotesFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localNotes = safeReadJson<Record<string, SyncTopicNoteRecord>>(
    `sf_topic_notes_${profileId}`,
    {}
  );
  const localDiff = safeReadJson<Record<string, unknown>>(
    `sf_topic_difficulty_${profileId}`,
    {}
  );

  let cloudNotes: Record<string, SyncTopicNoteRecord> = {};
  let cloudDiff: Record<string, unknown> = {};
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        cloudNotes = parsed.notes || {};
        cloudDiff = parsed.difficulty || {};
      }
    } catch {
      // ignore
    }
  }

  const mergedNotes: Record<string, SyncTopicNoteRecord> = { ...cloudNotes };
  let localHadExtra = false;

  for (const [topicId, loc] of Object.entries(localNotes)) {
    const cld = cloudNotes[topicId];
    if (!cld) {
      mergedNotes[topicId] = loc;
      localHadExtra = true;
    } else {
      const locTs = loc?.updatedAt ? Date.parse(loc.updatedAt) || 0 : 0;
      const cldTs = cld?.updatedAt ? Date.parse(cld.updatedAt) || 0 : 0;
      if (locTs > cldTs) {
        mergedNotes[topicId] = loc;
        localHadExtra = true;
      } else if (locTs === 0 && cldTs === 0) {
        // Registros antigos sem updatedAt: mescla abas de texto por ID e preserva o mais completo
        const locItems = Array.isArray(loc.items) ? loc.items : [];
        const cldItems = Array.isArray(cld.items) ? cld.items : [];
        if (locItems.length > 0 || cldItems.length > 0) {
          const itemMap = new Map<string, SyncTopicNoteItem>();
          cldItems.forEach((it, idx) => {
            itemMap.set(it.id || `cld-${idx}`, it);
          });
          let addedOrLarger = false;
          locItems.forEach((it, idx) => {
            const key = it.id || `loc-${idx}`;
            const prev = itemMap.get(key);
            if (!prev) {
              itemMap.set(key, it);
              addedOrLarger = true;
            } else {
              const prevLen = (prev.rawText || '').length + JSON.stringify(prev.formatted || '').length;
              const curLen = (it.rawText || '').length + JSON.stringify(it.formatted || '').length;
              if (curLen > prevLen) {
                itemMap.set(key, it);
                addedOrLarger = true;
              }
            }
          });
          if (addedOrLarger) {
            mergedNotes[topicId] = {
              ...cld,
              ...loc,
              items: Array.from(itemMap.values()),
              updatedAt: new Date().toISOString(),
            };
            localHadExtra = true;
          }
        } else if (getRecordContentSize(loc) > getRecordContentSize(cld)) {
          mergedNotes[topicId] = { ...loc, updatedAt: new Date().toISOString() };
          localHadExtra = true;
        }
      }
    }
  }

  const mergedDiff = { ...cloudDiff, ...localDiff };
  for (const k of Object.keys(localDiff)) {
    if (!(k in cloudDiff)) localHadExtra = true;
  }

  if (Object.keys(mergedNotes).length > 0) {
    safeWriteJson(`sf_topic_notes_${profileId}`, mergedNotes);
  }
  if (Object.keys(mergedDiff).length > 0) {
    safeWriteJson(`sf_topic_difficulty_${profileId}`, mergedDiff);
  }

  if (localHadExtra && userId) {
    pushTopicNotesToCloud(userId, profileId);
  }
  dispatchCloudSync('notes');
}

// ---------------------------------------------------------------------------
// 2. QUESTÕES (BANCO + RESOLVIDAS)
// ---------------------------------------------------------------------------
export function pushQuestionsToCloud(
  userId: string,
  profileId: string,
  newlyDeletedIds: string[] = []
) {
  if (!userId || !profileId) return;
  if (newlyDeletedIds.length) trackDeletedIds('questions', profileId, newlyDeletedIds);
  schedulePush(`questions:${profileId}`, async () => {
    const questions = safeReadJson<Array<{ id: string }>>(
      `sf_question_bank_${profileId}`,
      []
    );
    const solved = safeReadJson<Record<string, unknown>>(
      `sf_question_solved_${profileId}`,
      {}
    );
    const deletedIds = getDeletedIds('questions', profileId);
    await upsertSyncRow(userId, profileId, '__SYNC_QUESTIONS__', 'Sincronização Questões', {
      questions,
      solved,
      deletedIds,
      updatedAt: Date.now(),
    });
  });
}

export function mergeQuestionsFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localQ = safeReadJson<Array<{ id: string; created_at?: string }>>(
    `sf_question_bank_${profileId}`,
    []
  );
  const localSolved = safeReadJson<Record<string, { answeredAt?: string }>>(
    `sf_question_solved_${profileId}`,
    {}
  );
  const localDel = getDeletedIds('questions', profileId);

  let cloudQ: Array<{ id: string; created_at?: string }> = [];
  let cloudSolved: Record<string, { answeredAt?: string }> = {};
  let cloudDel: string[] = [];

  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.questions)) cloudQ = parsed.questions;
        if (parsed.solved && typeof parsed.solved === 'object') cloudSolved = parsed.solved;
        if (Array.isArray(parsed.deletedIds)) cloudDel = parsed.deletedIds;
      }
    } catch {
      // ignore
    }
  }

  const deletedSet = new Set([...localDel, ...cloudDel]);
  const byId = new Map<string, { id: string; created_at?: string }>();
  for (const q of cloudQ) {
    if (q?.id && !deletedSet.has(q.id)) byId.set(q.id, q);
  }
  let localHadExtra = false;
  for (const q of localQ) {
    if (q?.id && !deletedSet.has(q.id) && !byId.has(q.id)) {
      byId.set(q.id, q);
      localHadExtra = true;
    }
  }

  const mergedQ = Array.from(byId.values());
  const mergedSolved: Record<string, unknown> = { ...cloudSolved };
  for (const [qid, s] of Object.entries(localSolved)) {
    if (deletedSet.has(qid)) continue;
    const cs = cloudSolved[qid];
    if (!cs) {
      mergedSolved[qid] = s;
      localHadExtra = true;
    } else {
      const lTs = s?.answeredAt ? Date.parse(s.answeredAt) || 0 : 0;
      const cTs = cs?.answeredAt ? Date.parse(cs.answeredAt) || 0 : 0;
      if (lTs > cTs) {
        mergedSolved[qid] = s;
        localHadExtra = true;
      }
    }
  }

  safeWriteJson(`sf_question_bank_${profileId}`, mergedQ);
  safeWriteJson(`sf_question_solved_${profileId}`, mergedSolved);
  safeWriteJson(`sf_sync_deleted_questions_${profileId}`, Array.from(deletedSet).slice(0, 500));

  if ((localHadExtra || localDel.length > cloudDel.length) && userId) {
    pushQuestionsToCloud(userId, profileId);
  }
  dispatchCloudSync('questions');
}

// ---------------------------------------------------------------------------
// 3. LEI SECA
// ---------------------------------------------------------------------------
export function pushLeiSecaToCloud(
  userId: string,
  profileId: string,
  newlyDeletedIds: string[] = []
) {
  if (!userId || !profileId) return;
  if (newlyDeletedIds.length) trackDeletedIds('lei-seca', profileId, newlyDeletedIds);
  schedulePush(`lei-seca:${profileId}`, async () => {
    const articles = safeReadJson<Array<{ id: string }>>(`sf_lei_seca_${profileId}`, []);
    const deletedIds = getDeletedIds('lei-seca', profileId);
    await upsertSyncRow(userId, profileId, '__SYNC_LEI_SECA__', 'Sincronização Lei Seca', {
      articles,
      deletedIds,
      updatedAt: Date.now(),
    });
  }, 900);
}

export function mergeLeiSecaFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localArts = safeReadJson<Array<{ id: string; updatedAt?: string }>>(
    `sf_lei_seca_${profileId}`,
    []
  );
  const localDel = getDeletedIds('lei-seca', profileId);

  let cloudArts: Array<{ id: string; updatedAt?: string }> = [];
  let cloudDel: string[] = [];
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.articles)) cloudArts = parsed.articles;
        if (Array.isArray(parsed.deletedIds)) cloudDel = parsed.deletedIds;
      }
    } catch {
      // ignore
    }
  }

  const deletedSet = new Set([...localDel, ...cloudDel]);
  const byId = new Map<string, { id: string; updatedAt?: string }>();
  for (const a of cloudArts) {
    if (a?.id && !deletedSet.has(a.id)) byId.set(a.id, a);
  }

  let localHadExtra = false;
  for (const a of localArts) {
    if (!a?.id || deletedSet.has(a.id)) continue;
    const existing = byId.get(a.id);
    if (!existing) {
      byId.set(a.id, a);
      localHadExtra = true;
    } else {
      const lTs = a.updatedAt ? Date.parse(a.updatedAt) || 0 : 0;
      const cTs = existing.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
      if (lTs > cTs) {
        byId.set(a.id, a);
        localHadExtra = true;
      }
    }
  }

  const merged = Array.from(byId.values());
  safeWriteJson(`sf_lei_seca_${profileId}`, merged);
  safeWriteJson(`sf_sync_deleted_lei-seca_${profileId}`, Array.from(deletedSet).slice(0, 500));

  if ((localHadExtra || localDel.length > cloudDel.length) && userId) {
    pushLeiSecaToCloud(userId, profileId);
  }
  dispatchCloudSync('lei-seca');
}

// ---------------------------------------------------------------------------
// 4. AGENDA (STORE + PREFERÊNCIAS)
// ---------------------------------------------------------------------------
export function pushAgendaToCloud(userId: string, profileId: string) {
  if (!userId || !profileId) return;
  schedulePush(`agenda:${profileId}`, async () => {
    const store = safeReadJson<Record<string, unknown> | null>(
      `sf_agenda_plans_v2_${profileId}`,
      null
    );
    const prefs = safeReadJson<Record<string, unknown>>(`sf_agenda_prefs_${profileId}`, {});
    const ts = Date.now();
    if (store) {
      safeWriteJson(`sf_agenda_plans_v2_${profileId}`, { ...store, _updatedAt: ts });
    }
    await upsertSyncRow(userId, profileId, '__SYNC_AGENDA__', 'Sincronização Agenda', {
      store: store ? { ...store, _updatedAt: ts } : null,
      prefs,
      updatedAt: ts,
    });
  });
}

export function mergeAgendaFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localStore = safeReadJson<Record<string, unknown> & { _updatedAt?: number } | null>(
    `sf_agenda_plans_v2_${profileId}`,
    null
  );
  const localPrefs = safeReadJson<Record<string, unknown>>(
    `sf_agenda_prefs_${profileId}`,
    {}
  );

  let cloudStore: (Record<string, unknown> & { _updatedAt?: number }) | null = null;
  let cloudPrefs: Record<string, unknown> = {};
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        if (parsed.store && typeof parsed.store === 'object') cloudStore = parsed.store;
        if (parsed.prefs && typeof parsed.prefs === 'object') cloudPrefs = parsed.prefs;
      }
    } catch {
      // ignore
    }
  }

  let localHadExtra = false;
  let chosenStore = cloudStore || localStore;
  if (localStore && cloudStore) {
    const lTs = Number(localStore._updatedAt || 0);
    const cTs = Number(cloudStore._updatedAt || 0);
    if (lTs > cTs) {
      chosenStore = localStore;
      localHadExtra = true;
    }
  } else if (localStore && !cloudStore) {
    chosenStore = localStore;
    localHadExtra = true;
  }

  const mergedPrefs = { ...cloudPrefs, ...localPrefs };
  if (Object.keys(localPrefs).some((k) => !(k in cloudPrefs))) localHadExtra = true;

  if (chosenStore) safeWriteJson(`sf_agenda_plans_v2_${profileId}`, chosenStore);
  if (Object.keys(mergedPrefs).length > 0) safeWriteJson(`sf_agenda_prefs_${profileId}`, mergedPrefs);

  if (localHadExtra && userId) {
    pushAgendaToCloud(userId, profileId);
  }
  dispatchCloudSync('agenda');
}

// ---------------------------------------------------------------------------
// 5. SIMULADOS GERADOS
// ---------------------------------------------------------------------------
export function pushGeneratedSimuladosToCloud(
  userId: string,
  profileId: string,
  newlyDeletedIds: string[] = []
) {
  if (!userId || !profileId) return;
  if (newlyDeletedIds.length) trackDeletedIds('simulados-gen', profileId, newlyDeletedIds);
  schedulePush(`simulados-gen:${profileId}`, async () => {
    const items = safeReadJson<Array<{ id: string }>>(
      `sf_generated_simulados_${profileId}`,
      []
    );
    const deletedIds = getDeletedIds('simulados-gen', profileId);
    await upsertSyncRow(
      userId,
      profileId,
      '__SYNC_SIMULADOS_GEN__',
      'Sincronização Simulados Gerados',
      { items, deletedIds, updatedAt: Date.now() }
    );
  });
}

export function mergeGeneratedSimuladosFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localItems = safeReadJson<Array<{ id: string }>>(
    `sf_generated_simulados_${profileId}`,
    []
  );
  const localDel = getDeletedIds('simulados-gen', profileId);

  let cloudItems: Array<{ id: string }> = [];
  let cloudDel: string[] = [];
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.items)) cloudItems = parsed.items;
        if (Array.isArray(parsed.deletedIds)) cloudDel = parsed.deletedIds;
      }
    } catch {
      // ignore
    }
  }

  const deletedSet = new Set([...localDel, ...cloudDel]);
  const byId = new Map<string, { id: string }>();
  for (const it of cloudItems) {
    if (it?.id && !deletedSet.has(it.id)) byId.set(it.id, it);
  }
  let localHadExtra = false;
  for (const it of localItems) {
    if (it?.id && !deletedSet.has(it.id) && !byId.has(it.id)) {
      byId.set(it.id, it);
      localHadExtra = true;
    }
  }

  safeWriteJson(`sf_generated_simulados_${profileId}`, Array.from(byId.values()));
  safeWriteJson(`sf_sync_deleted_simulados-gen_${profileId}`, Array.from(deletedSet).slice(0, 500));

  if ((localHadExtra || localDel.length > cloudDel.length) && userId) {
    pushGeneratedSimuladosToCloud(userId, profileId);
  }
  dispatchCloudSync('simulados-gen');
}

// ---------------------------------------------------------------------------
// 6. MATÉRIAS EM STANDBY (PÓS-EDITAL)
// ---------------------------------------------------------------------------
interface StandbySyncData {
  ids: string[];
  updatedAt: number;
}

export function readStandbySubjectIds(profileId: string): string[] {
  const data = safeReadJson<StandbySyncData | string[]>(
    `sf_standby_subjects_${profileId}`,
    { ids: [], updatedAt: 0 }
  );
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.ids) ? data.ids : [];
}

export function writeStandbySubjectIds(
  profileId: string,
  ids: string[],
  updatedAt = Date.now()
) {
  const clean = Array.from(new Set(ids.filter(Boolean)));
  safeWriteJson(`sf_standby_subjects_${profileId}`, { ids: clean, updatedAt });
}

export function pushStandbySubjectsToCloud(userId: string, profileId: string) {
  if (!userId || !profileId) return;
  schedulePush(`standby:${profileId}`, async () => {
    const raw = safeReadJson<StandbySyncData | string[]>(
      `sf_standby_subjects_${profileId}`,
      { ids: [], updatedAt: Date.now() }
    );
    const payload: StandbySyncData = Array.isArray(raw)
      ? { ids: raw, updatedAt: Date.now() }
      : {
          ids: Array.isArray(raw?.ids) ? raw.ids : [],
          updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
        };
    await upsertSyncRow(
      userId,
      profileId,
      '__SYNC_STANDBY__',
      'Sincronização Matérias em Standby',
      payload
    );
  }, 300);
}

export function mergeStandbySubjectsFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
): string[] {
  const localRaw = safeReadJson<StandbySyncData | string[]>(
    `sf_standby_subjects_${profileId}`,
    { ids: [], updatedAt: 0 }
  );
  const local: StandbySyncData = Array.isArray(localRaw)
    ? { ids: localRaw, updatedAt: 0 }
    : {
        ids: Array.isArray(localRaw?.ids) ? localRaw.ids : [],
        updatedAt: typeof localRaw?.updatedAt === 'number' ? localRaw.updatedAt : 0,
      };

  let cloud: StandbySyncData = { ids: [], updatedAt: 0 };
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.ids)) {
        cloud = {
          ids: parsed.ids.filter((x: unknown) => typeof x === 'string'),
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 1,
        };
      }
    } catch {
      // ignore
    }
  }

  let chosen = local;
  if (cloud.updatedAt > local.updatedAt) {
    chosen = cloud;
    writeStandbySubjectIds(profileId, chosen.ids, chosen.updatedAt);
  } else if (local.updatedAt > cloud.updatedAt && userId) {
    pushStandbySubjectsToCloud(userId, profileId);
  }
  dispatchCloudSync('standby');
  return chosen.ids;
}

// ---------------------------------------------------------------------------
// 7. JURISPRUDÊNCIA (Súmulas, OJs, Teses, Informativos)
// ---------------------------------------------------------------------------
export function pushJurisprudenciaToCloud(userId: string, profileId: string) {
  if (!userId || !profileId) return;
  schedulePush(`juris:${profileId}`, async () => {
    const items = safeReadJson<Array<{ id: string; updatedAt?: string }>>(
      `sf_jurisprudencia_${profileId}`,
      []
    );
    const deletedIds = getDeletedIds('jurisprudencia', profileId);
    await upsertSyncRow(
      userId,
      profileId,
      '__SYNC_JURISPRUDENCIA__',
      'Sincronização Jurisprudência',
      { items, deletedIds, updatedAt: Date.now() }
    );
  });
}

export function mergeJurisprudenciaFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localItems = safeReadJson<Array<{ id: string; updatedAt?: string }>>(
    `sf_jurisprudencia_${profileId}`,
    []
  );
  const localDel = getDeletedIds('jurisprudencia', profileId);

  let cloudItems: Array<{ id: string; updatedAt?: string }> = [];
  let cloudDel: string[] = [];
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.items)) cloudItems = parsed.items;
        if (Array.isArray(parsed.deletedIds)) cloudDel = parsed.deletedIds;
      }
    } catch {
      // ignore
    }
  }

  const deletedSet = new Set([...localDel, ...cloudDel]);
  const byId = new Map<string, { id: string; updatedAt?: string }>();
  for (const it of cloudItems) {
    if (it?.id && !deletedSet.has(it.id)) byId.set(it.id, it);
  }
  let localHadNewer = false;
  for (const it of localItems) {
    if (!it?.id || deletedSet.has(it.id)) continue;
    const prev = byId.get(it.id);
    if (!prev || (it.updatedAt || '') > (prev.updatedAt || '')) {
      byId.set(it.id, it);
      localHadNewer = true;
    }
  }

  safeWriteJson(`sf_jurisprudencia_${profileId}`, Array.from(byId.values()));
  safeWriteJson(`sf_sync_deleted_jurisprudencia_${profileId}`, Array.from(deletedSet).slice(0, 500));

  if ((localHadNewer || localDel.length > cloudDel.length) && userId) {
    pushJurisprudenciaToCloud(userId, profileId);
  }
  dispatchCloudSync('jurisprudencia');
}

// ---------------------------------------------------------------------------
// 8. REDAÇÕES E VÍNCULOS COM SIMULADOS
// ---------------------------------------------------------------------------
export function pushRedacoesToCloud(
  userId: string,
  profileId: string,
  newlyDeletedIds: string[] = []
) {
  if (!userId || !profileId) return;
  if (newlyDeletedIds.length) trackDeletedIds('redacoes', profileId, newlyDeletedIds);
  schedulePush(`redacoes:${profileId}`, async () => {
    const items = safeReadJson<Array<{ id: string; updatedAt?: string }>>(
      `sf_redacoes_${profileId}`,
      []
    );
    const links = safeReadJson<Array<{ simuladoId: string; updatedAt?: string }>>(
      `sf_simulado_redacao_links_${profileId}`,
      []
    );
    const deletedIds = getDeletedIds('redacoes', profileId);
    await upsertSyncRow(
      userId,
      profileId,
      '__SYNC_REDACOES__',
      'Sincronização Redações',
      { items, links, deletedIds, updatedAt: Date.now() }
    );
  });
}

export function mergeRedacoesFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const localItems = safeReadJson<Array<{ id: string; updatedAt?: string }>>(
    `sf_redacoes_${profileId}`,
    []
  );
  const localLinks = safeReadJson<Array<{ simuladoId: string; updatedAt?: string }>>(
    `sf_simulado_redacao_links_${profileId}`,
    []
  );
  const localDel = getDeletedIds('redacoes', profileId);

  let cloudItems: Array<{ id: string; updatedAt?: string }> = [];
  let cloudLinks: Array<{ simuladoId: string; updatedAt?: string }> = [];
  let cloudDel: string[] = [];
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.items)) cloudItems = parsed.items;
        if (Array.isArray(parsed.links)) cloudLinks = parsed.links;
        if (Array.isArray(parsed.deletedIds)) cloudDel = parsed.deletedIds;
      }
    } catch {
      // ignore
    }
  }

  const deletedSet = new Set([...localDel, ...cloudDel]);
  const byId = new Map<string, { id: string; updatedAt?: string }>();
  for (const it of cloudItems) {
    if (it?.id && !deletedSet.has(it.id)) byId.set(it.id, it);
  }
  let localHadNewer = false;
  for (const it of localItems) {
    if (!it?.id || deletedSet.has(it.id)) continue;
    const prev = byId.get(it.id);
    if (!prev || (it.updatedAt || '') > (prev.updatedAt || '')) {
      byId.set(it.id, it);
      localHadNewer = true;
    }
  }

  const linkMap = new Map<string, { simuladoId: string; updatedAt?: string }>();
  for (const lk of cloudLinks) {
    if (lk?.simuladoId) linkMap.set(lk.simuladoId, lk);
  }
  for (const lk of localLinks) {
    if (!lk?.simuladoId) continue;
    const prev = linkMap.get(lk.simuladoId);
    if (!prev || (lk.updatedAt || '') > (prev.updatedAt || '')) {
      linkMap.set(lk.simuladoId, lk);
      localHadNewer = true;
    }
  }

  safeWriteJson(`sf_redacoes_${profileId}`, Array.from(byId.values()));
  safeWriteJson(`sf_simulado_redacao_links_${profileId}`, Array.from(linkMap.values()));
  safeWriteJson(`sf_sync_deleted_redacoes_${profileId}`, Array.from(deletedSet).slice(0, 500));

  if ((localHadNewer || localDel.length > cloudDel.length) && userId) {
    pushRedacoesToCloud(userId, profileId);
  }
  dispatchCloudSync('redacoes');
}

// ---------------------------------------------------------------------------
// 9. CICLO DE ESTUDOS (Marco de Reinício e Número do Ciclo)
// ---------------------------------------------------------------------------
interface CycleResetCloudPayload {
  resetAt: string | null;
  cycleNumber: number;
  updatedAt: number;
}

export function pushCycleResetToCloud(userId: string, profileId: string) {
  if (!userId || !profileId) return;
  schedulePush(`cycle-reset:${profileId}`, async () => {
    const raw = safeReadJson<{ resetAt?: string | null; cycleNumber?: number; updatedAt?: number } | null>(
      `sf_cycle_reset_${profileId}`,
      null
    );
    const payload: CycleResetCloudPayload = {
      resetAt: raw?.resetAt || null,
      cycleNumber: raw?.cycleNumber || 1,
      updatedAt: raw?.updatedAt || Date.now(),
    };
    await upsertSyncRow(
      userId,
      profileId,
      '__SYNC_CYCLE_RESET__',
      'Sincronização Ciclo de Estudos',
      payload
    );
  });
}

export function mergeCycleResetFromCloud(
  userId: string,
  profileId: string,
  cloudContent: string | null | undefined
) {
  const local = safeReadJson<{ resetAt?: string | null; cycleNumber?: number; updatedAt?: number } | null>(
    `sf_cycle_reset_${profileId}`,
    null
  );
  let cloud: CycleResetCloudPayload | null = null;
  if (cloudContent) {
    try {
      const parsed = JSON.parse(cloudContent);
      if (parsed && typeof parsed === 'object') {
        cloud = {
          resetAt: typeof parsed.resetAt === 'string' ? parsed.resetAt : null,
          cycleNumber: Number(parsed.cycleNumber) || 1,
          updatedAt: Number(parsed.updatedAt) || 0,
        };
      }
    } catch {
      // ignore
    }
  }

  const localTs = local?.updatedAt || (local?.resetAt ? Date.parse(local.resetAt) || 0 : 0);
  const cloudTs = cloud?.updatedAt || (cloud?.resetAt ? Date.parse(cloud.resetAt) || 0 : 0);

  let winner: CycleResetCloudPayload | null = null;
  let shouldPush = false;

  if (cloud && (!local || cloudTs >= localTs)) {
    winner = cloud;
  } else if (local) {
    winner = {
      resetAt: local.resetAt || null,
      cycleNumber: Number(local.cycleNumber) || 1,
      updatedAt: localTs || Date.now(),
    };
    shouldPush = true;
  }

  if (winner) {
    if (winner.resetAt) {
      safeWriteJson(`sf_cycle_reset_${profileId}`, winner);
    } else if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`sf_cycle_reset_${profileId}`);
      } catch {
        // ignore
      }
    }
    if (shouldPush && userId) {
      pushCycleResetToCloud(userId, profileId);
    }
    dispatchCloudSync('cycle-reset');
  }
}
