'use client';

import { createClient } from '@/lib/supabase/client';
import {
  buildEnunciadoKey,
  type Enunciado,
  type EnunciadoAiSuggestion,
  type EnunciadoPrioridade,
  type EnunciadoStatus,
  type EnunciadoTipo,
  type Tribunal,
} from '@/lib/jurisprudenciaParser';
import type { HighlightTone } from '@/lib/leiSecaParser';

interface JurisprudenciaRow {
  id: string;
  user_id: string;
  profile_id: string;
  tribunal: string;
  tipo: string;
  numero: string;
  ementa: string | null;
  enunciado: string;
  status: string;
  data_status: string | null;
  historico_redacao: string | null;
  origem: string | null;
  tese: string | null;
  materia: string | null;
  assunto: string | null;
  tema: string | null;
  comentario: string | null;
  comentario_gerado_por_ia: boolean | null;
  anotacao_pessoal: string | null;
  prioridade: string | null;
  favorito: boolean | null;
  lido: boolean | null;
  releituras: number | null;
  grifos: Record<string, HighlightTone> | null;
  artigos_relacionados: string[] | null;
  sugestoes_ia: EnunciadoAiSuggestion | null;
  lei_seca_source_id: string | null;
  fonte: string | null;
  data_importacao: string | null;
  created_at: string;
  updated_at: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: string): boolean {
  return UUID_REGEX.test(v);
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
}

function rowToEnunciado(row: JurisprudenciaRow): Enunciado {
  const tribunal: Tribunal =
    row.tribunal === 'STF' || row.tribunal === 'STJ' || row.tribunal === 'TST'
      ? row.tribunal
      : 'TST';
  const status: EnunciadoStatus =
    row.status === 'cancelada' || row.status === 'alterada' ? row.status : 'vigente';
  const prioridade: EnunciadoPrioridade = row.prioridade === 'alta' ? 'alta' : 'normal';

  return {
    id: row.id,
    tribunal,
    tipo: row.tipo as EnunciadoTipo,
    numero: row.numero,
    ementa: row.ementa || undefined,
    texto: row.enunciado || '',
    origem: row.origem || undefined,
    tese: row.tese || undefined,
    materia: row.materia || '',
    assunto: row.assunto || undefined,
    tema: row.tema || undefined,
    comentario: row.comentario || undefined,
    comentario_gerado_por_ia: Boolean(row.comentario_gerado_por_ia),
    historico_redacao: row.historico_redacao || undefined,
    status,
    data_status: row.data_status || undefined,
    artigos_relacionados: Array.isArray(row.artigos_relacionados) ? row.artigos_relacionados : [],
    prioridade,
    favorito: Boolean(row.favorito),
    lido: Boolean(row.lido),
    releituras: Number(row.releituras || 0),
    grifos: row.grifos && typeof row.grifos === 'object' ? row.grifos : {},
    fonte: row.fonte || undefined,
    data_importacao: row.data_importacao || undefined,
    note: row.anotacao_pessoal || undefined,
    lei_seca_source_id: row.lei_seca_source_id || undefined,
    ai_suggestions: row.sugestoes_ia || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function loadJurisprudenciasFromSupabase(
  userId: string,
  profileId: string
): Promise<{ available: boolean; items: Enunciado[] }> {
  if (!userId || !profileId || !isUuid(profileId)) {
    return { available: false, items: [] };
  }
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('jurisprudencias')
      .select('*')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) return { available: false, items: [] };
      return { available: false, items: [] };
    }
    const rows = (data || []) as JurisprudenciaRow[];
    return { available: true, items: rows.map(rowToEnunciado) };
  } catch {
    return { available: false, items: [] };
  }
}

export async function upsertJurisprudenciaToSupabase(
  userId: string,
  profileId: string,
  item: Enunciado
): Promise<{ available: boolean; savedId?: string }> {
  if (!userId || !profileId || !isUuid(profileId)) return { available: false };
  try {
    const supabase = createClient();
    const keyTarget = buildEnunciadoKey(item.tribunal, item.tipo, item.numero);

    // Verifica se já existe registro idempotente por (user_id, profile_id, tribunal, tipo, numero)
    const { data: existingList, error: findErr } = await supabase
      .from('jurisprudencias')
      .select('id, tribunal, tipo, numero')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .eq('tribunal', item.tribunal)
      .eq('tipo', item.tipo);

    if (findErr) {
      if (isMissingTableError(findErr)) return { available: false };
      return { available: false };
    }

    const matched = (existingList || []).find(
      (r: { id: string; tribunal: string; tipo: string; numero: string }) =>
        buildEnunciadoKey(r.tribunal as Tribunal, r.tipo as EnunciadoTipo, r.numero) === keyTarget
    );

    const payload = {
      user_id: userId,
      profile_id: profileId,
      tribunal: item.tribunal,
      tipo: item.tipo,
      numero: item.numero.trim(),
      ementa: item.ementa || '',
      enunciado: item.texto,
      status: item.status,
      data_status: item.data_status || null,
      historico_redacao: item.historico_redacao || null,
      origem: item.origem || '',
      tese: item.tese || '',
      materia: item.materia || '',
      assunto: item.assunto || '',
      tema: item.tema || '',
      comentario: item.comentario || '',
      comentario_gerado_por_ia: Boolean(item.comentario_gerado_por_ia),
      anotacao_pessoal: item.note || '',
      prioridade: item.prioridade || 'normal',
      favorito: Boolean(item.favorito),
      lido: Boolean(item.lido),
      releituras: Number(item.releituras || 0),
      grifos: item.grifos || {},
      artigos_relacionados: item.artigos_relacionados || [],
      sugestoes_ia: item.ai_suggestions || null,
      lei_seca_source_id: item.lei_seca_source_id || null,
      fonte: item.fonte || '',
      data_importacao: item.data_importacao || null,
      updated_at: item.updatedAt || new Date().toISOString(),
    };

    let targetId: string | undefined = matched?.id || (isUuid(item.id) ? item.id : undefined);

    if (targetId) {
      const { error: updErr } = await supabase
        .from('jurisprudencias')
        .update(payload)
        .eq('id', targetId)
        .eq('user_id', userId);
      if (updErr) return { available: true };
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from('jurisprudencias')
        .insert({ ...payload, created_at: item.createdAt || new Date().toISOString() })
        .select('id')
        .single();
      if (insErr || !inserted?.id) return { available: true };
      targetId = String(inserted.id);
    }

    // Sincroniza tabela de vínculos jurisprudencia_artigos (idempotente)
    if (targetId && Array.isArray(item.artigos_relacionados)) {
      await supabase
        .from('jurisprudencia_artigos')
        .delete()
        .eq('jurisprudencia_id', targetId)
        .eq('user_id', userId);

      const cleanArts = Array.from(
        new Set(item.artigos_relacionados.map((a) => a.trim()).filter(Boolean))
      );
      if (cleanArts.length > 0) {
        const linkRows = cleanArts.map((label, idx) => ({
          user_id: userId,
          profile_id: profileId,
          jurisprudencia_id: targetId,
          lei_seca_article_id: item.linked_lei_seca_ids?.[idx] || null,
          lei_nome: label.split(/\s+/)[0] || '',
          artigo_label: label,
          confirmado: true,
        }));
        await supabase.from('jurisprudencia_artigos').insert(linkRows);
      }
    }

    return { available: true, savedId: targetId };
  } catch {
    return { available: false };
  }
}

export async function deleteJurisprudenciaFromSupabase(
  userId: string,
  profileId: string,
  item: Pick<Enunciado, 'id' | 'tribunal' | 'tipo' | 'numero'>
): Promise<void> {
  if (!userId || !profileId || !isUuid(profileId)) return;
  try {
    const supabase = createClient();
    if (isUuid(item.id)) {
      await supabase.from('jurisprudencias').delete().eq('id', item.id).eq('user_id', userId);
    } else {
      await supabase
        .from('jurisprudencias')
        .delete()
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .eq('tribunal', item.tribunal)
        .eq('tipo', item.tipo)
        .eq('numero', item.numero);
    }
  } catch {
    // silencioso
  }
}
