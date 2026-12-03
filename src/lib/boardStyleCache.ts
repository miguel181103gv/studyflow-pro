const BOARD_STYLE_CACHE_KEY = 'sf_board_style_cache_v1';
const BOARD_PROFILE_PREFIX = 'sf_board_profile_v1_';
const CACHE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 dias (o estilo da banca não muda)

interface CachedBoardEntry {
  examples: string;
  savedAt: number;
}

export interface SavedBoardProfile {
  board: string;
  styleText: string;
  updatedAt: number;
}

function readCache(): Record<string, CachedBoardEntry> {
  try {
    const raw = localStorage.getItem(BOARD_STYLE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCache(map: Record<string, CachedBoardEntry>) {
  try {
    localStorage.setItem(BOARD_STYLE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function getSavedBoardProfile(profileId?: string | null): SavedBoardProfile | null {
  if (!profileId) return null;
  try {
    const raw = localStorage.getItem(`${BOARD_PROFILE_PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedBoardProfile>;
    if (!parsed || typeof parsed !== 'object') return null;
    const board = String(parsed.board || '').trim();
    const styleText = String(parsed.styleText || '').trim();
    if (!board && !styleText) return null;
    return {
      board,
      styleText,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveBoardProfile(
  profileId: string,
  board: string,
  styleText: string
): SavedBoardProfile {
  const cleanBoard = board.trim();
  const cleanText = styleText.trim();
  const entry: SavedBoardProfile = {
    board: cleanBoard,
    styleText: cleanText,
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(`${BOARD_PROFILE_PREFIX}${profileId}`, JSON.stringify(entry));
    if (cleanBoard && cleanText) {
      const cache = readCache();
      cache[cleanBoard.toLowerCase()] = { examples: cleanText, savedAt: entry.updatedAt };
      writeCache(cache);
    }
  } catch {
    // ignore quota errors
  }
  return entry;
}

export function clearBoardProfile(profileId: string): void {
  try {
    const prev = getSavedBoardProfile(profileId);
    localStorage.removeItem(`${BOARD_PROFILE_PREFIX}${profileId}`);
    if (prev?.board) {
      const cache = readCache();
      delete cache[prev.board.toLowerCase()];
      writeCache(cache);
    }
  } catch {
    // ignore
  }
}

export async function getCachedBoardStyle(params: {
  board: string;
  profileId?: string | null;
  profileName?: string;
  subjectName?: string;
  onSearching?: () => void;
}): Promise<string> {
  const cleanBoard = params.board.trim();
  const key = cleanBoard.toLowerCase();

  // 1. Prioridade máxima: estilo configurado/colado pelo aluno nas Configurações deste perfil
  const savedProfile = getSavedBoardProfile(params.profileId);
  if (savedProfile?.styleText) {
    const savedBoardKey = savedProfile.board.trim().toLowerCase();
    if (!cleanBoard || !savedBoardKey || savedBoardKey === key) {
      return savedProfile.styleText;
    }
  }

  if (!cleanBoard) return '';

  // 2. Cache local salvo por banca (evita pesquisar repetidamente)
  const cache = readCache();
  const existing = cache[key];
  if (existing && Date.now() - existing.savedAt < CACHE_TTL_MS) {
    return existing.examples || '';
  }

  // 3. Fallback: pesquisa 1 única vez e guarda no cache
  params.onSearching?.();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'fetch_board_style',
          board: cleanBoard,
          profileName: params.profileName || '',
          subjectName: params.subjectName || '',
        }),
        signal: controller.signal,
      });
      const json = await res.json();
      const examples = res.ok && json.ok && json.data?.examples ? String(json.data.examples) : '';
      cache[key] = { examples, savedAt: Date.now() };
      writeCache(cache);
      return examples;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return '';
  }
}
