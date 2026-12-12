import type { Turn, WorldGenreId, WorldLorebookEntry } from '../types/ark';

export interface ParsedLorebookImportResult {
  ok: boolean;
  entries: WorldLorebookEntry[];
  bookName?: string;
  skippedCount: number;
  error?: string;
}

export interface MatchedLorebookResult {
  matchedEntries: WorldLorebookEntry[];
  matchedKeywordsById: Record<string, string[]>;
}

const STRIP_META_FOR_SCAN_RE =
  /<(?:thinking|thought|reasoning|analysis|plan|outline|scratchpad|mvu_state|lk_choices|story_image_prompts|image_prompts)\b[^>]*>[\s\S]*?(?:<\/(?:thinking|thought|reasoning|analysis|plan|outline|scratchpad|mvu_state|lk_choices|story_image_prompts|image_prompts)\s*>|$)/gi;

export function parseKeywordsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw || '').split(/[,;\n]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function formatKeywordsInput(keywords: string[]): string {
  return (keywords || [])
    .map((k) => String(k || '').trim())
    .filter(Boolean)
    .join(', ');
}

function normalizeKeywordList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
      const s = String(item ?? '').trim();
      if (!s) continue;
      for (const sub of s.split(/[,;\n]+/)) {
        const clean = sub.trim();
        if (!clean) continue;
        const k = clean.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(clean);
      }
    }
    return out;
  }
  if (typeof raw === 'string') {
    return parseKeywordsInput(raw);
  }
  return [];
}

export function normalizeWorldLorebookEntries(
  raw: unknown,
): WorldLorebookEntry[] {
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  const out: WorldLorebookEntry[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const content = String(rec.content ?? '').trim();
    const name = String(rec.name ?? rec.comment ?? rec.title ?? '').trim();
    if (!content && !name) continue;

    let id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `lb_${now}_${i}`;
    if (seenIds.has(id)) {
      id = `${id}_${i}`;
    }
    seenIds.add(id);

    const keywords = normalizeKeywordList(rec.keywords ?? rec.key ?? rec.keys);
    const enabled =
      typeof rec.enabled === 'boolean'
        ? rec.enabled
        : typeof rec.disable === 'boolean'
          ? !rec.disable
          : true;
    const constant = Boolean(rec.constant);
    const orderVal =
      typeof rec.order === 'number' && Number.isFinite(rec.order)
        ? rec.order
        : typeof rec.insertion_order === 'number' &&
            Number.isFinite(rec.insertion_order)
          ? rec.insertion_order
          : undefined;
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
        ? rec.updatedAt
        : now;

    out.push({
      id,
      name: name || keywords[0] || `Mục #${out.length + 1}`,
      keywords,
      content,
      enabled,
      constant,
      ...(orderVal !== undefined ? { order: orderVal } : {}),
      updatedAt,
    });
  }

  return out;
}

function extractRawEntriesList(parsed: unknown): {
  rawItems: unknown[];
  bookName?: string;
} | null {
  if (Array.isArray(parsed)) {
    return { rawItems: parsed };
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const obj = parsed as Record<string, unknown>;

  // Character Card V2/V3 embedded character_book
  const nestedCharBook =
    (obj.character_book && typeof obj.character_book === 'object'
      ? (obj.character_book as Record<string, unknown>)
      : null) ||
    (obj.data &&
    typeof obj.data === 'object' &&
    (obj.data as Record<string, unknown>).character_book &&
    typeof (obj.data as Record<string, unknown>).character_book === 'object'
      ? ((obj.data as Record<string, unknown>).character_book as Record<
          string,
          unknown
        >)
      : null);

  const root = nestedCharBook || obj;
  const bookName =
    typeof root.name === 'string' && root.name.trim()
      ? root.name.trim()
      : typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : undefined;

  const entriesField = root.entries ?? root.lorebook ?? root.world_info;
  if (Array.isArray(entriesField)) {
    return { rawItems: entriesField, bookName };
  }
  if (entriesField && typeof entriesField === 'object') {
    const vals = Object.entries(entriesField as Record<string, unknown>)
      .sort(([aKey, aVal], [bKey, bVal]) => {
        const aUid =
          aVal && typeof aVal === 'object'
            ? Number((aVal as Record<string, unknown>).uid ?? aKey)
            : Number(aKey);
        const bUid =
          bVal && typeof bVal === 'object'
            ? Number((bVal as Record<string, unknown>).uid ?? bKey)
            : Number(bKey);
        if (Number.isFinite(aUid) && Number.isFinite(bUid)) {
          return aUid - bUid;
        }
        return aKey.localeCompare(bKey);
      })
      .map(([, val]) => val);
    return { rawItems: vals, bookName };
  }

  return null;
}

/**
 * Parses a SillyTavern World Info / Lorebook JSON file (object-keyed `entries`, array `entries`,
 * Character Card V2 `character_book`, or raw entry array).
 */
export function parseSillyTavernLorebookJson(
  rawJsonText: string,
): ParsedLorebookImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(rawJsonText || '').trim());
  } catch {
    return {
      ok: false,
      entries: [],
      skippedCount: 0,
      error: 'File JSON không hợp lệ hoặc bị lỗi cú pháp.',
    };
  }

  const extracted = extractRawEntriesList(parsed);
  if (!extracted) {
    return {
      ok: false,
      entries: [],
      skippedCount: 0,
      error:
        'Không tìm thấy trường `entries` đúng định dạng Lorebook / World Info của SillyTavern.',
    };
  }

  const now = Date.now();
  const entries: WorldLorebookEntry[] = [];
  let skippedCount = 0;

  extracted.rawItems.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      skippedCount += 1;
      return;
    }
    const rec = item as Record<string, unknown>;
    const content = String(rec.content ?? '').trim();
    const comment = String(
      rec.comment ?? rec.name ?? rec.title ?? '',
    ).trim();

    if (!content) {
      skippedCount += 1;
      return;
    }

    const primaryKeys = normalizeKeywordList(
      rec.key ?? rec.keys ?? rec.keywords,
    );
    const secondaryKeys = normalizeKeywordList(
      rec.keysecondary ?? rec.secondary_keys,
    );
    const mergedKeys = normalizeKeywordList([...primaryKeys, ...secondaryKeys]);

    const constant = Boolean(rec.constant);
    const enabled =
      typeof rec.disable === 'boolean'
        ? !rec.disable
        : typeof rec.disabled === 'boolean'
          ? !rec.disabled
          : typeof rec.enabled === 'boolean'
            ? rec.enabled
            : true;

    const orderRaw = rec.order ?? rec.insertion_order ?? rec.priority;
    const order =
      typeof orderRaw === 'number' && Number.isFinite(orderRaw)
        ? orderRaw
        : undefined;

    entries.push({
      id: `lb_st_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      name: comment || mergedKeys[0] || `Mục Lorebook #${entries.length + 1}`,
      keywords: mergedKeys,
      content,
      enabled,
      constant,
      ...(order !== undefined ? { order } : {}),
      updatedAt: now,
    });
  });

  if (entries.length === 0) {
    return {
      ok: false,
      entries: [],
      skippedCount,
      error: 'Không có mục Lorebook nào có nội dung hợp lệ để nhập.',
    };
  }

  return {
    ok: true,
    entries,
    bookName: extracted.bookName,
    skippedCount,
  };
}

/**
 * Serializes WorldLorebookEntry[] into standard SillyTavern World Info JSON format.
 */
export function buildSillyTavernLorebookPayload(
  entries: WorldLorebookEntry[],
  bookName?: string,
): Record<string, unknown> {
  const entriesMap: Record<string, Record<string, unknown>> = {};

  entries.forEach((entry, idx) => {
    const order =
      typeof entry.order === 'number' && Number.isFinite(entry.order)
        ? entry.order
        : 100 + idx;
    entriesMap[String(idx)] = {
      uid: idx,
      key: entry.keywords || [],
      keysecondary: [],
      comment: entry.name || `Entry ${idx + 1}`,
      content: entry.content || '',
      constant: Boolean(entry.constant),
      vectorized: false,
      selective: false,
      selectiveLogic: 0,
      addMemo: true,
      order,
      position: 0,
      disable: !entry.enabled,
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursion: false,
      probability: 100,
      useProbability: true,
      depth: 4,
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      caseSensitive: false,
      matchWholeWords: null,
      useGroupScoring: null,
      automationId: '',
      role: null,
      sticky: 0,
      cooldown: 0,
      delay: 0,
      displayIndex: idx,
    };
  });

  return {
    ...(bookName?.trim() ? { name: bookName.trim() } : {}),
    entries: entriesMap,
  };
}

export function downloadSillyTavernLorebookJson(
  entries: WorldLorebookEntry[],
  worldName?: string,
): void {
  const cleanTitle = (worldName || 'lorebook')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u1EF9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const filename = `${cleanTitle || 'lorebook'}-sillytavern-lorebook.json`;
  const payload = buildSillyTavernLorebookPayload(entries, worldName);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripMetaTagsForScan(text: string): string {
  return String(text || '')
    .replace(STRIP_META_FOR_SCAN_RE, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function doesKeywordMatchText(
  keyword: string,
  haystackRaw: string,
  haystackLower: string,
): boolean {
  const kw = keyword.trim();
  if (!kw) return false;

  // Support optional SillyTavern regex keyword syntax: /pattern/flags
  if (kw.length >= 3 && kw.startsWith('/')) {
    const lastSlash = kw.lastIndexOf('/');
    if (lastSlash > 1) {
      const pattern = kw.slice(1, lastSlash);
      const flagsRaw = kw.slice(lastSlash + 1);
      if (/^[gimsuy]*$/.test(flagsRaw)) {
        try {
          const flags = flagsRaw.includes('i') ? flagsRaw : `${flagsRaw}i`;
          const re = new RegExp(pattern, flags);
          return re.test(haystackRaw);
        } catch {
          // Fall back to literal match below
        }
      }
    }
  }

  const kwLower = kw.toLowerCase();
  // Short plain ASCII tokens (<= 3 chars, e.g. "AI", "MC", "HP", "K") use word boundary matching
  // to avoid false triggers inside unrelated words.
  if (kwLower.length <= 3 && /^[a-z0-9_]+$/i.test(kwLower)) {
    const boundaryRe = new RegExp(
      `(^|[^\\p{L}\\p{N}_])${escapeRegExp(kwLower)}($|[^\\p{L}\\p{N}_])`,
      'iu',
    );
    return boundaryRe.test(haystackRaw);
  }

  return haystackLower.includes(kwLower);
}

/**
 * Scans enabled Lorebook entries against the last `recentPages` story turns (default 3)
 * plus the current player input. Entries with `constant: true` are always activated.
 */
export function matchWorldLorebookEntries(options: {
  entries?: WorldLorebookEntry[] | null;
  turns?: Turn[] | null;
  turnIndex: number;
  currentUserInput?: string;
  openingScenario?: string;
  recentPages?: number;
}): MatchedLorebookResult {
  const {
    entries,
    turns = [],
    turnIndex,
    currentUserInput = '',
    openingScenario = '',
    recentPages = 3,
  } = options;

  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) {
    return { matchedEntries: [], matchedKeywordsById: {} };
  }

  const safeTurns = Array.isArray(turns) ? turns : [];
  const startIdx = Math.max(0, turnIndex - Math.max(1, recentPages));
  const recentSlice = safeTurns.slice(startIdx, Math.max(0, turnIndex));

  const scanParts: string[] = [];
  for (const t of recentSlice) {
    if (!t) continue;
    if (t.user) scanParts.push(stripMetaTagsForScan(t.user));
    if (t.assistant) scanParts.push(stripMetaTagsForScan(t.assistant));
  }

  const activeUserText =
    currentUserInput.trim() || safeTurns[turnIndex]?.user?.trim() || '';
  if (activeUserText) {
    scanParts.push(stripMetaTagsForScan(activeUserText));
  }

  if (turnIndex === 0 && openingScenario.trim()) {
    scanParts.push(stripMetaTagsForScan(openingScenario));
  }

  const haystackRaw = scanParts.filter(Boolean).join('\n');
  const haystackLower = haystackRaw.toLowerCase();

  const matchedEntries: WorldLorebookEntry[] = [];
  const matchedKeywordsById: Record<string, string[]> = {};

  const indexed = list.map((entry, idx) => ({ entry, idx }));
  indexed.sort((a, b) => {
    if (a.entry.constant !== b.entry.constant) {
      return a.entry.constant ? -1 : 1;
    }
    const orderA =
      typeof a.entry.order === 'number' ? a.entry.order : 1000 + a.idx;
    const orderB =
      typeof b.entry.order === 'number' ? b.entry.order : 1000 + b.idx;
    if (orderA !== orderB) return orderA - orderB;
    return a.idx - b.idx;
  });

  for (const { entry } of indexed) {
    if (!entry || !entry.enabled || !entry.content?.trim()) continue;

    if (entry.constant) {
      matchedEntries.push(entry);
      matchedKeywordsById[entry.id] = ['Luôn kích hoạt'];
      continue;
    }

    if (!haystackRaw || !Array.isArray(entry.keywords) || !entry.keywords.length) {
      continue;
    }

    const hits: string[] = [];
    for (const kw of entry.keywords) {
      if (doesKeywordMatchText(kw, haystackRaw, haystackLower)) {
        hits.push(kw);
      }
    }

    if (hits.length > 0) {
      matchedEntries.push(entry);
      matchedKeywordsById[entry.id] = hits;
    }
  }

  return { matchedEntries, matchedKeywordsById };
}

/**
 * Formats matched Lorebook entries into a concise `[Từ điển Thế giới (Lorebook)]` System Prompt block.
 */
export function buildLorebookSystemPromptBlock(
  matchedEntries: WorldLorebookEntry[],
): string {
  if (!Array.isArray(matchedEntries) || matchedEntries.length === 0) return '';

  const lines: string[] = [
    '[Từ điển Thế giới (Lorebook)]',
    'Các mục thiết lập thế giới dưới đây đã được kích hoạt theo ngữ cảnh hiện tại. Hãy bám sát chính xác các chi tiết, tên gọi và quy tắc này khi dẫn truyện:',
  ];

  for (const entry of matchedEntries) {
    const title = entry.name?.trim() || 'Mục thiết lập';
    const body = entry.content.trim();
    if (!body) continue;
    lines.push(`- ${title}:\n${body}`);
  }

  return lines.length > 2 ? lines.join('\n\n') : '';
}

/**
 * Collects ALL enabled Lorebook entries (constant entries first, then ordered keyword entries)
 * into a structured text block for the AI Worldbuilder ("AI dựng thế giới").
 */
export function buildLorebookWorldSetupBlock(
  entries?: WorldLorebookEntry[] | null,
  maxChars = 48_000,
): { text: string; includedCount: number } {
  const list = Array.isArray(entries) ? entries : [];
  const enabled = list
    .map((entry, idx) => ({ entry, idx }))
    .filter(
      ({ entry }) =>
        Boolean(entry) &&
        entry.enabled !== false &&
        Boolean(entry.content?.trim()),
    );

  if (enabled.length === 0) {
    return { text: '', includedCount: 0 };
  }

  enabled.sort((a, b) => {
    if (Boolean(a.entry.constant) !== Boolean(b.entry.constant)) {
      return a.entry.constant ? -1 : 1;
    }
    const orderA =
      typeof a.entry.order === 'number' ? a.entry.order : 1000 + a.idx;
    const orderB =
      typeof b.entry.order === 'number' ? b.entry.order : 1000 + b.idx;
    if (orderA !== orderB) return orderA - orderB;
    return a.idx - b.idx;
  });

  const blocks: string[] = [];
  let usedChars = 0;
  let includedCount = 0;

  for (const { entry } of enabled) {
    const title = entry.name?.trim() || 'Mục thiết lập';
    const tag = entry.constant
      ? '[Luôn kích hoạt]'
      : Array.isArray(entry.keywords) && entry.keywords.length > 0
        ? `[Từ khóa: ${entry.keywords.slice(0, 10).join(', ')}]`
        : '[Đang bật]';
    const body = entry.content.trim();
    const block = `### ${title} ${tag}\n${body}`;

    if (usedChars + block.length + 2 <= maxChars) {
      blocks.push(block);
      usedChars += block.length + 2;
      includedCount += 1;
    } else {
      const remaining = maxChars - usedChars - 40;
      if (remaining > 180) {
        blocks.push(`${block.slice(0, remaining).trim()}...`);
        includedCount += 1;
      }
      break;
    }
  }

  return {
    text: blocks.join('\n\n'),
    includedCount,
  };
}

const GENRE_BUILTIN_ID_PREFIXES: Partial<Record<WorldGenreId, readonly string[]>> = {
  one_piece: ['op_builtin_'],
  xianxia: ['tutien_builtin_'],
  pokemon: ['pokemon_builtin_'],
  hong_kong: ['hk_triad_builtin_'],
  esports: ['esports_builtin_'],
  court_intrigue: ['court_intrigue_builtin_'],
  dong_kinh: ['dong_kinh_builtin_'],
  hunter_jujutsu: ['hunter_jujutsu_builtin_'],
  showbiz: ['showbiz_builtin_'],
  football: ['football_builtin_'],
  apocalypse: ['builtin_apoc_'],
  xuanhuan: ['douluo_builtin_'],
  different_life: ['builtin_difflife_'],
  scifi: ['builtin_cyberpunk_'],
  webnovel: ['webnovel_builtin_'],
  eidolon_vrmmo: ['eidolon_vrmmo_builtin_'],
  kairo_studio: ['kairo_studio_builtin_'],
};

const ALL_BUILTIN_PREFIXES_WITH_GENRE: Array<{
  genre: WorldGenreId;
  prefix: string;
}> = Object.entries(GENRE_BUILTIN_ID_PREFIXES).flatMap(([g, prefixes]) =>
  (prefixes || []).map((prefix) => ({
    genre: g as WorldGenreId,
    prefix,
  })),
);

const MODERN_GENRE_IDS = new Set<string>([
  'showbiz',
  'football',
  'webnovel',
  'slice_of_life',
  'urban',
  'different_life',
  'esports',
  'scifi',
  'hong_kong',
  'hunter_jujutsu',
  'apocalypse',
  'pokemon',
  'eidolon_vrmmo',
  'kairo_studio',
]);

const HISTORICAL_LORE_LEAK_RE =
  /(?:phủ\s*khai\s*phong|cầu\s*kim\s*lương|biện\s*kinh|năm\s*tuyên\s*hòa|đông\s*kinh\s*mộng\s*hoa\s*lục|chợ\s*đêm\s*châu\s*kiều|chùa\s*đại\s*tương\s*quốc|cửu\s*âm\s*chân\s*kinh|ngọc\s*giản\s*tu\s*chân)/i;

/**
 * Strictly filters World Lorebook entries so only entries compatible with `genre` survive:
 * - Removes built-in lorebook entries belonging to any OTHER genre.
 * - Never auto-enables or injects unrelated built-in lorebooks.
 * - For modern genres, removes historical/cultivation entries leaked from ancient saves.
 */
export function filterWorldLorebookForGenre(
  entries?: WorldLorebookEntry[] | null,
  genre?: WorldGenreId | string | null,
): WorldLorebookEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const normalizedGenre = String(genre || '').trim().toLowerCase() as WorldGenreId | '';
  const isModern = Boolean(normalizedGenre && MODERN_GENRE_IDS.has(normalizedGenre));

  return entries.filter((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const id = String(entry.id || '').trim();
    const idLower = id.toLowerCase();

    for (const spec of ALL_BUILTIN_PREFIXES_WITH_GENRE) {
      if (idLower.startsWith(spec.prefix)) {
        if (!normalizedGenre || spec.genre !== normalizedGenre) {
          return false;
        }
      }
    }

    if (
      (/cuu_?am|nine_?yin/i.test(idLower) || /bát\s*mạch|võ\s*lâm/i.test(idLower)) &&
      normalizedGenre !== 'ancient'
    ) {
      return false;
    }

    if (isModern) {
      const combined = `${entry.name || ''} ${(entry.keywords || []).join(' ')} ${entry.content || ''}`;
      if (HISTORICAL_LORE_LEAK_RE.test(combined)) {
        return false;
      }
    }

    return true;
  });
}


