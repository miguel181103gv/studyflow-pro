'use client';

import { createClient } from '@/lib/supabase/client';

export interface PartialTopicEntry {
  stopPoint: string;
  updatedAt: string;
}

export type PartialTopicsMap = Record<string, PartialTopicEntry>;

function storageKey(profileId: string) {
  return `sf_partial_topics_${profileId}`;
}

export function readLocalPartialTopics(profileId: string): PartialTopicsMap {
  if (typeof window === 'undefined' || !profileId) return {};
  try {
    const raw = localStorage.getItem(storageKey(profileId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as PartialTopicsMap;
    }
  } catch {
    // ignore
  }
  return {};
}

export function writeLocalPartialTopics(profileId: string, data: PartialTopicsMap) {
  if (typeof window === 'undefined' || !profileId) return;
  try {
    localStorage.setItem(storageKey(profileId), JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function mergePartialTopicsFromCloud(
  userId: string,
  profileId: string,
  cloudRaw?: string | null
): PartialTopicsMap {
  const local = readLocalPartialTopics(profileId);
  let cloud: PartialTopicsMap = {};
  if (cloudRaw) {
    try {
      const parsed = JSON.parse(cloudRaw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        cloud = parsed as PartialTopicsMap;
      }
    } catch {
      // ignore
    }
  }

  // Se existe registro na nuvem, faz merge escolhendo o updatedAt mais recente por chave
  const merged: PartialTopicsMap = { ...cloud };
  let localHasNewer = false;
  for (const [k, v] of Object.entries(local)) {
    const c = merged[k];
    if (!c || (v.updatedAt && (!c.updatedAt || v.updatedAt > c.updatedAt))) {
      merged[k] = v;
      localHasNewer = true;
    }
  }

  writeLocalPartialTopics(profileId, merged);
  if (localHasNewer && userId && profileId) {
    void pushPartialTopicsToCloud(userId, profileId, merged);
  }
  return merged;
}

export async function pushPartialTopicsToCloud(
  userId: string,
  profileId: string,
  data: PartialTopicsMap
): Promise<void> {
  if (!userId || !profileId) return;
  try {
    const supabase = createClient();
    const serialized = JSON.stringify(data);
    const { data: existing } = await supabase
      .from('ai_reports')
      .select('id')
      .eq('profile_id', profileId)
      .eq('period_type', '__SYNC_PARTIAL_TOPICS__')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      await supabase
        .from('ai_reports')
        .update({ content_markdown: serialized })
        .eq('id', existing.id);
    } else {
      await supabase.from('ai_reports').insert({
        user_id: userId,
        profile_id: profileId,
        period_type: '__SYNC_PARTIAL_TOPICS__',
        period_label: 'partial_topics',
        content_markdown: serialized,
        metrics_snapshot: { count: Object.keys(data).length },
      });
    }
  } catch {
    // ignore
  }
}
