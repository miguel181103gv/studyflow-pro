const BOARD_STYLE_CACHE_KEY = 'sf_board_style_cache_v1';
const CACHE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 dias (o estilo da banca não muda)

interface CachedBoardEntry {
  examples: string;
  savedAt: number;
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

export async function getCachedBoardStyle(params: {
  board: string;
  profileName?: string;
  subjectName?: string;
  onSearching?: () => void;
}): Promise<string> {
  const cleanBoard = params.board.trim();
  if (!cleanBoard) return '';

  const key = cleanBoard.toLowerCase();
  const cache = readCache();
  const existing = cache[key];
  if (existing && Date.now() - existing.savedAt < CACHE_TTL_MS) {
    return existing.examples || '';
  }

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
      // Guarda no cache local para reutilizar em todas as próximas gerações sem pesquisar de novo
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
