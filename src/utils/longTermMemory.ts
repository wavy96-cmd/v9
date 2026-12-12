import type {
  AutoMemoryBookEntry,
  CharacterStateSnapshot,
  CoreJournalState,
  DynamicNpcDossier,
  LongTermMemoryShard,
  LongTermShardImportance,
  MacroJournalEntry,
  MemoryArcStatus,
  MemoryEntry,
  MemoryEntryCategory,
  MemoryEntrySource,
  MemoryImportance,
  MemoryManagerConfig,
  MicroJournalEntry,
  NpcDossierSnapshot,
  Turn,
  WorkingScratchpadState,
  WorldGenreId,
  WorldInfo,
} from '../types/ark';
import {
  cleanAndDeduplicateCharacterStates,
  normalizeCharacterKey,
} from './characterUtils';

export const DEFAULT_MEMORY_ARC = 'Mạch truyện chính';
export const MAX_LONG_TERM_ENTRIES = 120;
export const MAX_PINNED_ENTRIES = 40;
export const MAX_CHARACTER_STATES = 36;
export const MAX_ROLLING_SUMMARY_CHARS = 6000;
export const MAX_ENTRY_TITLE_CHARS = 88;
export const MAX_ENTRY_CONTENT_CHARS = 360;
export const MAX_ENTITIES_PER_ENTRY = 6;
export const MAX_WITNESSES_PER_ENTRY = 12;
export const MAX_KEYWORDS_PER_ENTRY = 8;

export const MEMORY_CATEGORY_LABELS: Record<MemoryEntryCategory, string> = {
  event: 'Sự kiện',
  relationship: 'Quan hệ',
  promise: 'Lời hứa / Bí mật',
  timeline: 'Mốc thời gian',
  detail: 'Chi tiết cốt lõi',
};

const STOP_WORDS = new Set([
  'cua', 'nhung', 'trong', 'duoc', 'mot', 'nguoi', 'voi', 'nhung', 'rang',
  'dang', 'cung', 'van', 'nay', 'kia', 'han', 'nang', 'co', 'anh', 'toi',
  'ta', 'nguoi', 'chang', 'chi', 'vao', 'ra', 'len', 'xuong', 'tren', 'duoi',
  'giua', 'nhu', 'khi', 'luc', 'sau', 'truoc', 'da', 'se', 'bang', 'tu',
  'den', 've', 'lai', 'thi', 'ma', 'boi', 'vi', 'neu', 'tuy', 'rat', 'qua',
  'that', 'khe', 'nhe', 'lang', 'buoc', 'nhin', 'noi', 'cuoi', 'tieng',
  'anh', 'mat', 'tay', 'gio', 'dem', 'troi', 'long', 'hoi', 'tho', 'dung',
  'ngoi', 'quay', 'nghe', 'thay', 'biet', 'muon', 'phai', 'con', 'deu',
  'chua', 'tung', 'theo', 'noi', 'ben', 'ngoai', 'cua', 'chiec', 'khong',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about',
  'trang', 'luot', 'truyen', 'canh', 'hien', 'tai', 'vua', 'moi', 'hay',
  'hoac', 'day', 'kia', 'nen', 'cu', 'chang', 'dung', 'nua', 'roi', 'xong',
  'cho', 'de', 'lam', 'di', 'toi', 'mot', 'hai', 'ba', 'bon', 'nam', 'nhieu',
]);

export function normalizeMemoryTextKey(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimClean(text: string, maxLen: number): string {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSentencePunct = Math.max(
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('! '),
    sliced.lastIndexOf('? '),
    sliced.lastIndexOf('… '),
  );
  if (lastSentencePunct >= Math.floor(maxLen * 0.45)) {
    return sliced.slice(0, lastSentencePunct + 1).trim();
  }
  const rest = clean.slice(maxLen, maxLen + 220);
  const nextPunct = rest.search(/[.!?…](?:\s|$)/);
  if (nextPunct >= 0) {
    return clean.slice(0, maxLen + nextPunct + 1).trim();
  }
  const lastSoftPunct = Math.max(
    sliced.lastIndexOf('; '),
    sliced.lastIndexOf(', '),
  );
  if (lastSoftPunct >= Math.floor(maxLen * 0.58)) {
    return sliced.slice(0, lastSoftPunct + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace >= Math.floor(maxLen * 0.65)
    ? sliced.slice(0, lastSpace)
    : sliced
  ).trim();
}

function trimCleanMultiline(text: string, maxLen: number): string {
  const normalized = String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length <= maxLen) return normalized;
  const sliced = normalized.slice(0, maxLen);
  const lastSentencePunct = Math.max(
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('.\n'),
    sliced.lastIndexOf('! '),
    sliced.lastIndexOf('!\n'),
    sliced.lastIndexOf('? '),
    sliced.lastIndexOf('?\n'),
    sliced.lastIndexOf('… '),
    sliced.lastIndexOf('…\n'),
  );
  if (lastSentencePunct >= Math.floor(maxLen * 0.45)) {
    return sliced.slice(0, lastSentencePunct + 1).trim();
  }
  const rest = normalized.slice(maxLen, maxLen + 260);
  const nextPunct = rest.search(/[.!?…](?:\s|$)/);
  if (nextPunct >= 0) {
    return normalized.slice(0, maxLen + nextPunct + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace >= Math.floor(maxLen * 0.65)
    ? sliced.slice(0, lastSpace)
    : sliced
  ).trim();
}

const COMMON_CAPITALIZED_STARTERS = new Set([
  'hanh', 'dong', 'dien', 'bien', 'trang', 'chuong', 'tuyen', 'nhan', 'vat',
  'chinh', 'phu', 'canh', 'cat', 'goc', 'nhin', 'the', 'gioi', 'song',
  'khi', 'luc', 'sau', 'truoc', 'trong', 'ngoai', 'tren', 'duoi', 'giua',
  'neu', 'boi', 'vi', 'voi', 'cua', 'tai', 'ben', 'phia', 'sang', 'qua',
  'han', 'nang', 'anh', 'co', 'toi', 'ta', 'nguoi', 'chang', 'no', 'ho',
  'moi', 'mot', 'hai', 'ba', 'bon', 'nam', 'nhung', 'cac', 'day', 'do',
  'kia', 'nay', 'va', 'roi', 'nhung', 'tuy', 'con', 'cung', 'van', 'da',
  'dang', 'se', 'phai', 'can', 'muon', 'thay', 'nghe', 'nhin', 'buoc',
  'noi', 'cuoi', 'hoi', 'dap', 'khong', 'chua', 'tung', 'theo', 'vua',
  'tu', 'den', 've', 'lai', 'thi', 'ma', 'cho', 'de', 'lam', 'di', 'rat',
  'qua', 'that', 'khe', 'nhe', 'lang', 'bong', 'chot', 'ngay', 'lap', 'tuc',
  'tiep', 'tuc', 'bat', 'dau', 'ket', 'thuc', 'xuat', 'hien', 'chuyen',
  'dung', 'ngoi', 'quay', 'mo', 'dong', 'lay', 'cam', 'rut', 'tra', 'ban',
  'tien', 'hanh', 'hien', 'nay', 'hom', 'dem', 'chieu', 'trua', 'mai',
]);

const BLOCKED_GARBAGE_KEYWORDS = new Set([
  'nghiep',
  'that nghiep',
  'nghe nghiep',
  'than phan',
  'chuc nghiep',
  'cong viec',
  'khong ro',
  'chua ro',
  'khong ro dia diem',
  'chua xac dinh',
  'dia diem',
  'vi tri',
  'khong co',
]);

function isValidProperKeywordCandidate(raw: string): boolean {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (clean.length < 2 || clean.length > 48) return false;
  if (/^\d+$/.test(clean)) return false;
  const norm = normalizeMemoryTextKey(clean);
  if (!norm || norm.length < 2) return false;
  if (BLOCKED_GARBAGE_KEYWORDS.has(norm)) return false;
  const tokens = norm.split(' ').filter(Boolean);
  if (!tokens.length) return false;
  if (
    tokens.every(
      (t) =>
        BLOCKED_GARBAGE_KEYWORDS.has(t) ||
        COMMON_CAPITALIZED_STARTERS.has(t) ||
        STOP_WORDS.has(t),
    )
  ) {
    return false;
  }

  // Reject single unaccented lowercase words or common filler words
  const hasSpaces = clean.includes(' ');
  const startsUpper = /^\p{Lu}/u.test(clean);
  const hasMixedUpper = /\p{Lu}/u.test(clean.slice(1));
  if (!hasSpaces) {
    if (!startsUpper && !hasMixedUpper) return false;
    if (COMMON_CAPITALIZED_STARTERS.has(tokens[0]) || STOP_WORDS.has(tokens[0])) {
      return false;
    }
    return clean.length >= 3;
  }

  // For multi-word phrases, ensure not every word is a generic starter/stopword
  const meaningfulTokens = tokens.filter(
    (t) =>
      !COMMON_CAPITALIZED_STARTERS.has(t) &&
      !STOP_WORDS.has(t) &&
      !BLOCKED_GARBAGE_KEYWORDS.has(t),
  );
  if (meaningfulTokens.length === 0) return false;
  // Require at least one capitalized word in multi-word phrases
  if (!/\p{Lu}/u.test(clean)) return false;
  return true;
}

export function extractProperNounKeywords(
  text: string,
  entities?: string[],
  maxKeywords = 5,
): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  const pushCandidate = (raw: string) => {
    const clean = String(raw || '')
      .replace(/^#/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
    if (!isValidProperKeywordCandidate(clean)) return;
    const norm = normalizeMemoryTextKey(clean);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    results.push(clean);
  };

  for (const ent of entities || []) {
    pushCandidate(ent);
    if (results.length >= maxKeywords) return results;
  }

  const cleanedText = String(text || '')
    .replace(/\[(?:Tuyến NPC|Trang|Chương|Thế giới song song)[^\]]*\]/gi, ' ')
    .replace(/(?:^|\n|\s)(?:Hành động(?:\s+người\s+chơi)?|Diễn biến|Nhân vật|Địa điểm)\s*:/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1) Multi-word capitalized proper noun phrases (names, sects, places, techniques, artifacts)
  const multiWordMatches =
    cleanedText.match(
      /\b\p{Lu}[\p{L}0-9'_-]{1,20}(?:\s+\p{Lu}[\p{L}0-9'_-]{1,20}){1,4}\b/gu,
    ) || [];
  for (const rawPhrase of multiWordMatches) {
    const words = rawPhrase.trim().split(/\s+/);
    while (words.length > 1) {
      const firstRawLower = words[0].trim().toLowerCase();
      const firstNorm = normalizeMemoryTextKey(words[0]);
      if (
        firstRawLower !== 'thất' &&
        (COMMON_CAPITALIZED_STARTERS.has(firstNorm) || STOP_WORDS.has(firstNorm))
      ) {
        words.shift();
      } else {
        break;
      }
    }
    if (words.length >= 2) {
      pushCandidate(words.join(' '));
    } else if (words.length === 1) {
      pushCandidate(words[0]);
    }
    if (results.length >= maxKeywords) return results;
  }

  // 2) Single proper nouns appearing mid-sentence (not right after sentence punctuation)
  const midSentenceMatches =
    cleanedText.match(
      /(?<=[^\n.!?:;…]\s)\b\p{Lu}[\p{L}0-9'_-]{2,22}\b/gu,
    ) || [];
  for (const word of midSentenceMatches) {
    const norm = normalizeMemoryTextKey(word);
    // Skip if already covered as part of a multi-word proper noun phrase
    const coveredByPhrase = results.some((r) =>
      ` ${normalizeMemoryTextKey(r)} `.includes(` ${norm} `),
    );
    if (coveredByPhrase) continue;
    pushCandidate(word);
    if (results.length >= maxKeywords) return results;
  }

  return results.slice(0, maxKeywords);
}

function tokenizeKeywords(text: string): string[] {
  const norm = normalizeMemoryTextKey(text);
  if (!norm) return [];
  const rawTokens = norm.split(' ');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    if (tok.length < 3 || STOP_WORDS.has(tok) || /^\d+$/.test(tok)) continue;
    if (!seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  return out;
}

export function extractMemoryKeywords(
  title: string,
  content: string,
  entities?: string[],
): string[] {
  return extractProperNounKeywords(
    [title, content].filter(Boolean).join(' '),
    entities,
    5,
  );
}

export function countWordsForMemory(text: string): number {
  const clean = String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 0;
  return clean.split(' ').filter(Boolean).length;
}

export const EXTENDED_VR_MEMORY_GENRE_IDS = [
  'xianxia_vrmmo',
  'eidolon_vrmmo',
] as const;

export const EXTENDED_VR_MEMORY_BADGE_LABEL =
  '[Chế độ VRMMO: Trí nhớ mở rộng x2]';

const EXTENDED_VR_LEGACY_WORLD_PATTERNS = [
  'thai so linh gioi',
  'tu tien vrmmo',
  'eidolon: royal road',
  'eidolon royal road',
  'royal road',
  'con duong de vuong',
  'luc dia versailles',
];

export interface ExtendedVrMemoryProfile {
  enabled: boolean;
  badgeLabel: string;
  maxOutputTokens: number;
  hybridRagTopK: number;
  hybridRagMaxChars: number;
  hybridRagShardMaxChars: number;
  vectorRagTopK: number;
  autoBooksMaxMatches: number;
  journalPromptMaxChars: number;
  microMaxBullets: number;
  dossierPromptMaxChars: number;
  dossierMaxActive: number;
  backfillRawMemoryCap: number;
  assistantSliceForPageExtract: number;
  assistantSliceForBackfillPage: number;
}

/**
 * Tự động kích hoạt Chế độ Trí Nhớ Mở Rộng Chuyên Sâu (Extended VR Memory Profile)
 * CHỈ cho 2 thế giới: Tu Tiên VRMMO (`xianxia_vrmmo`) và Royal Road (`eidolon_vrmmo`).
 */
export function isExtendedVrMemoryWorld(
  world?: Partial<WorldInfo> | null,
  explicitGenre?: WorldGenreId | null,
): boolean {
  const genre = explicitGenre ?? world?.genre;
  if (genre === 'xianxia_vrmmo' || genre === 'eidolon_vrmmo') {
    return true;
  }
  if (genre) {
    return false;
  }
  const normName = normalizeMemoryTextKey(world?.name || '');
  if (!normName) return false;
  return EXTENDED_VR_LEGACY_WORLD_PATTERNS.some((pat) =>
    normName.includes(pat),
  );
}

export function resolveExtendedVrMemoryProfile(
  world?: Partial<WorldInfo> | null,
  explicitGenre?: WorldGenreId | null,
): ExtendedVrMemoryProfile {
  const enabled = isExtendedVrMemoryWorld(world, explicitGenre);
  return {
    enabled,
    badgeLabel: EXTENDED_VR_MEMORY_BADGE_LABEL,
    maxOutputTokens: enabled ? 6144 : 4096,
    hybridRagTopK: enabled ? 8 : 4,
    hybridRagMaxChars: enabled ? 4800 : 2050,
    hybridRagShardMaxChars: enabled ? 1350 : 820,
    vectorRagTopK: enabled ? 6 : 3,
    autoBooksMaxMatches: enabled ? 12 : 6,
    journalPromptMaxChars: enabled ? 19000 : MAX_JOURNAL_PROMPT_CHARS,
    microMaxBullets: enabled ? 8 : 6,
    dossierPromptMaxChars: enabled ? 4200 : 2400,
    dossierMaxActive: enabled ? 14 : 10,
    backfillRawMemoryCap: enabled ? 36 : 24,
    assistantSliceForPageExtract: enabled ? 12000 : 8000,
    assistantSliceForBackfillPage: enabled ? 3600 : 2400,
  };
}

export function resolveTargetShardRangeForPage(
  text: string,
  options?: { extendedVrMode?: boolean },
): {
  wordCount: number;
  minShards: number;
  maxShards: number;
} {
  const wordCount = countWordsForMemory(text);
  if (options?.extendedVrMode) {
    return { wordCount, minShards: 4, maxShards: 6 };
  }
  if (wordCount >= 1500) {
    return { wordCount, minShards: 3, maxShards: 4 };
  }
  return { wordCount, minShards: 2, maxShards: 2 };
}

export function extractCompleteSentencesBlock(
  rawText: string,
  minChars = 400,
  maxChars = 620,
): string {
  const cleaned = String(rawText || '')
    .replace(/<(scene_audit|lk_cot|lk_mind|wave_mind|lk_parallel|wave_parallel|UpdateVariable|mvu_state|lk_choices|visual_memory|story_image_prompts)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/\[Thế giới song song\][\s\S]*$/i, ' ')
    .replace(/(?:^|\n)\s*[🎮⛰️📊🗡️🛡️👥💰🎒📍][^\n]*$/gm, ' ')
    .replace(/(?:^|\n|\s)(?:Hành động(?:\s+người\s+chơi)?|Diễn biến)\s*:\s*/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const sentences = cleaned
    .split(/(?<=[.!?…]["”’»)]*)\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (!sentences.length) {
    const hardLimit = Math.min(cleaned.length, maxChars + 220);
    const punctIdx = cleaned.slice(Math.min(minChars, hardLimit)).search(/[.!?…]/);
    if (punctIdx >= 0) {
      const endIdx = Math.min(minChars, hardLimit) + punctIdx + 1;
      return cleaned.slice(0, endIdx).trim();
    }
    const base = trimClean(cleaned, maxChars);
    return /[.!?…]$/.test(base) ? base : `${base}.`;
  }

  let acc = '';
  for (const s of sentences) {
    const next = acc ? `${acc} ${s}` : s;
    if (next.length <= maxChars) {
      acc = next;
      if (acc.length >= minChars) {
        // Keep adding only if another sentence fits cleanly within maxChars
        continue;
      }
    } else if (!acc || acc.length < Math.floor(minChars * 0.72)) {
      // Allow completing the current sentence up to maxChars + 220 so we never truncate mid-sentence
      if (next.length <= maxChars + 220) {
        acc = next;
      }
      break;
    } else {
      break;
    }
  }

  if (!acc) {
    acc = sentences[0].slice(0, maxChars + 220).trim();
  }
  if (!/[.!?…]["”’»)]*$/.test(acc)) {
    const lastPunct = Math.max(acc.lastIndexOf('.'), acc.lastIndexOf('!'), acc.lastIndexOf('?'));
    if (lastPunct >= Math.floor(acc.length * 0.5)) {
      acc = acc.slice(0, lastPunct + 1).trim();
    } else {
      acc = `${acc}.`;
    }
  }
  return acc;
}

export function sanitizeEntityList(
  raw: unknown,
  maxItems = MAX_ENTITIES_PER_ENTRY,
): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const clean = String(item || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    if (clean.length < 2) continue;
    const key = normalizeCharacterKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= maxItems) break;
  }
  return result;
}

export function normalizeMemoryArcName(raw?: string): string {
  const clean = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return clean || DEFAULT_MEMORY_ARC;
}

export function normalizeMemoryArcStatus(raw?: unknown): MemoryArcStatus {
  return raw === 'closed' ? 'closed' : 'active';
}

export function detectMentionedEntities(
  text: string,
  knownNames: string[],
  maxItems = MAX_ENTITIES_PER_ENTRY,
): string[] {
  const normText = ` ${normalizeMemoryTextKey(text)} `;
  if (normText.trim().length < 2) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  for (const rawName of knownNames) {
    const clean = (rawName || '').trim();
    if (clean.length < 2) continue;
    const key = normalizeCharacterKey(clean);
    if (!key || seen.has(key)) continue;
    const normName = normalizeMemoryTextKey(clean);
    if (!normName || normName.length < 2) continue;
    if (normText.includes(` ${normName} `)) {
      seen.add(key);
      found.push(clean);
      if (found.length >= maxItems) break;
    }
  }
  return found;
}

export function sanitizeMemoryEntry(
  entry: MemoryEntry,
  knownNames: string[] = [],
): MemoryEntry {
  const rawBody = entry.content || entry.event || entry.title || '';
  const title = trimClean(
    entry.title || rawBody.slice(0, 52) || 'Ký ức',
    MAX_ENTRY_TITLE_CHARS,
  );
  const content = trimClean(
    entry.content || entry.event || entry.title || '',
    MAX_ENTRY_CONTENT_CHARS,
  );
  const event = trimClean(
    entry.event || content || title,
    MAX_ENTRY_CONTENT_CHARS,
  );
  const arc = normalizeMemoryArcName(entry.arc);
  const status = normalizeMemoryArcStatus(entry.status);
  const validCategories = new Set<MemoryEntryCategory>([
    'event',
    'relationship',
    'promise',
    'timeline',
    'detail',
  ]);
  const category: MemoryEntryCategory = validCategories.has(entry.category)
    ? entry.category
    : 'event';

  const baseEntities = sanitizeEntityList(entry.entities);
  const inferredEntities = knownNames.length
    ? detectMentionedEntities(`${title} ${content}`, knownNames)
    : [];
  const mergedEntities = sanitizeEntityList([
    ...baseEntities,
    ...inferredEntities,
  ]);
  const witnesses = sanitizeEntityList(
    Array.isArray(entry.witnesses) ? entry.witnesses : [],
    MAX_WITNESSES_PER_ENTRY,
  );

  const rawImp = entry.importance;
  const importance: MemoryImportance =
    rawImp === 1 || rawImp === 2 || rawImp === 3
      ? rawImp
      : category === 'promise' || category === 'relationship'
        ? 3
        : category === 'event'
          ? 2
          : 1;

  const keywords =
    Array.isArray(entry.keywords) && entry.keywords.length > 0
      ? entry.keywords
          .map((k) => normalizeMemoryTextKey(k))
          .filter((k) => k.length >= 2 && !BLOCKED_GARBAGE_KEYWORDS.has(k))
          .slice(0, MAX_KEYWORDS_PER_ENTRY)
      : extractMemoryKeywords(
          `${arc} ${title}`,
          content,
          [...mergedEntities, ...witnesses],
        );

  const validSources = new Set<MemoryEntrySource>([
    'ai',
    'local',
    'manual',
    'compacted',
  ]);

  return {
    id: entry.id || `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    content,
    category,
    arc,
    status,
    event,
    witnesses,
    ...(typeof entry.turnIndex === 'number' && Number.isFinite(entry.turnIndex)
      ? { turnIndex: Math.max(0, Math.floor(entry.turnIndex)) }
      : {}),
    pinned: Boolean(entry.pinned),
    ...(mergedEntities.length ? { entities: mergedEntities } : {}),
    importance,
    ...(keywords.length ? { keywords } : {}),
    ...(entry.source && validSources.has(entry.source)
      ? { source: entry.source }
      : {}),
    updatedAt:
      typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : Date.now(),
  };
}

interface HeuristicSignalRule {
  category: MemoryEntryCategory;
  importance: MemoryImportance;
  titlePrefix: string;
  pattern: RegExp;
}

const LOCAL_MEMORY_SIGNAL_RULES: HeuristicSignalRule[] = [
  {
    category: 'promise',
    importance: 3,
    titlePrefix: 'Lời hứa / Bí mật',
    pattern:
      /(?:\b(?:hứa|lời\s+hứa|thề|lời\s+thề|ước\s+hẹn|giao\s+ước|mật\s+ước|cam\s+kết|đừng\s+nói\s+với\s+ai|giữ\s+bí\s+mật|bí\s+mật|thân\s+phận\s+thật|sự\s+thật\s+đằng\s+sau|che\s+giấu|nợ\s+ân\s+tình|hẹn\s+gặp\s+lại|giao\s+kèo)\b)/i,
  },
  {
    category: 'relationship',
    importance: 3,
    titlePrefix: 'Mốc quan hệ',
    pattern:
      /(?:\b(?:tỏ\s+tình|đính\s+ước|cầu\s+hôn|kết\s+nghĩa|bái\s+sư|nhận\s+đệ\s+tử|phản\s+bội|trở\s+mặt|từ\s+mặt|hòa\s+giải|tha\s+thứ|kết\s+đồng\s+minh|liên\s+minh|thù\s+địch|thừa\s+nhận\s+tình\s+cảm|chính\s+thức\s+(?:yêu|hẹn\s+hò|chia\s+tay))\b)/i,
  },
  {
    category: 'event',
    importance: 2,
    titlePrefix: 'Sự kiện',
    pattern:
      /(?:\b(?:đột\s+phá|phát\s+hiện\s+ra|bị\s+phục\s+kích|bị\s+bắt\s+cóc|đánh\s+bại|ký\s+kết|nhận\s+nhiệm\s+vụ|lên\s+đường\s+(?:đến|tới)|trọng\s+thương|mất\s+tích|tuyên\s+chiến|vén\s+màn|chiếm\s+được|phá\s+hủy)\b)/i,
  },
  {
    category: 'detail',
    importance: 2,
    titlePrefix: 'Chi tiết then chốt',
    pattern:
      /(?:\b(?:trao\s+cho|tặng\s+lại|giao\s+lại|tín\s+vật|chìa\s+khóa|mật\s+thư|bản\s+đồ\s+cổ|di\s+vật|mật\s+mã|dấu\s+ấn|lời\s+nguyền|nhật\s+ký\s+cũ)\b)/i,
  },
];

/**
 * Lightweight deterministic extractor that captures promises, secrets,
 * relationship milestones, and key plot details locally right after a turn
 * completes — ensuring long-term continuity even offline or before AI sync.
 */
export function extractLocalLongTermMemories(params: {
  userText: string;
  assistantText: string;
  turnIndex: number;
  knownCharacterNames: string[];
}): Omit<MemoryEntry, 'id' | 'pinned' | 'updatedAt'>[] {
  const { userText, assistantText, turnIndex, knownCharacterNames } = params;
  const combined = [assistantText, userText]
    .filter(Boolean)
    .join('\n')
    .replace(/\r?\n+/g, ' ')
    .trim();

  if (combined.length < 30) return [];

  const sentences = combined
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 24 && s.length <= 360);

  if (!sentences.length) return [];

  interface ScoredCandidate {
    rule: HeuristicSignalRule;
    sentence: string;
    entities: string[];
    score: number;
  }

  const scored: ScoredCandidate[] = [];
  for (const sentence of sentences) {
    for (const rule of LOCAL_MEMORY_SIGNAL_RULES) {
      if (!rule.pattern.test(sentence)) continue;
      const entities = detectMentionedEntities(sentence, knownCharacterNames);
      let score = rule.importance * 12 + entities.length * 10;
      if (sentence.length >= 45 && sentence.length <= 210) score += 6;
      if (/[“”"]/.test(sentence) && rule.category === 'promise') score += 8;
      scored.push({ rule, sentence, entities, score });
      break;
    }
  }

  if (!scored.length) return [];

  scored.sort((a, b) => b.score - a.score);

  const picked: Omit<MemoryEntry, 'id' | 'pinned' | 'updatedAt'>[] = [];
  const usedCategories = new Set<MemoryEntryCategory>();

  const sceneWitnesses = detectMentionedEntities(
    combined,
    knownCharacterNames,
    MAX_WITNESSES_PER_ENTRY,
  );

  for (const item of scored) {
    if (picked.length >= 2) break;
    // Prefer diverse categories within the same turn
    if (usedCategories.has(item.rule.category) && scored.length > 2) continue;
    usedCategories.add(item.rule.category);

    const entityLead = item.entities.length
      ? item.entities.slice(0, 2).join(' & ')
      : '';
    const title = trimClean(
      entityLead
        ? `${item.rule.titlePrefix}: ${entityLead}`
        : `${item.rule.titlePrefix} (Trang ${turnIndex + 1})`,
      MAX_ENTRY_TITLE_CHARS,
    );
    const content = trimClean(item.sentence, MAX_ENTRY_CONTENT_CHARS);
    const witnesses = sanitizeEntityList(
      [...item.entities, ...sceneWitnesses],
      MAX_WITNESSES_PER_ENTRY,
    );
    const keywords = extractMemoryKeywords(title, content, [
      ...item.entities,
      ...witnesses,
    ]);

    picked.push({
      title,
      content,
      event: content,
      arc: DEFAULT_MEMORY_ARC,
      status: 'active',
      witnesses,
      category: item.rule.category,
      turnIndex,
      ...(item.entities.length ? { entities: item.entities } : {}),
      importance: item.rule.importance,
      ...(keywords.length ? { keywords } : {}),
      source: 'local',
    });
  }

  return picked;
}

function tokenJaccardSimilarity(aTokens: string[], bTokens: string[]): number {
  if (!aTokens.length || !bTokens.length) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function areEntriesDuplicateOrOverlapping(
  existing: MemoryEntry,
  incoming: MemoryEntry,
): boolean {
  const titleA = normalizeMemoryTextKey(existing.title);
  const titleB = normalizeMemoryTextKey(incoming.title);
  if (titleA && titleB && titleA === titleB) return true;

  const contentA = normalizeMemoryTextKey(existing.content);
  const contentB = normalizeMemoryTextKey(incoming.content);
  if (contentA && contentB) {
    if (contentA === contentB) return true;
    if (
      contentA.length >= 28 &&
      contentB.length >= 28 &&
      (contentA.includes(contentB) || contentB.includes(contentA))
    ) {
      return true;
    }
  }

  // AI extraction for the same turn upgrades a local heuristic entry of the same category
  if (
    existing.source === 'local' &&
    incoming.source === 'ai' &&
    existing.turnIndex !== undefined &&
    existing.turnIndex === incoming.turnIndex &&
    existing.category === incoming.category
  ) {
    return true;
  }

  const tokensA = tokenizeKeywords(`${existing.title} ${existing.content}`);
  const tokensB = tokenizeKeywords(`${incoming.title} ${incoming.content}`);
  const sim = tokenJaccardSimilarity(tokensA, tokensB);
  if (sim >= 0.62) return true;
  if (existing.category === incoming.category && sim >= 0.48) return true;

  return false;
}

export function mergeMemoryEntries(
  existingEntries: MemoryEntry[],
  incomingItems: Array<Omit<MemoryEntry, 'id' | 'pinned' | 'updatedAt'> & Partial<Pick<MemoryEntry, 'id' | 'pinned' | 'updatedAt'>>>,
  knownNames: string[] = [],
): MemoryEntry[] {
  const nowTs = Date.now();
  const next = existingEntries.map((e) => sanitizeMemoryEntry(e, knownNames));

  for (let i = 0; i < incomingItems.length; i += 1) {
    const raw = incomingItems[i];
    const candidate = sanitizeMemoryEntry(
      {
        id:
          raw.id ||
          `mem_${nowTs}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        title: raw.title,
        content: raw.content,
        event: raw.event,
        arc: raw.arc,
        status: raw.status,
        witnesses: raw.witnesses,
        category: raw.category,
        turnIndex: raw.turnIndex,
        pinned: Boolean(raw.pinned),
        entities: raw.entities,
        importance: raw.importance,
        keywords: raw.keywords,
        source: raw.source,
        updatedAt: raw.updatedAt || nowTs + i,
      },
      knownNames,
    );
    if (!candidate.title && !candidate.content) continue;

    const existingIdx = next.findIndex((e) =>
      areEntriesDuplicateOrOverlapping(e, candidate),
    );
    if (existingIdx >= 0) {
      const cur = next[existingIdx];
      // Do not let a local heuristic overwrite a manual or AI-curated memory
      if (
        candidate.source === 'local' &&
        (cur.source === 'manual' || cur.source === 'ai')
      ) {
        continue;
      }
      const mergedEntities = sanitizeEntityList([
        ...(cur.entities || []),
        ...(candidate.entities || []),
      ]);
      const mergedWitnesses = sanitizeEntityList(
        [...(cur.witnesses || []), ...(candidate.witnesses || [])],
        MAX_WITNESSES_PER_ENTRY,
      );
      const mergedImp = Math.max(
        cur.importance || 1,
        candidate.importance || 1,
      ) as MemoryImportance;
      const preferCandidateText =
        candidate.source === 'manual' ||
        candidate.source === 'ai' ||
        candidate.content.length >= cur.content.length;
      const mergedTitle = preferCandidateText
        ? candidate.title || cur.title
        : cur.title;
      const mergedContent = preferCandidateText
        ? candidate.content || cur.content
        : cur.content;
      const mergedArc =
        candidate.arc && candidate.arc !== DEFAULT_MEMORY_ARC
          ? candidate.arc
          : cur.arc || candidate.arc || DEFAULT_MEMORY_ARC;
      const mergedStatus: MemoryArcStatus =
        candidate.status === 'closed' || cur.status === 'closed'
          ? candidate.source === 'manual'
            ? normalizeMemoryArcStatus(candidate.status)
            : candidate.status === 'closed'
              ? 'closed'
              : cur.status || 'active'
          : 'active';

      next[existingIdx] = sanitizeMemoryEntry(
        {
          ...cur,
          title: mergedTitle,
          content: mergedContent,
          event: mergedContent,
          arc: mergedArc,
          status: mergedStatus,
          witnesses: mergedWitnesses,
          category: candidate.category || cur.category,
          turnIndex: candidate.turnIndex ?? cur.turnIndex,
          pinned: cur.pinned || candidate.pinned,
          entities: mergedEntities,
          importance: mergedImp,
          source:
            cur.source === 'manual'
              ? 'manual'
              : candidate.source || cur.source,
          updatedAt: Math.max(cur.updatedAt || 0, candidate.updatedAt || nowTs),
        },
        knownNames,
      );
    } else {
      next.unshift(candidate);
    }
  }

  return next;
}

export function estimateMemoryFootprintBytes(
  memory: MemoryManagerConfig | undefined,
): number {
  if (!memory) return 0;
  try {
    return JSON.stringify(memory).length;
  } catch {
    return 0;
  }
}

export interface MemoryCompactionResult {
  memory: MemoryManagerConfig;
  removedDuplicates: number;
  compactedCount: number;
  prunedStates: number;
  savedBytes: number;
}

/**
 * Enforces strict storage/RAM budgets on Long-Term Memory:
 * - Trims oversized fields & deduplicates overlapping entries
 * - Caps character states to MAX_CHARACTER_STATES (always keeping MC)
 * - Caps entries to MAX_LONG_TERM_ENTRIES while folding overflowed old low-priority
 *   entries into a compact archived milestone digest so story continuity isn't lost.
 */
export function compactLongTermMemory(
  memory: MemoryManagerConfig,
  knownNames: string[] = [],
): MemoryCompactionResult {
  const beforeBytes = estimateMemoryFootprintBytes(memory);
  const rawEntries = Array.isArray(memory.entries) ? memory.entries : [];

  // 1. Deduplicate and sanitize all entries (newest/manual/pinned first)
  const sortedRaw = [...rawEntries].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    const impDiff = (b.importance || 1) - (a.importance || 1);
    if (impDiff !== 0) return impDiff;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  const deduped: MemoryEntry[] = [];
  let removedDuplicates = 0;
  for (const raw of sortedRaw) {
    const clean = sanitizeMemoryEntry(raw, knownNames);
    if (!clean.title && !clean.content) {
      removedDuplicates += 1;
      continue;
    }
    const dupIdx = deduped.findIndex((e) =>
      areEntriesDuplicateOrOverlapping(e, clean),
    );
    if (dupIdx >= 0) {
      removedDuplicates += 1;
      const cur = deduped[dupIdx];
      deduped[dupIdx] = sanitizeMemoryEntry(
        {
          ...cur,
          pinned: cur.pinned || clean.pinned,
          importance: Math.max(
            cur.importance || 1,
            clean.importance || 1,
          ) as MemoryImportance,
          entities: sanitizeEntityList([
            ...(cur.entities || []),
            ...(clean.entities || []),
          ]),
          updatedAt: Math.max(cur.updatedAt || 0, clean.updatedAt || 0),
        },
        knownNames,
      );
    } else {
      deduped.push(clean);
    }
  }

  // 2. Active Arcs vs Closed Arcs compaction:
  //    - Active Arcs (status === 'active') are NEVER auto-compacted, truncated, or deleted;
  //      100% of their milestones & witnesses remain intact until the Arc is closed.
  //    - Closed Arcs (status === 'closed') are compressed per Arc into concise historical summaries.
  const activeArcEntries = deduped.filter(
    (e) => normalizeMemoryArcStatus(e.status) === 'active',
  );
  const closedArcEntries = deduped.filter(
    (e) => normalizeMemoryArcStatus(e.status) === 'closed',
  );

  const closedByArc = new Map<string, MemoryEntry[]>();
  for (const item of closedArcEntries) {
    const arcName = normalizeMemoryArcName(item.arc);
    const list = closedByArc.get(arcName) || [];
    list.push(item);
    closedByArc.set(arcName, list);
  }

  const compactedClosedEntries: MemoryEntry[] = [];
  let compactedCount = 0;
  let nextSummaryContent = (memory.rollingSummary?.content || '').trim();

  for (const [arcName, items] of closedByArc.entries()) {
    const pinnedClosed = items.filter((e) => e.pinned);
    const nonPinnedClosed = items.filter((e) => !e.pinned);
    compactedClosedEntries.push(...pinnedClosed);

    if (nonPinnedClosed.length <= 1) {
      compactedClosedEntries.push(...nonPinnedClosed);
      continue;
    }

    const existingDigest = nonPinnedClosed.find((e) => e.source === 'compacted');
    const detailItems = nonPinnedClosed.filter((e) => e.source !== 'compacted');
    const orderedDetails = [...detailItems].sort(
      (a, b) => (a.turnIndex ?? 0) - (b.turnIndex ?? 0),
    );
    const prevParts = existingDigest
      ? existingDigest.content
          .replace(/^Tóm tắt Arc đã đóng:\s*/i, '')
          .replace(/\.$/, '')
          .split(/\s*;\s*/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const newParts = orderedDetails
      .map((e) => {
        const tag = e.turnIndex !== undefined ? `[T${e.turnIndex + 1}] ` : '';
        const body = trimClean(e.event || e.content || e.title, 76);
        return `${tag}${body}`;
      })
      .filter(Boolean);
    const mergedParts = Array.from(new Set([...prevParts, ...newParts]));
    const selectedParts: string[] = [];
    let accLen = 24;
    for (let idx = mergedParts.length - 1; idx >= 0; idx -= 1) {
      const seg = mergedParts[idx];
      if (
        accLen + seg.length + 2 > MAX_ENTRY_CONTENT_CHARS &&
        selectedParts.length >= 2
      ) {
        break;
      }
      selectedParts.unshift(seg);
      accLen += seg.length + 2;
    }

    const digestContent = trimClean(
      `Tóm tắt Arc đã đóng: ${selectedParts.join('; ')}.`,
      MAX_ENTRY_CONTENT_CHARS,
    );
    const mergedEntities = sanitizeEntityList(
      nonPinnedClosed.flatMap((e) => e.entities || []),
    );
    const mergedWitnesses = sanitizeEntityList(
      nonPinnedClosed.flatMap((e) => e.witnesses || []),
      MAX_WITNESSES_PER_ENTRY,
    );
    const mergedKeywords = Array.from(
      new Set(
        nonPinnedClosed
          .flatMap((e) => e.keywords || [])
          .concat(extractMemoryKeywords(arcName, digestContent, [...mergedEntities, ...mergedWitnesses])),
      ),
    ).slice(0, MAX_KEYWORDS_PER_ENTRY);

    compactedCount += Math.max(0, nonPinnedClosed.length - 1);
    compactedClosedEntries.push(
      sanitizeMemoryEntry(
        {
          id:
            existingDigest?.id ||
            `mem_closed_${normalizeMemoryTextKey(arcName).replace(/\s+/g, '_').slice(0, 24)}_${Date.now()}`,
          title: trimClean(`Tóm tắt Arc: ${arcName}`, MAX_ENTRY_TITLE_CHARS),
          content: digestContent,
          event: digestContent,
          arc: arcName,
          status: 'closed',
          witnesses: mergedWitnesses,
          category: 'timeline',
          pinned: false,
          entities: mergedEntities,
          importance: 2,
          keywords: mergedKeywords,
          source: 'compacted',
          updatedAt: Date.now(),
        },
        knownNames,
      ),
    );
  }

  const finalEntries = [...activeArcEntries, ...compactedClosedEntries];

  // 3. Enforce rolling summary char budget cleanly
  if (nextSummaryContent.length > MAX_ROLLING_SUMMARY_CHARS) {
    // Keep the beginning anchor and the latest section so old + recent arcs remain coherent
    const headLen = Math.floor(MAX_ROLLING_SUMMARY_CHARS * 0.35);
    const tailLen = MAX_ROLLING_SUMMARY_CHARS - headLen - 12;
    const head = trimClean(nextSummaryContent.slice(0, headLen), headLen);
    const tail = nextSummaryContent.slice(-tailLen).trim();
    nextSummaryContent = `${head}\n[...]\n${tail}`;
  }

  // 4. Sanitize, deduplicate (including real-name/stage-name aliases) & enforce character states budget
  const rawStates = Array.isArray(memory.characterStates)
    ? memory.characterStates
    : [];
  const { states: cleanedStates } = cleanAndDeduplicateCharacterStates(
    rawStates,
    { knownValidNames: knownNames },
  );
  const dedupedStates = cleanedStates
    .map((st) => ({
      ...st,
      location: sanitizeMemoryLocation(st.location, 90),
      mood: trimClean(st.mood || '', 72),
      status: trimClean(st.status || '', 140),
    }))
    .sort((a, b) => {
      if (a.isMc !== b.isMc) return a.isMc ? -1 : 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  const nextStates = dedupedStates.slice(0, MAX_CHARACTER_STATES);
  const prunedStates = Math.max(0, rawStates.length - nextStates.length);

  const normalizedJournal = normalizeHierarchicalJournalState(memory);
  const compactShards = Array.isArray(memory.longTermShards)
    ? stripVectorsFromLongTermShards(sanitizeLongTermShardList(memory.longTermShards))
    : [];
  const cleanDossiers = Array.isArray(memory.npcDossiers)
    ? sanitizeDynamicNpcDossierList(memory.npcDossiers)
    : [];
  const nextMemory: MemoryManagerConfig = {
    ...memory,
    entries: finalEntries,
    characterStates: nextStates,
    rollingSummary: {
      ...memory.rollingSummary,
      content: nextSummaryContent,
    },
    ...(normalizedJournal.workingScratchpad
      ? { workingScratchpad: normalizedJournal.workingScratchpad }
      : {}),
    ...(normalizedJournal.workingScratchpadByPage
      ? { workingScratchpadByPage: normalizedJournal.workingScratchpadByPage }
      : {}),
    ...(normalizedJournal.microSummaries
      ? { microSummaries: normalizedJournal.microSummaries }
      : {}),
    ...(normalizedJournal.macroSummaries
      ? { macroSummaries: normalizedJournal.macroSummaries }
      : {}),
    ...(typeof normalizedJournal.journalLastSummarizedPage === 'number'
      ? { journalLastSummarizedPage: normalizedJournal.journalLastSummarizedPage }
      : {}),
    ...(compactShards.length > 0 ? { longTermShards: compactShards } : {}),
    ...(cleanDossiers.length > 0 ? { npcDossiers: cleanDossiers } : {}),
  };

  const afterBytes = estimateMemoryFootprintBytes(nextMemory);
  return {
    memory: nextMemory,
    removedDuplicates,
    compactedCount,
    prunedStates,
    savedBytes: Math.max(0, beforeBytes - afterBytes),
  };
}

export interface RetrievedLongTermMemory {
  entry: MemoryEntry;
  score: number;
  matchedEntities: string[];
}

export function closeMemoryArc(
  memory: MemoryManagerConfig,
  arcName: string,
  knownNames: string[] = [],
): MemoryManagerConfig {
  const targetKey = normalizeMemoryTextKey(normalizeMemoryArcName(arcName));
  const updatedEntries = (memory.entries || []).map((entry) => {
    const entryArcKey = normalizeMemoryTextKey(normalizeMemoryArcName(entry.arc));
    if (entryArcKey !== targetKey) return entry;
    return {
      ...entry,
      arc: normalizeMemoryArcName(entry.arc),
      status: 'closed' as const,
      updatedAt: Date.now(),
    };
  });
  return compactLongTermMemory({ ...memory, entries: updatedEntries }, knownNames).memory;
}

export function reopenMemoryArc(
  memory: MemoryManagerConfig,
  arcName: string,
): MemoryManagerConfig {
  const targetKey = normalizeMemoryTextKey(normalizeMemoryArcName(arcName));
  const updatedEntries = (memory.entries || []).map((entry) => {
    const entryArcKey = normalizeMemoryTextKey(normalizeMemoryArcName(entry.arc));
    if (entryArcKey !== targetKey) return entry;
    return {
      ...entry,
      arc: normalizeMemoryArcName(entry.arc),
      status: 'active' as const,
      updatedAt: Date.now(),
    };
  });
  return { ...memory, entries: updatedEntries };
}

export function retrieveRelevantLongTermMemories(params: {
  memory: MemoryManagerConfig | undefined;
  activeCharacterNames?: string[];
  sceneText?: string;
  locationHints?: string[];
  currentTurnIndex?: number;
  maxEntries?: number;
  includeActiveArcs?: boolean;
}): RetrievedLongTermMemory[] {
  const {
    memory,
    activeCharacterNames = [],
    sceneText = '',
    locationHints = [],
    currentTurnIndex = 0,
    maxEntries = 12,
    includeActiveArcs = true,
  } = params;

  if (!memory || !Array.isArray(memory.entries) || memory.entries.length === 0) {
    return [];
  }

  const activeNameKeys = new Set<string>();
  const activeNormNames: string[] = [];
  for (const name of activeCharacterNames) {
    const clean = (name || '').trim();
    if (clean.length < 2) continue;
    const key = normalizeCharacterKey(clean);
    const norm = normalizeMemoryTextKey(clean);
    if (key) activeNameKeys.add(key);
    if (norm && norm.length >= 2) activeNormNames.push(norm);
  }

  const queryTokens = new Set<string>(
    tokenizeKeywords([sceneText, ...locationHints].join(' ')),
  );

  const scored: RetrievedLongTermMemory[] = [];

  for (const rawEntry of memory.entries) {
    const entry = sanitizeMemoryEntry(rawEntry);
    const isClosed = entry.status === 'closed';
    if (!includeActiveArcs && !isClosed) continue;

    const entryNormText = ` ${normalizeMemoryTextKey(`${entry.arc || ''} ${entry.title} ${entry.content} ${(entry.witnesses || []).join(' ')}`)} `;
    const entryEntityKeys = Array.from(
      new Set(
        [...(entry.entities || []), ...(entry.witnesses || [])]
          .map((e) => normalizeCharacterKey(e))
          .filter(Boolean),
      ),
    );

    const matchedEntities: string[] = [];
    const matchedKeySet = new Set<string>();

    // 1. Direct entity / witness match against characters currently present in the scene
    for (const rawEntity of [
      ...(entry.entities || []),
      ...(entry.witnesses || []),
    ]) {
      const ek = normalizeCharacterKey(rawEntity);
      if (!ek) continue;
      const isDirect =
        activeNameKeys.has(ek) ||
        Array.from(activeNameKeys).some(
          (ak) =>
            ak.length >= 3 &&
            ek.length >= 3 &&
            (ak.startsWith(`${ek} `) || ek.startsWith(`${ak} `)),
        );
      if (isDirect && !matchedKeySet.has(ek)) {
        matchedKeySet.add(ek);
        matchedEntities.push(rawEntity);
      }
    }

    // 2. Active character name appearing in memory title/content/witnesses
    let textEntityHits = 0;
    for (let i = 0; i < activeCharacterNames.length; i += 1) {
      const rawName = activeCharacterNames[i];
      const normName = normalizeMemoryTextKey(rawName);
      const key = normalizeCharacterKey(rawName);
      if (!normName || normName.length < 2 || matchedKeySet.has(key)) continue;
      if (entryNormText.includes(` ${normName} `)) {
        textEntityHits += 1;
        matchedKeySet.add(key);
        matchedEntities.push(rawName);
      }
    }

    // 3. Keyword / location / topic overlap with current scene
    const entryKeywords =
      entry.keywords && entry.keywords.length > 0
        ? entry.keywords
        : tokenizeKeywords(`${entry.arc || ''} ${entry.title} ${entry.content}`);
    let keywordHits = 0;
    for (const kw of entryKeywords) {
      if (queryTokens.has(kw)) keywordHits += 1;
    }

    // Closed Arcs are ONLY injected when matching keywords or characters appear in the current scene
    if (isClosed && matchedEntities.length === 0 && keywordHits === 0) {
      continue;
    }

    // 4. Priority weights: promises/secrets & relationship milestones stay sticky
    const categoryWeight =
      entry.category === 'promise'
        ? 18
        : entry.category === 'relationship'
          ? 15
          : entry.category === 'event'
            ? 10
            : entry.category === 'timeline'
              ? 9
              : 6;
    const importanceWeight =
      entry.importance === 3 ? 16 : entry.importance === 2 ? 8 : 2;
    const pinWeight = entry.pinned ? 42 : 0;

    // 5. Gentle recency bonus so fresh memories remain warm without burying old relevant ones
    let recencyWeight = 4;
    if (typeof entry.turnIndex === 'number' && currentTurnIndex > 0) {
      const dist = Math.max(0, currentTurnIndex - entry.turnIndex);
      recencyWeight = Math.max(0, 12 - Math.min(12, Math.floor(dist / 3)));
    }

    // 6. Active-character + scene-topic/location synergy boost
    const synergyWeight =
      matchedEntities.length > 0 && keywordHits > 0 ? 16 : 0;

    let score =
      Math.min(96, matchedEntities.length * 44) +
      Math.min(48, textEntityHits * 12) +
      Math.min(40, keywordHits * 10) +
      categoryWeight +
      importanceWeight +
      pinWeight +
      recencyWeight +
      synergyWeight;

    // 7. Anti-dilution penalty: if an unpinned entry is explicitly bound to OTHER characters
    // who are NOT in this scene and shares zero scene keywords, push it down so context stays focused.
    if (
      !entry.pinned &&
      activeNameKeys.size > 0 &&
      entryEntityKeys.length > 0 &&
      matchedEntities.length === 0 &&
      keywordHits === 0
    ) {
      score -= 30;
    }

    scored.push({ entry, score, matchedEntities });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.entry.updatedAt || 0) - (a.entry.updatedAt || 0);
  });

  // Always include top-scoring relevant entries; never allow Closed Arc entries through if unmatched
  const filtered = scored.filter(
    (s, idx) =>
      s.entry.pinned ||
      s.score > 10 ||
      (s.entry.status !== 'closed' && idx < 3),
  );
  if (filtered.length <= maxEntries) {
    return filtered;
  }

  const selected: RetrievedLongTermMemory[] = [];
  const selectedIds = new Set<string>();
  const categoryCounts: Record<string, number> = {};
  const maxPerNonPinnedCategory = Math.max(3, Math.ceil(maxEntries * 0.45));

  for (const item of filtered) {
    if (selected.length >= maxEntries) break;
    const cat = item.entry.category || 'fact';
    const currentCount = categoryCounts[cat] || 0;
    if (!item.entry.pinned && currentCount >= maxPerNonPinnedCategory) {
      continue;
    }
    selected.push(item);
    selectedIds.add(item.entry.id);
    categoryCounts[cat] = currentCount + 1;
  }

  if (selected.length < maxEntries) {
    for (const item of filtered) {
      if (selected.length >= maxEntries) break;
      if (selectedIds.has(item.entry.id)) continue;
      selected.push(item);
      selectedIds.add(item.entry.id);
    }
  }

  return selected;
}

export interface CoreCharacterTraitAnchor {
  name: string;
  role?: string;
  personality?: string;
  relationships?: string;
  locked?: boolean;
}

export function buildActiveArcsPromptBlock(
  memory: MemoryManagerConfig | undefined,
): string {
  if (!memory || !memory.enabled || !Array.isArray(memory.entries)) {
    return '';
  }
  const activeEntries = memory.entries
    .map((e) => sanitizeMemoryEntry(e))
    .filter((e) => e.status !== 'closed');
  if (activeEntries.length === 0) {
    return '';
  }

  const grouped = new Map<string, MemoryEntry[]>();
  for (const entry of activeEntries) {
    const arcName = normalizeMemoryArcName(entry.arc);
    const list = grouped.get(arcName) || [];
    list.push(entry);
    grouped.set(arcName, list);
  }

  const lines: string[] = [
    '[ACTIVE ARCS MEMORY & DANH SÁCH NHÂN CHỨNG (WITNESSES) — GIỮ NGUYÊN 100%]',
    '(Toàn bộ các tuyến truyện đang hoạt động dưới đây được giữ nguyên đầy đủ cùng danh sách nhân chứng có mặt. Đối chiếu BẮT BUỘC trước khi viết thoại hay phản ứng của NPC.)',
  ];

  for (const [arcName, entries] of grouped.entries()) {
    const ordered = [...entries].sort((a, b) => {
      const ta = a.turnIndex ?? Number.MAX_SAFE_INTEGER;
      const tb = b.turnIndex ?? Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return (a.updatedAt || 0) - (b.updatedAt || 0);
    });
    lines.push(`▸ Arc: ${arcName} (Đang mở · ${ordered.length} mốc)`);
    for (const item of ordered) {
      const pageTag =
        typeof item.turnIndex === 'number' ? `[T${item.turnIndex + 1}] ` : '';
      const eventText = trimClean(
        item.event || item.content || item.title,
        MAX_ENTRY_CONTENT_CHARS,
      );
      const witnessList =
        item.witnesses && item.witnesses.length > 0
          ? item.witnesses.join(', ')
          : item.entities && item.entities.length > 0
            ? item.entities.join(', ')
            : 'Chưa ghi nhận rõ';
      lines.push(
        `  - ${pageTag}${item.title}: ${eventText} | witnesses: [${witnessList}]`,
      );
    }
  }

  return lines.join('\n');
}

/**
 * Builds a concise, character-budgeted Long-Term Memory prompt block tailored
 * to the active scene's characters and context (used in both story turn generation
 * and AI turn suggestions).
 */
export function buildLongTermMemoryContextBlock(params: {
  memory: MemoryManagerConfig | undefined;
  activeCharacterNames?: string[];
  sceneText?: string;
  locationHints?: string[];
  currentTurnIndex?: number;
  maxEntries?: number;
  maxChars?: number;
  includeRollingSummary?: boolean;
  includeActiveArcs?: boolean;
  compactMode?: boolean;
  coreCharacterTraits?: CoreCharacterTraitAnchor[];
}): string {
  const {
    memory,
    activeCharacterNames = [],
    sceneText = '',
    locationHints = [],
    currentTurnIndex = 0,
    maxEntries = 18,
    maxChars = 4800,
    includeRollingSummary = true,
    includeActiveArcs = true,
    compactMode = false,
    coreCharacterTraits = [],
  } = params;

  if (!memory || !memory.enabled) return '';

  const sections: string[] = [];
  let usedChars = 0;

  // 1. Compact Rolling Summary (Long-Term Arc)
  const rsText = (memory.rollingSummary?.content || '').trim();
  if (includeRollingSummary && rsText && (currentTurnIndex > 0 || compactMode)) {
    const upTo =
      currentTurnIndex > 0
        ? Math.min(currentTurnIndex, memory.rollingSummary.summarizedUpToTurn || 0)
        : memory.rollingSummary.summarizedUpToTurn || 0;
    const summaryCap = compactMode
      ? Math.min(800, Math.floor(maxChars * 0.44))
      : Math.min(2600, Math.floor(maxChars * 0.48));
    const clippedRs = trimClean(rsText, summaryCap);
    const header = `[TÓM TẮT MẠCH TRUYỆN DÀI HẠN${upTo > 0 ? ` (Lượt 1–${upTo})` : ''}]`;
    const block = `${header}\n${clippedRs}`;
    sections.push(block);
    usedChars += block.length + 2;
  }

  // 2. Concise Core Character Traits & Relationship Anchor for active on-scene characters
  if (!compactMode && coreCharacterTraits.length > 0 && maxChars - usedChars >= 360) {
    const traitLines: string[] = [];
    const traitBudget = Math.min(720, Math.floor((maxChars - usedChars) * 0.3));
    let traitChars = 0;
    for (const item of coreCharacterTraits.slice(0, 6)) {
      const name = trimClean(item.name || '', 42);
      if (!name) continue;
      const details = [
        item.role ? trimClean(item.role, 36) : '',
        item.personality ? `Tính cách: ${trimClean(item.personality, 68)}` : '',
        item.relationships ? `Quan hệ: ${trimClean(item.relationships, 68)}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      if (!details) continue;
      const lockMark = item.locked ? ' [Khóa]' : '';
      const line = `- ${name}${lockMark}: ${details}`;
      if (traitChars + line.length + 1 > traitBudget && traitLines.length >= 1) {
        break;
      }
      traitLines.push(line);
      traitChars += line.length + 1;
    }
    if (traitLines.length > 0) {
      const block = `[ĐẶC ĐIỂM CỐT LÕI NHÂN VẬT ĐANG TƯƠNG TÁC]\n${traitLines.join('\n')}`;
      sections.push(block);
      usedChars += block.length + 2;
    }
  }

  // 3. Context-Targeted Long-Term Memories (Active Arcs when includeActiveArcs=true, plus keyword-triggered Closed Arcs)
  const retrieved = retrieveRelevantLongTermMemories({
    memory,
    activeCharacterNames,
    sceneText,
    locationHints,
    currentTurnIndex,
    maxEntries,
    includeActiveArcs,
  });

  if (retrieved.length > 0) {
    const remainingBudget = Math.max(260, maxChars - usedChars);
    const header = !includeActiveArcs
      ? '[KÝ ỨC ARC ĐÃ ĐÓNG LIÊN QUAN TỪ KHÓA / NHÂN VẬT HIỆN TẠI]'
      : compactMode
        ? '[TRÍ NHỚ DÀI HẠN LIÊN QUAN CẢNH HIỆN TẠI]'
        : '[TRÍ NHỚ DÀI HẠN LIÊN QUAN NHÂN VẬT & BỐI CẢNH HIỆN TẠI]';
    const guide = compactMode
      ? ''
      : '(Giữ nhất quán lời hứa, bí mật, nhân chứng, mốc quan hệ và hệ quả sự kiện cũ dưới đây; chỉ gợi nhắc tự nhiên khi hợp mạch cảnh hiện tại.)';

    const lines: string[] = [];
    let linesChars = header.length + guide.length + 4;

    for (const { entry, matchedEntities } of retrieved) {
      const catLabel = MEMORY_CATEGORY_LABELS[entry.category] || 'Ký ức';
      const arcLabel = entry.arc ? ` · Arc: ${entry.arc}` : '';
      const closedTag = entry.status === 'closed' ? ' · Đã đóng' : '';
      const pageTag =
        typeof entry.turnIndex === 'number' ? ` · T${entry.turnIndex + 1}` : '';
      const pinTag = entry.pinned ? ' · Ghim' : '';
      const witnessList =
        entry.witnesses && entry.witnesses.length > 0
          ? ` · witnesses: [${entry.witnesses.join(', ')}]`
          : '';
      const entityTag =
        matchedEntities.length > 0
          ? ` · NV: ${matchedEntities.slice(0, 3).join(', ')}`
          : entry.entities && entry.entities.length > 0
            ? ` · NV: ${entry.entities.slice(0, 2).join(', ')}`
            : '';
      const contentCap = compactMode ? 140 : 240;
      const snippet = trimClean(entry.event || entry.content, contentCap);
      const line = `- (${catLabel}${arcLabel}${closedTag}${pageTag}${pinTag}${entityTag}${witnessList}) ${entry.title}: ${snippet}`;
      if (linesChars + line.length + 1 > remainingBudget && lines.length >= 2) {
        break;
      }
      lines.push(line);
      linesChars += line.length + 1;
    }

    if (lines.length > 0) {
      sections.push(
        [header, guide, ...lines].filter(Boolean).join('\n'),
      );
    }
  }

  return sections.join('\n\n');
}

// ============================================================================
// LAYER 1B: REMEMORY (CORE JOURNAL)
// ============================================================================

export const MAX_CORE_JOURNAL_COMPANIONS = 8;
export const MAX_CORE_JOURNAL_PROMISES = 8;
export const MAX_CORE_JOURNAL_EVENTS = 12;

export function createEmptyCoreJournal(): CoreJournalState {
  return {
    companions: [],
    active_promises: [],
    key_events: [],
    lastUpdatedTurn: 0,
    updatedAt: 0,
  };
}

function sanitizeCoreJournalLineList(
  raw: unknown,
  maxItems: number,
  maxChars = 180,
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = trimClean(String(item || ''), maxChars);
    if (clean.length < 3) continue;
    const key = normalizeMemoryTextKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeCoreJournal(
  raw?: Partial<CoreJournalState> | null,
): CoreJournalState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyCoreJournal();
  }
  return {
    companions: sanitizeCoreJournalLineList(
      raw.companions,
      MAX_CORE_JOURNAL_COMPANIONS,
      140,
    ),
    active_promises: sanitizeCoreJournalLineList(
      raw.active_promises,
      MAX_CORE_JOURNAL_PROMISES,
      170,
    ),
    key_events: sanitizeCoreJournalLineList(
      raw.key_events,
      MAX_CORE_JOURNAL_EVENTS,
      190,
    ),
    lastUpdatedTurn:
      typeof raw.lastUpdatedTurn === 'number' &&
      Number.isFinite(raw.lastUpdatedTurn)
        ? Math.max(0, Math.floor(raw.lastUpdatedTurn))
        : 0,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

export function hasCoreJournalContent(
  journal?: Partial<CoreJournalState> | null,
): boolean {
  if (!journal) return false;
  return Boolean(
    (journal.companions && journal.companions.length > 0) ||
      (journal.active_promises && journal.active_promises.length > 0) ||
      (journal.key_events && journal.key_events.length > 0),
  );
}

export function buildCoreJournalPromptBlock(
  journal?: Partial<CoreJournalState> | null,
): string {
  const clean = sanitizeCoreJournal(journal);
  if (!hasCoreJournalContent(clean)) return '';
  const parts: string[] = [
    '[SỔ TAY REMEMORY CỐT LÕI (CORE JOURNAL — TRÍ NHỚ CHỦ CHỐT TỰ CẬP NHẬT)]',
  ];
  if (clean.companions.length > 0) {
    parts.push(
      `• Nhân vật đồng hành & trạng thái hiện tại:\n${clean.companions
        .map((c) => `  - ${c}`)
        .join('\n')}`,
    );
  }
  if (clean.active_promises.length > 0) {
    parts.push(
      `• Lời hứa, giao kèo & mục tiêu đang mở:\n${clean.active_promises
        .map((p) => `  - ${p}`)
        .join('\n')}`,
    );
  }
  if (clean.key_events.length > 0) {
    parts.push(
      `• Dấu mốc cốt lõi đã diễn ra:\n${clean.key_events
        .map((e) => `  - ${e}`)
        .join('\n')}`,
    );
  }
  return parts.join('\n');
}

// ============================================================================
// LAYER 2: AUTO MEMORY BOOKS (DYNAMIC KEYWORD-TRIGGERED LOREBOOK)
// ============================================================================

export const MAX_AUTO_MEMORY_BOOKS = 120;
export const MAX_BOOK_KEYWORDS = 8;
export const MAX_BOOK_CONTENT_CHARS = 320;

export function sanitizeAutoMemoryBookEntry(
  raw: Partial<AutoMemoryBookEntry> | null | undefined,
  fallbackIdx = 0,
): AutoMemoryBookEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const content = trimClean(String(raw.content || ''), MAX_BOOK_CONTENT_CHARS);
  if (content.length < 6) return null;

  const rawKeywords = Array.isArray(raw.keywords) ? raw.keywords : [];
  const kwSeen = new Set<string>();
  const keywords: string[] = [];
  for (const kw of rawKeywords) {
    const cleanKw = String(kw || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
    const norm = normalizeMemoryTextKey(cleanKw);
    if (norm.length < 2 || kwSeen.has(norm)) continue;
    kwSeen.add(norm);
    keywords.push(cleanKw);
    if (keywords.length >= MAX_BOOK_KEYWORDS) break;
  }

  if (keywords.length === 0) {
    for (const tok of tokenizeKeywords(content).slice(0, 5)) {
      if (!kwSeen.has(tok)) {
        kwSeen.add(tok);
        keywords.push(tok);
      }
    }
  }
  if (keywords.length === 0) return null;

  const witnesses = sanitizeEntityList(
    Array.isArray(raw.witnesses) ? raw.witnesses : [],
    MAX_WITNESSES_PER_ENTRY,
  );
  const turnIndex =
    typeof raw.turnIndex === 'number' && Number.isFinite(raw.turnIndex)
      ? Math.max(0, Math.floor(raw.turnIndex))
      : undefined;
  const id =
    String(raw.id || '').trim() ||
    `mbook_${turnIndex ?? fallbackIdx}_${normalizeMemoryTextKey(keywords[0]).slice(0, 18) || fallbackIdx}`;

  return {
    id,
    keywords,
    content,
    ...(witnesses.length ? { witnesses } : {}),
    ...(typeof turnIndex === 'number' ? { turnIndex } : {}),
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : Date.now(),
  };
}

export function sanitizeAutoMemoryBooks(
  rawList: unknown,
): AutoMemoryBookEntry[] {
  if (!Array.isArray(rawList)) return [];
  const out: AutoMemoryBookEntry[] = [];
  const seenIds = new Set<string>();
  const seenContentKeys = new Set<string>();
  for (let i = 0; i < rawList.length; i += 1) {
    const item = sanitizeAutoMemoryBookEntry(
      rawList[i] as Partial<AutoMemoryBookEntry>,
      i,
    );
    if (!item) continue;
    const contentKey = normalizeMemoryTextKey(item.content).slice(0, 120);
    if (seenIds.has(item.id) || (contentKey && seenContentKeys.has(contentKey))) {
      continue;
    }
    seenIds.add(item.id);
    if (contentKey) seenContentKeys.add(contentKey);
    out.push(item);
    if (out.length >= MAX_AUTO_MEMORY_BOOKS) break;
  }
  return out;
}

export function mergeAutoMemoryBooks(
  existing: AutoMemoryBookEntry[] | undefined,
  incoming: AutoMemoryBookEntry[] | undefined,
): AutoMemoryBookEntry[] {
  const combined = [...(existing || []), ...(incoming || [])];
  const byKey = new Map<string, AutoMemoryBookEntry>();
  for (let i = 0; i < combined.length; i += 1) {
    const clean = sanitizeAutoMemoryBookEntry(combined[i], i);
    if (!clean) continue;
    const contentKey = normalizeMemoryTextKey(clean.content).slice(0, 96);
    const dedupKey = clean.id.startsWith('mbook_manual_')
      ? clean.id
      : contentKey || clean.id;
    const prev = byKey.get(dedupKey);
    if (!prev) {
      byKey.set(dedupKey, clean);
    } else {
      const mergedKw = Array.from(
        new Set([...prev.keywords, ...clean.keywords]),
      ).slice(0, MAX_BOOK_KEYWORDS);
      const mergedWit = sanitizeEntityList(
        [...(prev.witnesses || []), ...(clean.witnesses || [])],
        MAX_WITNESSES_PER_ENTRY,
      );
      byKey.set(dedupKey, {
        ...prev,
        ...clean,
        keywords: mergedKw,
        ...(mergedWit.length ? { witnesses: mergedWit } : {}),
        updatedAt: Math.max(prev.updatedAt || 0, clean.updatedAt || 0),
      });
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_AUTO_MEMORY_BOOKS);
}

/**
 * Ultra-lightweight deterministic fallback card extractor when a turn drops outside
 * the 10-turn raw sliding window and AI utility model is skipped or unavailable.
 */
export function extractLocalMemoryBooksFromTurns(options: {
  turns: Turn[];
  fromTurnIndex: number;
  toTurnIndexInclusive: number;
  knownNames?: string[];
}): AutoMemoryBookEntry[] {
  const { turns, fromTurnIndex, toTurnIndexInclusive, knownNames = [] } = options;
  const results: AutoMemoryBookEntry[] = [];
  const safeFrom = Math.max(0, fromTurnIndex);
  const safeTo = Math.min(turns.length - 1, toTurnIndexInclusive);
  for (let i = safeFrom; i <= safeTo; i += 1) {
    const t = turns[i];
    if (!t) continue;
    const rawAssistant = String(t.assistant || '')
      .replace(/<(scene_audit|lk_cot|lk_mind|wave_mind|lk_parallel|wave_parallel|UpdateVariable|mvu_state|lk_choices|visual_memory|story_image_prompts)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const rawUser = String(t.user || '').replace(/\s+/g, ' ').trim();
    if (!rawUser && !rawAssistant) continue;
    const combined = `${rawUser} ${rawAssistant}`.trim();
    const mentioned = detectMentionedEntities(combined, knownNames, 5);
    const capitalizedMatches = combined.match(/\b[\p{Lu}][\p{L}0-9_-]{1,22}(?:\s+[\p{Lu}][\p{L}0-9_-]{1,22}){0,2}\b/gu) || [];
    const candidateKeywords = Array.from(
      new Set([
        ...mentioned,
        ...capitalizedMatches
          .map((s) => s.trim())
          .filter((s) => s.length >= 3 && s.length <= 32),
        ...tokenizeKeywords(rawUser).slice(0, 4),
      ]),
    ).slice(0, MAX_BOOK_KEYWORDS);
    if (!candidateKeywords.length) continue;

    const snippet = trimClean(
      [
        rawUser ? `Hành động: ${trimClean(rawUser, 100)}` : '',
        rawAssistant ? trimClean(rawAssistant, 200) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      MAX_BOOK_CONTENT_CHARS,
    );
    const entry = sanitizeAutoMemoryBookEntry(
      {
        id: `mbook_turn_${i}`,
        keywords: candidateKeywords,
        content: `[Trang ${i + 1}] ${snippet}`,
        witnesses: mentioned,
        turnIndex: i,
        updatedAt: Date.now(),
      },
      i,
    );
    if (entry) results.push(entry);
  }
  return results;
}

export function matchAutoMemoryBooks(
  books: AutoMemoryBookEntry[] | undefined,
  queryText: string,
  maxItems = 6,
): AutoMemoryBookEntry[] {
  const list = Array.isArray(books) ? books : [];
  if (!list.length) return [];
  const normQuery = ` ${normalizeMemoryTextKey(queryText)} `;
  if (normQuery.trim().length < 2) return [];

  const scored: Array<{ entry: AutoMemoryBookEntry; score: number }> = [];
  for (const entry of list) {
    if (!entry || !Array.isArray(entry.keywords) || !entry.content) continue;
    let hits = 0;
    for (const kw of entry.keywords) {
      const normKw = normalizeMemoryTextKey(kw);
      if (normKw.length < 2) continue;
      if (
        normQuery.includes(` ${normKw} `) ||
        (normKw.length >= 4 && normQuery.includes(normKw))
      ) {
        hits += normKw.includes(' ') ? 2 : 1;
      }
    }
    if (hits > 0) {
      const recencyBonus =
        typeof entry.turnIndex === 'number' ? entry.turnIndex * 0.001 : 0;
      scored.push({ entry, score: hits + recencyBonus });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems)
    .map((s) => s.entry);
}

export function buildAutoMemoryBooksPromptBlock(
  matchedBooks: AutoMemoryBookEntry[],
): string {
  if (!matchedBooks || !matchedBooks.length) return '';
  const lines = matchedBooks.map((b) => {
    const pageTag =
      typeof b.turnIndex === 'number' ? `[Trang ${b.turnIndex + 1}] ` : '';
    const witnessTag =
      b.witnesses && b.witnesses.length > 0
        ? ` (witnesses: [${b.witnesses.join(', ')}])`
        : '';
    return `- [${b.keywords.slice(0, 4).join(', ')}] ${pageTag}${b.content}${witnessTag}`;
  });
  return [
    '[AUTO MEMORY BOOKS — HỒ SƠ KÍCH HOẠT TỪ KHÓA TỪ CÁC LƯỢT CŨ]',
    '(Các thẻ dữ kiện về nhân vật phụ, vật phẩm, địa điểm hoặc bí mật khớp với hành động & bối cảnh hiện tại):',
    ...lines,
  ].join('\n');
}

// ============================================================================
// LAYER 3: BROWSER VECTOR RAG (INDEXEDDB + COSINE SIMILARITY + FALLBACK)
// ============================================================================

export interface VectorMemoryRecord {
  id: string;
  sessionKey: string;
  text: string;
  vector: number[];
  witnesses?: string[];
  turnIndex?: number;
  updatedAt: number;
}

export interface VectorMemorySearchHit {
  id: string;
  text: string;
  score: number;
  source: 'vector' | 'keyword';
  witnesses?: string[];
  turnIndex?: number;
}

const VECTOR_RAG_DB_NAME = 'ark_lite_vector_rag_v1';
const VECTOR_RAG_STORE_NAME = 'vectors';
const LONG_TERM_MEMORIES_STORE_NAME = 'longTermMemories';
const VECTOR_RAG_DB_VERSION = 2;
const MAX_VECTORS_PER_SESSION = 240;
const MAX_LONG_TERM_SHARDS_PER_SESSION = 960;

const memoryFallbackVectorStore = new Map<string, VectorMemoryRecord>();
const memoryFallbackLongTermStore = new Map<string, LongTermMemoryShard>();

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function keywordOverlapScore(queryText: string, docText: string): number {
  const qTokens = tokenizeKeywords(queryText);
  if (!qTokens.length) return 0;
  const normDoc = ` ${normalizeMemoryTextKey(docText)} `;
  if (normDoc.trim().length < 2) return 0;
  const docTokenSet = new Set(tokenizeKeywords(docText));
  let matched = 0;
  for (const tok of qTokens) {
    if (docTokenSet.has(tok) || normDoc.includes(` ${tok} `)) {
      matched += 1;
    }
  }
  if (!matched) return 0;
  const recall = matched / Math.min(qTokens.length, 8);
  const jaccardBonus =
    docTokenSet.size > 0 ? matched / (qTokens.length + docTokenSet.size - matched) : 0;
  return Math.min(1, recall * 0.78 + jaccardBonus * 0.22);
}

function openVectorRagDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(VECTOR_RAG_DB_NAME, VECTOR_RAG_DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(VECTOR_RAG_STORE_NAME)) {
            const store = db.createObjectStore(VECTOR_RAG_STORE_NAME, {
              keyPath: 'id',
            });
            store.createIndex('sessionKey', 'sessionKey', { unique: false });
          }
          if (!db.objectStoreNames.contains(LONG_TERM_MEMORIES_STORE_NAME)) {
            const ltStore = db.createObjectStore(LONG_TERM_MEMORIES_STORE_NAME, {
              keyPath: 'id',
            });
            ltStore.createIndex('sessionId', 'sessionId', { unique: false });
            ltStore.createIndex('session_page', ['sessionId', 'pageNumber'], {
              unique: false,
            });
          }
        } catch {
          // Keep upgrade non-fatal and preserve existing stores
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          db.onversionchange = () => {
            try {
              db.close();
            } catch {
              // ignore close errors
            }
          };
        } catch {
          // ignore
        }
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getSessionVectorMemoryRecords(
  sessionKey: string,
): Promise<VectorMemoryRecord[]> {
  const cleanSession = String(sessionKey || '').trim();
  if (!cleanSession) return [];

  const db = await openVectorRagDatabase();
  if (!db) {
    return Array.from(memoryFallbackVectorStore.values()).filter(
      (r) => r.sessionKey === cleanSession,
    );
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VECTOR_RAG_STORE_NAME, 'readonly');
      const store = tx.objectStore(VECTOR_RAG_STORE_NAME);
      const index = store.index('sessionKey');
      const req = index.getAll(cleanSession);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result)
          ? (req.result as VectorMemoryRecord[])
          : [];
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function upsertVectorMemoryRecords(
  records: VectorMemoryRecord[],
): Promise<void> {
  const valid = (records || []).filter(
    (r) => r && r.id && r.sessionKey && r.text && r.text.trim().length >= 8,
  );
  if (!valid.length) return;

  for (const rec of valid) {
    memoryFallbackVectorStore.set(rec.id, rec);
  }

  const db = await openVectorRagDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VECTOR_RAG_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VECTOR_RAG_STORE_NAME);
      for (const rec of valid) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  // Keep per-session IndexedDB storage compact for mobile devices
  try {
    const sessionKey = valid[0].sessionKey;
    const allForSession = await getSessionVectorMemoryRecords(sessionKey);
    if (allForSession.length > MAX_VECTORS_PER_SESSION) {
      const sorted = [...allForSession].sort(
        (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
      );
      const toDelete = sorted.slice(MAX_VECTORS_PER_SESSION);
      const tx = db.transaction(VECTOR_RAG_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VECTOR_RAG_STORE_NAME);
      for (const oldRec of toDelete) {
        store.delete(oldRec.id);
        memoryFallbackVectorStore.delete(oldRec.id);
      }
    }
  } catch {
    // ignore cleanup failure
  }
}

export function searchVectorMemoriesLocally(options: {
  records: VectorMemoryRecord[];
  queryVector?: number[] | null;
  queryText: string;
  minCosine?: number;
  topK?: number;
}): VectorMemorySearchHit[] {
  const {
    records,
    queryVector,
    queryText,
    minCosine = 0.65,
    topK = 3,
  } = options;
  if (!records || !records.length) return [];

  const qVec = Array.isArray(queryVector) ? queryVector : [];
  if (qVec.length > 0) {
    const vectorHits: VectorMemorySearchHit[] = [];
    for (const rec of records) {
      if (!Array.isArray(rec.vector) || rec.vector.length !== qVec.length) {
        continue;
      }
      const sim = cosineSimilarity(qVec, rec.vector);
      if (sim >= minCosine) {
        vectorHits.push({
          id: rec.id,
          text: rec.text,
          score: sim,
          source: 'vector',
          witnesses: rec.witnesses,
          turnIndex: rec.turnIndex,
        });
      }
    }
    if (vectorHits.length > 0) {
      return vectorHits.sort((a, b) => b.score - a.score).slice(0, topK);
    }
  }

  // Graceful lightweight TypeScript keyword-overlap fallback when embedContent is unavailable or empty
  const kwHits: VectorMemorySearchHit[] = [];
  for (const rec of records) {
    const score = keywordOverlapScore(queryText, rec.text);
    if (score >= 0.24) {
      kwHits.push({
        id: rec.id,
        text: rec.text,
        score,
        source: 'keyword',
        witnesses: rec.witnesses,
        turnIndex: rec.turnIndex,
      });
    }
  }
  return kwHits.sort((a, b) => b.score - a.score).slice(0, topK);
}

export function buildVectorRagPromptBlock(
  hits: VectorMemorySearchHit[],
  options?: { maxItems?: number; extendedVrMode?: boolean },
): string {
  if (!hits || !hits.length) return '';
  const maxItems = options?.maxItems ?? (options?.extendedVrMode ? 6 : 3);
  const lines = hits.slice(0, maxItems).map((h, idx) => {
    const pageTag =
      typeof h.turnIndex === 'number' ? `[Trang ${h.turnIndex + 1}] ` : '';
    const witnessTag =
      h.witnesses && h.witnesses.length > 0
        ? ` · witnesses: [${h.witnesses.join(', ')}]`
        : '';
    const pct = Math.round(h.score * 100);
    const kind = h.source === 'vector' ? `Ngữ nghĩa ${pct}%` : `Khớp khóa ${pct}%`;
    return `${idx + 1}. (${kind}) ${pageTag}${trimClean(h.text, options?.extendedVrMode ? 420 : 280)}${witnessTag}`;
  });
  return [
    `[KÝ ỨC NGỮ NGHĨA DÀI HẠN ĐƯỢC TRUY XUẤT (BROWSER VECTOR RAG · TOP ${maxItems}${options?.extendedVrMode ? ' · VRMMO x2' : ''})]`,
    '(Các sự kiện cũ nhất có liên quan trực tiếp tới hành động/câu hỏi hiện tại):',
    ...lines,
  ].join('\n');
}

// ============================================================================
// TIER 1 & 2: WORKING SCRATCHPAD & HIERARCHICAL ROLLING JOURNAL (5 -> 25 PAGES)
// ============================================================================

export const WORKING_SCRATCHPAD_MAX_NPCS = 8;
export const WORKING_SCRATCHPAD_MAX_ITEMS = 8;
export const WORKING_SCRATCHPAD_MAX_PROMISES = 6;
export const MAX_SCRATCHPAD_SNAPSHOT_PAGES = 80;
export const MICRO_JOURNAL_BATCH_PAGES = 5;
export const MACRO_JOURNAL_MERGE_BATCH = 5; // 5 micro batches = 25 pages / chapter
export const MAX_JOURNAL_PROMPT_CHARS = 9500; // Expanded budget for 350-500 word chapters & 4-6 multi-sentence micro bullets

export function createEmptyWorkingScratchpad(
  lastTurnNumber = 0,
): WorkingScratchpadState {
  return {
    mcLocationAndStatus: '',
    immediateGoal: '',
    presentNpcs: [],
    activeItems: [],
    activePromises: [],
    lastTurnNumber: Math.max(0, Math.floor(lastTurnNumber || 0)),
    updatedAt: 0,
  };
}

function sanitizeScratchpadShortList(
  raw: unknown,
  maxItems: number,
  maxChars = 110,
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = trimClean(String(item || ''), maxChars);
    if (clean.length < 2) continue;
    const key = normalizeMemoryTextKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeWorkingScratchpad(
  raw?: Partial<WorkingScratchpadState> | null,
): WorkingScratchpadState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyWorkingScratchpad(0);
  }
  const mcLocationAndStatus = trimClean(
    String(raw.mcLocationAndStatus || ''),
    240,
  );
  const vrLayer = trimClean(String(raw.vrLayer || ''), 480);
  const irlLayer = trimClean(String(raw.irlLayer || ''), 480);
  const immediateGoal = trimClean(String(raw.immediateGoal || ''), 240);
  const presentNpcs = sanitizeScratchpadShortList(
    raw.presentNpcs,
    WORKING_SCRATCHPAD_MAX_NPCS,
    72,
  );
  const activeItems = sanitizeScratchpadShortList(
    raw.activeItems,
    WORKING_SCRATCHPAD_MAX_ITEMS,
    110,
  );
  const activePromises = sanitizeScratchpadShortList(
    raw.activePromises,
    WORKING_SCRATCHPAD_MAX_PROMISES,
    150,
  );
  const lastTurnNumber =
    typeof raw.lastTurnNumber === 'number' && Number.isFinite(raw.lastTurnNumber)
      ? Math.max(0, Math.floor(raw.lastTurnNumber))
      : 0;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : 0;
  return {
    mcLocationAndStatus,
    ...(vrLayer ? { vrLayer } : {}),
    ...(irlLayer ? { irlLayer } : {}),
    immediateGoal,
    presentNpcs,
    activeItems,
    activePromises,
    lastTurnNumber,
    updatedAt,
  };
}

export function hasWorkingScratchpadContent(
  pad?: Partial<WorkingScratchpadState> | null,
): boolean {
  if (!pad) return false;
  return Boolean(
    (pad.mcLocationAndStatus && pad.mcLocationAndStatus.trim().length > 0) ||
      (pad.vrLayer && pad.vrLayer.trim().length > 0) ||
      (pad.irlLayer && pad.irlLayer.trim().length > 0) ||
      (pad.immediateGoal && pad.immediateGoal.trim().length > 0) ||
      (pad.presentNpcs && pad.presentNpcs.length > 0) ||
      (pad.activeItems && pad.activeItems.length > 0) ||
      (pad.activePromises && pad.activePromises.length > 0),
  );
}

export function sanitizeWorkingScratchpadByPage(
  raw: unknown,
): Record<number, WorkingScratchpadState> {
  if (!raw || typeof raw !== 'object') return {};
  const entries = Object.entries(raw as Record<string, unknown>)
    .map(([k, v]) => {
      const pageNum = Math.floor(Number(k));
      if (!Number.isFinite(pageNum) || pageNum < 1) return null;
      if (!v || typeof v !== 'object') return null;
      const cleanPad = sanitizeWorkingScratchpad({
        ...(v as Partial<WorkingScratchpadState>),
        lastTurnNumber: pageNum,
      });
      return [pageNum, cleanPad] as const;
    })
    .filter((pair): pair is readonly [number, WorkingScratchpadState] =>
      Boolean(pair),
    )
    .sort((a, b) => a[0] - b[0]);

  const trimmed =
    entries.length > MAX_SCRATCHPAD_SNAPSHOT_PAGES
      ? entries.slice(-MAX_SCRATCHPAD_SNAPSHOT_PAGES)
      : entries;
  const out: Record<number, WorkingScratchpadState> = {};
  for (const [pageNum, pad] of trimmed) {
    out[pageNum] = pad;
  }
  return out;
}

export function sanitizeMicroJournalEntry(
  raw: Partial<MicroJournalEntry> | null | undefined,
  fallbackIdx = 0,
): MicroJournalEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const fromPage =
    typeof raw.fromPage === 'number' && Number.isFinite(raw.fromPage)
      ? Math.max(1, Math.floor(raw.fromPage))
      : 0;
  const toPage =
    typeof raw.toPage === 'number' && Number.isFinite(raw.toPage)
      ? Math.max(fromPage || 1, Math.floor(raw.toPage))
      : 0;
  if (!fromPage || !toPage) return null;

  const bullets = sanitizeScratchpadShortList(raw.bullets, 8, 760);
  if (!bullets.length) return null;

  return {
    id:
      String(raw.id || '').trim() ||
      `micro_${fromPage}_${toPage}_${fallbackIdx}`,
    fromPage,
    toPage,
    bullets,
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : Date.now(),
  };
}

export function sanitizeMicroJournalList(raw: unknown): MicroJournalEntry[] {
  if (!Array.isArray(raw)) return [];
  const byRange = new Map<string, MicroJournalEntry>();
  for (let i = 0; i < raw.length; i += 1) {
    const clean = sanitizeMicroJournalEntry(
      raw[i] as Partial<MicroJournalEntry>,
      i,
    );
    if (!clean) continue;
    const rangeKey = `${clean.fromPage}-${clean.toPage}`;
    const prev = byRange.get(rangeKey);
    if (!prev || (clean.createdAt || 0) >= (prev.createdAt || 0)) {
      byRange.set(rangeKey, clean);
    }
  }
  return Array.from(byRange.values()).sort((a, b) => a.fromPage - b.fromPage);
}

export function sanitizeMacroJournalEntry(
  raw: Partial<MacroJournalEntry> | null | undefined,
  fallbackIdx = 0,
): MacroJournalEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const fromPage =
    typeof raw.fromPage === 'number' && Number.isFinite(raw.fromPage)
      ? Math.max(1, Math.floor(raw.fromPage))
      : 0;
  const toPage =
    typeof raw.toPage === 'number' && Number.isFinite(raw.toPage)
      ? Math.max(fromPage || 1, Math.floor(raw.toPage))
      : 0;
  if (!fromPage || !toPage) return null;

  const summary = trimCleanMultiline(String(raw.summary || ''), 7600);
  if (summary.length < 10) return null;

  const chapterIndex =
    typeof raw.chapterIndex === 'number' && Number.isFinite(raw.chapterIndex)
      ? Math.max(1, Math.floor(raw.chapterIndex))
      : fallbackIdx + 1;
  const title =
    trimClean(String(raw.title || ''), 120) ||
    `Chương ${chapterIndex} (Tr. ${fromPage}–${toPage})`;
  const sourceMicros = Array.isArray(raw.sourceMicros)
    ? sanitizeMicroJournalList(raw.sourceMicros)
    : undefined;

  return {
    id:
      String(raw.id || '').trim() ||
      `macro_${chapterIndex}_${fromPage}_${toPage}`,
    chapterIndex,
    fromPage,
    toPage,
    title,
    summary,
    ...(sourceMicros && sourceMicros.length ? { sourceMicros } : {}),
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : Date.now(),
  };
}

export function sanitizeMacroJournalList(raw: unknown): MacroJournalEntry[] {
  if (!Array.isArray(raw)) return [];
  const byRange = new Map<string, MacroJournalEntry>();
  for (let i = 0; i < raw.length; i += 1) {
    const clean = sanitizeMacroJournalEntry(
      raw[i] as Partial<MacroJournalEntry>,
      i,
    );
    if (!clean) continue;
    const rangeKey = `${clean.fromPage}-${clean.toPage}`;
    const prev = byRange.get(rangeKey);
    if (!prev || (clean.createdAt || 0) >= (prev.createdAt || 0)) {
      byRange.set(rangeKey, clean);
    }
  }
  return Array.from(byRange.values())
    .sort((a, b) => a.fromPage - b.fromPage)
    .map((m, idx) => ({ ...m, chapterIndex: idx + 1 }));
}

export function computeJournalLastSummarizedPage(
  macros: MacroJournalEntry[],
  micros: MicroJournalEntry[],
  explicitLastPage?: number,
): number {
  let maxTo = 0;
  for (const m of macros) {
    if (m.toPage > maxTo) maxTo = m.toPage;
  }
  for (const mi of micros) {
    if (mi.toPage > maxTo) maxTo = mi.toPage;
  }
  if (
    typeof explicitLastPage === 'number' &&
    Number.isFinite(explicitLastPage) &&
    explicitLastPage > maxTo
  ) {
    return Math.floor(explicitLastPage);
  }
  return maxTo;
}

export function normalizeHierarchicalJournalState(
  raw?: Partial<MemoryManagerConfig> | null,
): {
  workingScratchpad: WorkingScratchpadState;
  workingScratchpadByPage: Record<number, WorkingScratchpadState>;
  microSummaries: MicroJournalEntry[];
  macroSummaries: MacroJournalEntry[];
  journalLastSummarizedPage: number;
} {
  const workingScratchpad = sanitizeWorkingScratchpad(raw?.workingScratchpad);
  const workingScratchpadByPage = sanitizeWorkingScratchpadByPage(
    raw?.workingScratchpadByPage,
  );
  const microSummaries = sanitizeMicroJournalList(raw?.microSummaries);
  const macroSummaries = sanitizeMacroJournalList(raw?.macroSummaries);
  const journalLastSummarizedPage = computeJournalLastSummarizedPage(
    macroSummaries,
    microSummaries,
    raw?.journalLastSummarizedPage,
  );
  return {
    workingScratchpad,
    workingScratchpadByPage,
    microSummaries,
    macroSummaries,
    journalLastSummarizedPage,
  };
}

/**
 * Roll back Working Scratchpad (to page N-1 snapshot) and Hierarchical Journal
 * (pruning or losslessly unpacking straddling 25-page chapters) when story stops at `survivingPageCount`.
 */
export function rollbackHierarchicalJournalToPage(
  memory: Partial<MemoryManagerConfig> | null | undefined,
  survivingPageCount: number,
): {
  workingScratchpad: WorkingScratchpadState;
  workingScratchpadByPage: Record<number, WorkingScratchpadState>;
  microSummaries: MicroJournalEntry[];
  macroSummaries: MacroJournalEntry[];
  journalLastSummarizedPage: number;
} {
  const safePages = Math.max(0, Math.floor(survivingPageCount || 0));
  const norm = normalizeHierarchicalJournalState(memory);

  // 1. Prune Working Scratchpad snapshot map & restore strict page-N-1 snapshot
  const nextByPage: Record<number, WorkingScratchpadState> = {};
  for (const [k, pad] of Object.entries(norm.workingScratchpadByPage)) {
    const pNum = Math.floor(Number(k));
    if (pNum >= 1 && pNum <= safePages) {
      nextByPage[pNum] = pad;
    }
  }
  let nextPad: WorkingScratchpadState;
  if (safePages === 0) {
    nextPad = createEmptyWorkingScratchpad(0);
  } else if (nextByPage[safePages]) {
    nextPad = { ...nextByPage[safePages], lastTurnNumber: safePages };
  } else if (
    norm.workingScratchpad.lastTurnNumber &&
    norm.workingScratchpad.lastTurnNumber <= safePages &&
    hasWorkingScratchpadContent(norm.workingScratchpad)
  ) {
    nextPad = norm.workingScratchpad;
  } else {
    nextPad = createEmptyWorkingScratchpad(safePages);
  }

  // 2. Keep macros fully inside [1..safePages]; unpack straddling macros losslessly via sourceMicros
  const nextMacros: MacroJournalEntry[] = [];
  const unpackedMicros: MicroJournalEntry[] = [];
  for (const macro of norm.macroSummaries) {
    if (macro.toPage <= safePages) {
      nextMacros.push(macro);
    } else if (macro.fromPage <= safePages && Array.isArray(macro.sourceMicros)) {
      for (const sm of macro.sourceMicros) {
        if (sm.toPage <= safePages) {
          unpackedMicros.push(sm);
        }
      }
    }
  }

  // 3. Keep surviving micros <= safePages + unpacked surviving micros
  const nextMicros = sanitizeMicroJournalList([
    ...unpackedMicros,
    ...norm.microSummaries.filter((m) => m.toPage <= safePages),
  ]);
  const renumberedMacros = nextMacros.map((m, idx) => ({
    ...m,
    chapterIndex: idx + 1,
  }));
  const nextLastSummarized = computeJournalLastSummarizedPage(
    renumberedMacros,
    nextMicros,
    Math.min(norm.journalLastSummarizedPage, safePages),
  );

  return {
    workingScratchpad: nextPad,
    workingScratchpadByPage: nextByPage,
    microSummaries: nextMicros,
    macroSummaries: renumberedMacros,
    journalLastSummarizedPage: Math.min(nextLastSummarized, safePages),
  };
}

export function buildWorkingScratchpadPromptBlock(
  pad?: Partial<WorkingScratchpadState> | null,
  options?: {
    mcName?: string;
    fallbackMcLocation?: string;
    extendedVrMode?: boolean;
  },
): string {
  const clean = sanitizeWorkingScratchpad(pad);
  if (!hasWorkingScratchpadContent(clean)) return '';
  const mcLabel = options?.mcName?.trim()
    ? `${options.mcName.trim()}: `
    : '';
  const mcLineValue =
    clean.mcLocationAndStatus ||
    trimClean(options?.fallbackMcLocation || '', 200) ||
    'Giữ nguyên tại vị trí & hành động tuyến chính gần nhất';
  const showDualVrLayers = Boolean(
    options?.extendedVrMode || clean.vrLayer || clean.irlLayer,
  );
  const lines = [
    `[BẢNG NHÁP HIỆN TRƯỜNG (WORKING SCRATCHPAD${
      clean.lastTurnNumber ? ` · hết Trang ${clean.lastTurnNumber}` : ''
    }${options?.extendedVrMode ? ' · VRMMO SONG TẦNG' : ''}) — GHIM NGAY TRƯỚC LƯỢT MỚI]`,
    `[Vị trí & trạng thái nhân vật chính]: ${mcLabel}${mcLineValue}`,
    ...(showDualVrLayers
      ? [
          `[Tầng Trong Game (VR)]: ${
            clean.vrLayer ||
            `${mcLineValue}${
              clean.presentNpcs.length
                ? ` · Tổ đội/NPC đi cùng: ${clean.presentNpcs.join(', ')}`
                : ''
            }`
          }`,
          `[Tầng Đời Thực (IRL)]: ${
            clean.irlLayer ||
            'Chưa ghi nhận biến động mới ngoài đời thực (giữ nguyên trạng thái kết nối khoang/thiết bị VR, thời gian & tiền bạc ngoài đời gần nhất)'
          }`,
        ]
      : []),
    `a) Mục tiêu ngay trước mắt: ${clean.immediateGoal || 'Tiếp tục diễn biến tự nhiên theo tình huống hiện tại'}`,
    `b) Các NPC đang có mặt trực tiếp tại hiện trường: ${
      clean.presentNpcs.length
        ? clean.presentNpcs.join(', ')
        : 'Chưa ghi nhận NPC đứng cạnh (cảnh riêng / mới chuyển cảnh)'
    }`,
    `c) Vật phẩm / vũ khí vừa rút ra hoặc thay đổi: ${
      clean.activeItems.length ? clean.activeItems.join('; ') : 'Không có biến động mới'
    }`,
    `d) Lời hứa / kèo vừa chốt: ${
      clean.activePromises.length ? clean.activePromises.join('; ') : 'Chưa có giao kèo mới'
    }`,
  ];
  return lines.join('\n');
}

export function buildHierarchicalJournalPromptBlock(
  memory?: Partial<MemoryManagerConfig> | null,
  maxChars = MAX_JOURNAL_PROMPT_CHARS,
): string {
  if (!memory) return '';
  const macros = sanitizeMacroJournalList(memory.macroSummaries);
  const micros = sanitizeMicroJournalList(memory.microSummaries);
  if (!macros.length && !micros.length) return '';

  const header =
    '[SỔ NHẬT KÝ HÀNH TRÌNH (HIERARCHICAL ROLLING JOURNAL — BỐI CẢNH ĐÃ QUA NGOÀI 5 LƯỢT GẦN NHẤT)]';
  const sections: string[] = [];
  let remaining = Math.max(1200, maxChars - header.length - 80);

  // Micros (most recent compressed batches) get priority if ultra-long novel exceeds budget
  const microLines = micros.map((mi) => {
    const bulletStr = mi.bullets.map((b) => `  • ${b}`).join('\n');
    return `[Tr. ${mi.fromPage}–${mi.toPage}]\n${bulletStr}`;
  });
  const microSection =
    microLines.length > 0
      ? `▸ Diễn biến các chặng gần đây (nhóm 5 trang):\n${microLines.join('\n')}`
      : '';

  if (microSection) {
    remaining -= Math.min(remaining - 400, microSection.length + 12);
  }

  if (macros.length > 0) {
    const selectedMacroLines: string[] = [];
    // Always preserve Chapter 1 anchor + latest chapters from newest backward within budget
    const macroLines = macros.map(
      (m) =>
        `• [Chương ${m.chapterIndex} · Tr. ${m.fromPage}–${m.toPage}] ${m.title}: ${m.summary}`,
    );
    let usedMacroChars = 0;
    if (macroLines.length === 1) {
      selectedMacroLines.push(macroLines[0]);
    } else {
      const anchor = macroLines[0];
      selectedMacroLines.push(anchor);
      usedMacroChars += anchor.length + 1;
      const tailPicked: string[] = [];
      for (let i = macroLines.length - 1; i >= 1; i -= 1) {
        const line = macroLines[i];
        if (usedMacroChars + line.length + 1 > remaining && tailPicked.length >= 1) {
          break;
        }
        tailPicked.unshift(line);
        usedMacroChars += line.length + 1;
      }
      if (tailPicked.length < macroLines.length - 1) {
        selectedMacroLines.push('• [... Các chương giữa đã lưu gọn trong Sổ Nhật Ký ...]');
      }
      selectedMacroLines.push(...tailPicked);
    }
    sections.push(
      `▸ Tóm tắt các Chương đã qua (mỗi 25 trang):\n${selectedMacroLines.join('\n')}`,
    );
  }

  if (microSection) {
    sections.push(microSection);
  }

  return [header, ...sections].join('\n\n');
}

export function extractLocalWorkingScratchpad(options: {
  userText: string;
  assistantText: string;
  turnNumber: number;
  prevPad?: Partial<WorkingScratchpadState> | null;
  presentNpcsHint?: string[];
  knownNames?: string[];
  mcName?: string;
  isCutawayNpcScene?: boolean;
  defaultMcLocation?: string;
  extendedVrMode?: boolean;
  mvuState?: unknown;
}): WorkingScratchpadState {
  const {
    userText,
    assistantText,
    turnNumber,
    prevPad,
    presentNpcsHint = [],
    knownNames = [],
    isCutawayNpcScene = false,
    defaultMcLocation = '',
    extendedVrMode = false,
    mvuState,
  } = options;
  const prevClean = sanitizeWorkingScratchpad(prevPad);
  const cleanUser = String(userText || '').replace(/\s+/g, ' ').trim();
  const cleanAssistant = String(assistantText || '')
    .replace(
      /<(scene_audit|lk_cot|lk_mind|wave_mind|lk_parallel|wave_parallel|UpdateVariable|mvu_state|lk_choices|visual_memory|story_image_prompts)\b[^>]*>[\s\S]*?<\/\1>/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const combined = `${cleanUser} ${cleanAssistant}`.trim();

  // a) Immediate Goal
  const sentences = cleanAssistant
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);
  const goalCueSentence =
    sentences.find((s) =>
      /\b(?:phải|cần|muốn|tìm|đi\s+tới|chuẩn\s*bị|hẹn|quyết\s*định|tiến\s*vào|mục\s*tiêu|nhiệm\s*vụ)\b/i.test(
        s,
      ),
    ) ||
    sentences[sentences.length - 1] ||
    cleanUser;
  const immediateGoal = trimClean(
    goalCueSentence || prevClean.immediateGoal || 'Tiếp tục diễn biến hiện tại',
    200,
  );

  // MC Location & Ongoing Status (always preserved across cutaway NPC scenes)
  const cleanDefaultLoc = sanitizeMemoryLocation(defaultMcLocation, 90);
  let mcLocationAndStatus = prevClean.mcLocationAndStatus || '';
  if (isCutawayNpcScene) {
    if (!mcLocationAndStatus) {
      mcLocationAndStatus = trimClean(
        [
          cleanDefaultLoc ? `Tại ${cleanDefaultLoc}` : '',
          prevClean.immediateGoal
            ? `Đang tiếp tục: ${prevClean.immediateGoal}`
            : 'Đang ở tuyến chính (tách biệt với cảnh cắt)',
        ]
          .filter(Boolean)
          .join(' — '),
        220,
      );
    }
  } else {
    const tailAction = trimClean(
      sentences[sentences.length - 1] || cleanUser || immediateGoal,
      150,
    );
    const composedStatus = [
      cleanDefaultLoc &&
      !normalizeMemoryTextKey(tailAction).includes(normalizeMemoryTextKey(cleanDefaultLoc))
        ? `Tại ${cleanDefaultLoc}`
        : '',
      tailAction,
    ]
      .filter(Boolean)
      .join(' — ');
    mcLocationAndStatus = trimClean(
      composedStatus || prevClean.mcLocationAndStatus || immediateGoal,
      220,
    );
  }

  // b) Present NPCs
  const detectedNpcs = detectMentionedEntities(
    combined,
    [...presentNpcsHint, ...knownNames],
    WORKING_SCRATCHPAD_MAX_NPCS,
  );
  const presentNpcs = sanitizeScratchpadShortList(
    presentNpcsHint.length > 0 ? presentNpcsHint : detectedNpcs,
    WORKING_SCRATCHPAD_MAX_NPCS,
    72,
  );

  // c) Active Items / Weapons changed or drawn
  const itemMatches =
    combined.match(
      /(?:rút|cầm|nắm|nhận|mở|đeo|tháo|trao|cất|tế\s*ra|sử\s*dụng|bật|mang)\s+(?:ra\s+|lấy\s+)?(?:chiếc\s+|thanh\s+|cây\s+|bộ\s+|viên\s+|túi\s+|lá\s+|cuốn\s+|hộp\s+)?[a-zA-ZÀ-ỹ0-9"“”'_-]+(?:\s+[a-zA-ZÀ-ỹ0-9"“”'_-]+){0,4}/gi,
    ) || [];
  const extractedItems = sanitizeScratchpadShortList(
    itemMatches.map((m) => trimClean(m, 80)),
    WORKING_SCRATCHPAD_MAX_ITEMS,
    95,
  );
  const activeItems =
    extractedItems.length > 0 ? extractedItems : prevClean.activeItems.slice(0, 4);

  // d) Active Promises / Deals
  const promiseCueSentences = sentences.filter((s) =>
    /\b(?:hứa|thề|giao\s*kèo|chốt\s*kèo|hẹn|đồng\s*ý|thỏa\s*thuận|cam\s*kết|trả\s*nợ|bồi\s*thường|điều\s*kiện|cá\s*cược)\b/i.test(
      s,
    ),
  );
  const activePromises = sanitizeScratchpadShortList(
    [...promiseCueSentences.map((s) => trimClean(s, 140)), ...prevClean.activePromises],
    WORKING_SCRATCHPAD_MAX_PROMISES,
    145,
  );

  // Dual-layer [Tầng Trong Game (VR)] & [Tầng Đời Thực (IRL)] for Extended VRMMO mode
  let vrLayer = prevClean.vrLayer || '';
  let irlLayer = prevClean.irlLayer || '';
  if (extendedVrMode) {
    const eid =
      mvuState &&
      typeof mvuState === 'object' &&
      (mvuState as Record<string, unknown>).eidolonVrmmo &&
      typeof (mvuState as Record<string, unknown>).eidolonVrmmo === 'object'
        ? ((mvuState as Record<string, unknown>).eidolonVrmmo as Record<string, unknown>)
        : null;
    const isLoggedOutCue =
      eid?.inGame === false ||
      /\b(?:đăng\s*xuất|thoát\s*game|rời\s*khoang\s*vr|tháo\s*mũ\s*vr|ngắt\s*kết\s*nối|ngoài\s*đời\s*thực)\b/i.test(
        combined,
      );
    const isLoggedInCue =
      eid?.inGame === true ||
      /\b(?:đăng\s*nhập|vào\s*game|trong\s*game|phó\s*bản|tông\s*môn|bản\s*đồ|tổ\s*đội|bang\s*hội|nhiệm\s*vụ)\b/i.test(
        combined,
      );
    const vrLocFromMvu =
      (typeof eid?.currentLocation === 'string' && eid.currentLocation.trim()) ||
      (typeof eid?.starterVillage === 'string' && eid.starterVillage.trim()) ||
      cleanDefaultLoc;
    const irlLocFromMvu =
      typeof eid?.realWorldLocation === 'string' ? eid.realWorldLocation.trim() : '';
    const irlCashFromMvu =
      typeof eid?.realCashLabel === 'string' ? eid.realCashLabel.trim() : '';
    const irlDateFromMvu =
      typeof eid?.realDateLabel === 'string' ? eid.realDateLabel.trim() : '';

    if (!isCutawayNpcScene && (!isLoggedOutCue || !vrLayer)) {
      const vrParts = [
        vrLocFromMvu ? `Vị trí VR: ${vrLocFromMvu}` : '',
        !isLoggedOutCue && immediateGoal ? `Mục tiêu/nhiệm vụ: ${immediateGoal}` : '',
        !isLoggedOutCue && presentNpcs.length
          ? `Tổ đội/NPC đi cùng: ${presentNpcs.join(', ')}`
          : '',
      ].filter(Boolean);
      if (vrParts.length > 0) {
        vrLayer = trimClean(vrParts.join(' · '), 460);
      }
    }
    if (!vrLayer) {
      vrLayer = trimClean(
        prevClean.vrLayer ||
          mcLocationAndStatus ||
          'Chưa ghi nhận chi tiết vị trí/nhiệm vụ trong game VR',
        460,
      );
    }

    const irlCueSentence = sentences.find((s) =>
      /\b(?:đăng\s*xuất|khoang\s*vr|thiết\s*bị\s*vr|đời\s*thực|tiền\s*mặt|ngân\s*hàng|tiền\s*thuê|công\s*việc|cuộc\s*hẹn|điện\s*thoại|bệnh\s*viện|gia\s*đình)\b/i.test(
        s,
      ),
    );
    const connState = isLoggedOutCue
      ? 'Đã đăng xuất khỏi khoang/thiết bị VR (đang ở ngoài đời thực)'
      : isLoggedInCue
        ? 'Đang online kết nối trong khoang/thiết bị VR'
        : '';
    const irlParts = [
      connState,
      irlLocFromMvu ? `Nơi ở/vị trí IRL: ${irlLocFromMvu}` : '',
      irlDateFromMvu ? `Thời gian IRL: ${irlDateFromMvu}` : '',
      irlCashFromMvu ? `Tài chính IRL: ${irlCashFromMvu}` : '',
      !isCutawayNpcScene && irlCueSentence
        ? trimClean(irlCueSentence, 180)
        : '',
    ].filter(Boolean);
    if (irlParts.length > 0) {
      irlLayer = trimClean(irlParts.join(' · '), 460);
    } else if (!irlLayer) {
      irlLayer =
        'Đang kết nối trong khoang/thiết bị VR · Chưa ghi nhận cuộc hẹn/biến động đời thực mới';
    }
  }

  return sanitizeWorkingScratchpad({
    mcLocationAndStatus,
    ...(extendedVrMode ? { vrLayer, irlLayer } : {}),
    immediateGoal,
    presentNpcs,
    activeItems,
    activePromises,
    lastTurnNumber: turnNumber,
    updatedAt: Date.now(),
  });
}

export function buildLocalMicroJournalEntry(options: {
  fromPage: number;
  toPage: number;
  turns: Turn[];
  knownNames?: string[];
  extendedVrMode?: boolean;
}): MicroJournalEntry {
  const {
    fromPage,
    toPage,
    turns,
    knownNames = [],
    extendedVrMode = false,
  } = options;
  const maxBullets = extendedVrMode ? 8 : 6;
  const maxBulletChars = extendedVrMode ? 740 : 680;
  const slice = turns.slice(Math.max(0, fromPage - 1), Math.max(0, toPage));
  const bullets: string[] = [];
  const allActors = new Set<string>();
  for (let i = 0; i < slice.length; i += 1) {
    const t = slice[i];
    if (!t) continue;
    const pageNum = fromPage + i;
    const cleanAssist = extractCompleteSentencesBlock(
      t.assistant || '',
      extendedVrMode ? 280 : 220,
      extendedVrMode ? 520 : 380,
    );
    const cleanUser = String(t.user || '')
      .replace(/^(?:Hành động(?:\s+người\s+chơi)?|Diễn biến)\s*:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    for (const name of detectMentionedEntities(`${cleanUser} ${cleanAssist}`, knownNames, 8)) {
      allActors.add(name);
    }
    if (bullets.length < maxBullets - 1 && (cleanAssist || cleanUser)) {
      const body = cleanAssist || extractCompleteSentencesBlock(cleanUser, 140, 260);
      if (body) {
        bullets.push(`Trang ${pageNum}: ${body}`);
      }
    }
  }
  if (allActors.size > 0 && bullets.length < maxBullets) {
    bullets.push(`Nhân vật xuất hiện trong chặng: ${Array.from(allActors).slice(0, 10).join(', ')}.`);
  }
  if (!bullets.length) {
    bullets.push(`Diễn biến chặng Trang ${fromPage}–${toPage}.`);
  }
  return {
    id: `micro_${fromPage}_${toPage}_${Date.now()}`,
    fromPage,
    toPage,
    bullets: bullets.slice(0, maxBullets).map((b) => trimClean(b, maxBulletChars)),
    createdAt: Date.now(),
  };
}

export function buildLocalMacroChapterSummary(options: {
  chapterIndex: number;
  sourceMicros: MicroJournalEntry[];
  extendedVrMode?: boolean;
}): MacroJournalEntry {
  const ordered = [...options.sourceMicros].sort(
    (a, b) => a.fromPage - b.fromPage,
  );
  const fromPage = ordered[0]?.fromPage || 1;
  const toPage = ordered[ordered.length - 1]?.toPage || fromPage;
  const bulletsPerMicro = options.extendedVrMode ? 8 : 4;
  const paragraphs = ordered
    .map((m) =>
      m.bullets
        .slice(0, bulletsPerMicro)
        .map((b) => b.trim())
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
    .join('\n\n');
  return {
    id: `macro_${options.chapterIndex}_${fromPage}_${toPage}_${Date.now()}`,
    chapterIndex: options.chapterIndex,
    fromPage,
    toPage,
    title: `Chương ${options.chapterIndex} (Tr. ${fromPage}–${toPage})`,
    summary: trimCleanMultiline(
      paragraphs || `Tổng hợp diễn biến từ Trang ${fromPage} đến Trang ${toPage}.`,
      options.extendedVrMode ? 6800 : 3600,
    ),
    sourceMicros: ordered,
    createdAt: Date.now(),
  };
}

// ============================================================================
// HYBRID LONG-TERM MEMORY SHARDS (INDEXEDDB `longTermMemories` + BM25 + VECTOR)
// ============================================================================

export interface LongTermMemorySearchHit {
  shard: LongTermMemoryShard;
  score: number;
  cosineScore: number;
  bm25Score: number;
  metadataBoost: number;
  source: 'hybrid' | 'bm25_keyword';
}

const NON_LOCATION_EXACT_KEYS = new Set([
  'that nghiep',
  'vo nghe',
  'khong nghe',
  'chua co viec',
  'lao dong tu do',
  'tu do',
  'tan tu',
  'sinh vien',
  'hoc sinh',
  'nhan vien',
  'cong nhan',
  'giao vien',
  'bac si',
  'ky su',
  'lap trinh vien',
  'tai xe',
  'shipper',
  'noi mon de tu',
  'ngoai mon de tu',
  'tap dich',
  'khong ro',
  'chua ro',
  'khong ro dia diem',
  'chua xac dinh',
  'khong co',
  'none',
  'null',
  'undefined',
  'n a',
]);

export function isInvalidProfessionOrStatusLocation(
  raw?: string | null,
): boolean {
  const str = String(raw || '').trim();
  if (!str) return true;
  const stripped = str
    .replace(
      /^(?:Vị\s*trí(?:\s*hiện\s*tại)?|Địa\s*điểm(?:\s*hiện\s*tại)?|Nơi\s*ở|Khu\s*vực(?:\s*hiện\s*tại)?|Nghề\s*nghiệp|Thân\s*phận|Chức\s*nghiệp)\s*[:：]\s*/i,
      '',
    )
    .trim();
  const norm = normalizeMemoryTextKey(stripped);
  if (!norm || norm.length < 2) return true;
  if (NON_LOCATION_EXACT_KEYS.has(norm)) return true;
  if (
    /^(?:nghe\s+nghiep|than\s+phan|chuc\s+nghiep|cong\s+viec)\b/.test(
      normalizeMemoryTextKey(str),
    )
  ) {
    return true;
  }
  if (/^that\s+nghiep\b/.test(norm)) return true;
  return false;
}

export function sanitizeMemoryLocation(
  raw?: string | null,
  maxLen = 88,
): string {
  const rawStr = String(raw || '')
    .replace(
      /^(?:Vị\s*trí(?:\s*hiện\s*tại)?|Địa\s*điểm(?:\s*hiện\s*tại)?|Nơi\s*ở|Khu\s*vực(?:\s*hiện\s*tại)?)\s*[:：]\s*/i,
      '',
    )
    .replace(
      /\s*\|\s*(?:Nghề\s*nghiệp|Thân\s*phận|Chức\s*nghiệp|Cảnh\s*giới|Trạng\s*thái|Tài\s*sản)[\s\S]*$/i,
      '',
    )
    .trim();
  const cleaned = trimClean(rawStr, maxLen);
  if (!cleaned || isInvalidProfessionOrStatusLocation(cleaned)) return '';
  return cleaned;
}

function readLocationCandidateFromMvuObject(mvuObj: unknown): string {
  if (!mvuObj || typeof mvuObj !== 'object') return '';
  const m = mvuObj as Record<string, unknown>;
  const candidates: unknown[] = [];

  const eid =
    m.eidolonVrmmo && typeof m.eidolonVrmmo === 'object'
      ? (m.eidolonVrmmo as Record<string, unknown>)
      : null;
  if (eid) {
    if (eid.inGame === false) {
      candidates.push(
        eid.realWorldLocation,
        eid.currentLocation,
        eid.location,
        eid.starterVillage,
      );
    } else {
      candidates.push(
        eid.currentLocation,
        eid.location,
        eid.currentZone,
        eid.zone,
        eid.area,
        eid.starterVillage,
        eid.sect,
        eid.realWorldLocation,
      );
    }
  }

  for (const subKey of [
    'vitals',
    'worldState',
    'differentLife',
    'realWorldSim',
    'apocalypse',
    'kairoStudio',
    'xianxia',
  ]) {
    const sub =
      m[subKey] && typeof m[subKey] === 'object'
        ? (m[subKey] as Record<string, unknown>)
        : null;
    if (sub) {
      candidates.push(
        sub.currentLocation,
        sub.location,
        sub.sceneLocation,
        sub.area,
        sub.region,
        sub.address,
      );
    }
  }

  candidates.push(
    m.currentLocation,
    m.location,
    m.sceneLocation,
    m.realWorldLocation,
  );

  for (const cand of candidates) {
    if (typeof cand !== 'string') continue;
    const valid = sanitizeMemoryLocation(cand, 88);
    if (valid) return valid;
  }
  return '';
}

export function extractLocationFromMvuState(
  mvuState: unknown,
  assistantText?: string,
): string {
  const fromObj = readLocationCandidateFromMvuObject(mvuState);
  if (fromObj) return fromObj;

  const rawAssist = String(assistantText || '');
  if (!rawAssist.trim()) return '';

  const mvuTagMatch = rawAssist.match(
    /<mvu_state\b[^>]*>([\s\S]*?)<\/mvu_state\s*>/i,
  );
  if (mvuTagMatch?.[1]) {
    try {
      const parsed = JSON.parse(mvuTagMatch[1].trim());
      const fromTag = readLocationCandidateFromMvuObject(parsed);
      if (fromTag) return fromTag;
    } catch {
      // ignore malformed mvu_state JSON in raw text
    }
  }

  const hudLocMatch = rawAssist.match(
    /(?:^|\n)\s*📍\s*(?:Vị\s*trí(?:\s*hiện\s*tại)?|Địa\s*điểm(?:\s*hiện\s*tại)?|Nơi\s*ở|Khu\s*vực(?:\s*hiện\s*tại)?)\s*[:：]\s*([^\n]+)/i,
  );
  if (hudLocMatch?.[1]) {
    const cleanHudLoc = sanitizeMemoryLocation(hudLocMatch[1], 88);
    if (cleanHudLoc) return cleanHudLoc;
  }

  return '';
}

export function sanitizeLongTermMemoryShard(
  raw: Partial<LongTermMemoryShard> | null | undefined,
  fallbackSessionId = '',
): LongTermMemoryShard | null {
  if (!raw || typeof raw !== 'object') return null;
  const content = trimClean(String(raw.content || ''), 1600);
  if (content.length < 8) return null;
  const pageNumber =
    typeof raw.pageNumber === 'number' && Number.isFinite(raw.pageNumber)
      ? Math.max(1, Math.floor(raw.pageNumber))
      : 1;
  const sessionId = String(raw.sessionId || fallbackSessionId || '').trim();
  const location = sanitizeMemoryLocation(raw.location, 88) || undefined;
  const npcs = sanitizeEntityList(raw.npcs, 8);
  const rawKeywords = Array.isArray(raw.keywords)
    ? raw.keywords
        .map((k) => trimClean(String(k || '').replace(/^#/, ''), 48))
        .filter((k) => isValidProperKeywordCandidate(k))
    : [];
  const dedupedRawKw: string[] = [];
  const kwSeen = new Set<string>();
  for (const k of rawKeywords) {
    const nk = normalizeMemoryTextKey(k);
    if (!nk || kwSeen.has(nk)) continue;
    kwSeen.add(nk);
    dedupedRawKw.push(k);
    if (dedupedRawKw.length >= 8) break;
  }
  const keywords =
    dedupedRawKw.length > 0
      ? dedupedRawKw
      : extractProperNounKeywords(
          `${location || ''} ${content}`,
          npcs,
          6,
        );
  const impRaw =
    typeof raw.importance === 'number' && Number.isFinite(raw.importance)
      ? Math.round(raw.importance)
      : 3;
  const importance = Math.min(5, Math.max(1, impRaw)) as LongTermShardImportance;
  const vector = Array.isArray(raw.vector)
    ? raw.vector.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : undefined;
  const nowTs = Date.now();
  return {
    id:
      String(raw.id || '').trim() ||
      `ltm_${pageNumber}_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
    sessionId,
    pageNumber,
    content,
    ...(location ? { location } : {}),
    ...(npcs.length > 0 ? { npcs } : {}),
    ...(keywords.length > 0 ? { keywords } : {}),
    importance,
    ...(vector && vector.length > 0 ? { vector } : {}),
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : nowTs,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : nowTs,
  };
}

export function sanitizeLongTermShardList(
  raw: unknown,
  fallbackSessionId = '',
): LongTermMemoryShard[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, LongTermMemoryShard>();
  for (const item of raw) {
    const clean = sanitizeLongTermMemoryShard(
      item as Partial<LongTermMemoryShard>,
      fallbackSessionId,
    );
    if (!clean) continue;
    const prev = byId.get(clean.id);
    if (!prev || (clean.updatedAt || 0) >= (prev.updatedAt || 0)) {
      byId.set(clean.id, clean);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => a.pageNumber - b.pageNumber || (a.createdAt || 0) - (b.createdAt || 0))
    .slice(-MAX_LONG_TERM_SHARDS_PER_SESSION);
}

export function stripVectorsFromLongTermShards(
  shards: LongTermMemoryShard[],
): LongTermMemoryShard[] {
  return (shards || []).map((s) => {
    if (!s.vector) return s;
    const copy = { ...s };
    delete copy.vector;
    return copy;
  });
}

export function mergeLongTermShardsWithFallback(
  primary: LongTermMemoryShard[],
  secondary: LongTermMemoryShard[],
  sessionId = '',
): LongTermMemoryShard[] {
  const map = new Map<string, LongTermMemoryShard>();
  for (const s of [...(secondary || []), ...(primary || [])]) {
    const clean = sanitizeLongTermMemoryShard(s, sessionId);
    if (!clean) continue;
    const prev = map.get(clean.id);
    if (!prev) {
      map.set(clean.id, clean);
    } else {
      const mergedVec =
        clean.vector && clean.vector.length > 0 ? clean.vector : prev.vector;
      const useNewer = (clean.updatedAt || 0) >= (prev.updatedAt || 0);
      map.set(clean.id, {
        ...(useNewer ? clean : prev),
        ...(mergedVec && mergedVec.length > 0 ? { vector: mergedVec } : {}),
      });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => a.pageNumber - b.pageNumber || (a.createdAt || 0) - (b.createdAt || 0))
    .slice(-MAX_LONG_TERM_SHARDS_PER_SESSION);
}

export async function getLongTermMemoriesBySession(
  sessionId: string,
): Promise<LongTermMemoryShard[]> {
  const cleanSession = String(sessionId || '').trim();
  if (!cleanSession) return [];

  const db = await openVectorRagDatabase();
  if (!db || !db.objectStoreNames.contains(LONG_TERM_MEMORIES_STORE_NAME)) {
    return Array.from(memoryFallbackLongTermStore.values())
      .filter((s) => s.sessionId === cleanSession)
      .sort((a, b) => a.pageNumber - b.pageNumber || a.createdAt - b.createdAt);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LONG_TERM_MEMORIES_STORE_NAME, 'readonly');
      const store = tx.objectStore(LONG_TERM_MEMORIES_STORE_NAME);
      const req = store.indexNames.contains('sessionId')
        ? store.index('sessionId').getAll(cleanSession)
        : store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result)
          ? (req.result as LongTermMemoryShard[]).filter(
              (r) => !r?.sessionId || r.sessionId === cleanSession,
            )
          : [];
        const sanitized = sanitizeLongTermShardList(rows, cleanSession);
        for (const item of sanitized) {
          memoryFallbackLongTermStore.set(item.id, item);
        }
        resolve(sanitized);
      };
      req.onerror = () =>
        resolve(
          Array.from(memoryFallbackLongTermStore.values())
            .filter((s) => s.sessionId === cleanSession)
            .sort((a, b) => a.pageNumber - b.pageNumber || a.createdAt - b.createdAt),
        );
    } catch {
      resolve([]);
    }
  });
}

export async function upsertLongTermMemoryShards(
  shards: LongTermMemoryShard[],
): Promise<void> {
  const valid = sanitizeLongTermShardList(shards);
  if (!valid.length) return;

  for (const item of valid) {
    if (!item.sessionId) continue;
    memoryFallbackLongTermStore.set(item.id, item);
  }

  const db = await openVectorRagDatabase();
  if (!db || !db.objectStoreNames.contains(LONG_TERM_MEMORIES_STORE_NAME)) {
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LONG_TERM_MEMORIES_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LONG_TERM_MEMORIES_STORE_NAME);
      for (const item of valid) {
        if (!item.sessionId) continue;
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  // Mobile storage cap per session
  try {
    const sessionId = valid[0]?.sessionId;
    if (!sessionId) return;
    const all = await getLongTermMemoriesBySession(sessionId);
    if (all.length > MAX_LONG_TERM_SHARDS_PER_SESSION) {
      const byPriorityDesc = [...all].sort(
        (a, b) =>
          (b.importance || 3) - (a.importance || 3) ||
          b.pageNumber - a.pageNumber ||
          (b.updatedAt || 0) - (a.updatedAt || 0),
      );
      const toRemove = byPriorityDesc.slice(MAX_LONG_TERM_SHARDS_PER_SESSION);
      const tx = db.transaction(LONG_TERM_MEMORIES_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LONG_TERM_MEMORIES_STORE_NAME);
      for (const victim of toRemove) {
        store.delete(victim.id);
        memoryFallbackLongTermStore.delete(victim.id);
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

export async function deleteLongTermMemoryShardById(
  shardId: string,
): Promise<void> {
  const cleanId = String(shardId || '').trim();
  if (!cleanId) return;
  memoryFallbackLongTermStore.delete(cleanId);

  const db = await openVectorRagDatabase();
  if (!db || !db.objectStoreNames.contains(LONG_TERM_MEMORIES_STORE_NAME)) {
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LONG_TERM_MEMORIES_STORE_NAME, 'readwrite');
      tx.objectStore(LONG_TERM_MEMORIES_STORE_NAME).delete(cleanId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteLongTermMemoriesFromPage(
  sessionId: string,
  fromPageNumber: number,
): Promise<void> {
  const cleanSession = String(sessionId || '').trim();
  const minPage = Math.max(1, Math.floor(fromPageNumber || 1));
  if (!cleanSession) return;

  for (const [id, item] of memoryFallbackLongTermStore.entries()) {
    if (item.sessionId === cleanSession && item.pageNumber >= minPage) {
      memoryFallbackLongTermStore.delete(id);
    }
  }

  const db = await openVectorRagDatabase();
  if (!db || !db.objectStoreNames.contains(LONG_TERM_MEMORIES_STORE_NAME)) {
    return;
  }

  const existing = await getLongTermMemoriesBySession(cleanSession);
  const victims = existing.filter((s) => s.pageNumber >= minPage);
  if (!victims.length) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LONG_TERM_MEMORIES_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LONG_TERM_MEMORIES_STORE_NAME);
      for (const victim of victims) {
        store.delete(victim.id);
        memoryFallbackLongTermStore.delete(victim.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteLongTermMemoriesInRange(
  sessionId: string,
  fromPageInclusive: number,
  toPageInclusive: number,
): Promise<void> {
  const cleanSession = String(sessionId || '').trim();
  const minPage = Math.max(1, Math.floor(fromPageInclusive || 1));
  const maxPage = Math.max(minPage, Math.floor(toPageInclusive || minPage));
  if (!cleanSession) return;

  for (const [id, item] of memoryFallbackLongTermStore.entries()) {
    if (
      item.sessionId === cleanSession &&
      item.pageNumber >= minPage &&
      item.pageNumber <= maxPage
    ) {
      memoryFallbackLongTermStore.delete(id);
    }
  }

  const db = await openVectorRagDatabase();
  if (!db || !db.objectStoreNames.contains(LONG_TERM_MEMORIES_STORE_NAME)) {
    return;
  }

  const existing = await getLongTermMemoriesBySession(cleanSession);
  const victims = existing.filter(
    (s) => s.pageNumber >= minPage && s.pageNumber <= maxPage,
  );
  if (!victims.length) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LONG_TERM_MEMORIES_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LONG_TERM_MEMORIES_STORE_NAME);
      for (const victim of victims) {
        store.delete(victim.id);
        memoryFallbackLongTermStore.delete(victim.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function replaceSessionLongTermMemories(
  sessionId: string,
  shards: LongTermMemoryShard[],
): Promise<void> {
  const cleanSession = String(sessionId || '').trim();
  if (!cleanSession) return;

  await deleteLongTermMemoriesFromPage(cleanSession, 1);
  const normalized = sanitizeLongTermShardList(
    (shards || []).map((s) => ({ ...s, sessionId: cleanSession })),
    cleanSession,
  );
  if (normalized.length > 0) {
    await upsertLongTermMemoryShards(normalized);
  }
}

function tokenizeBm25Terms(text: string): string[] {
  const norm = normalizeMemoryTextKey(text);
  if (!norm) return [];
  const raw = norm.split(' ');
  const out: string[] = [];
  for (const tok of raw) {
    if (tok.length < 2 || STOP_WORDS.has(tok)) continue;
    out.push(tok);
  }
  return out;
}

export function hybridRetrieveLongTermMemories(options: {
  shards: LongTermMemoryShard[];
  queryText: string;
  queryVector?: number[] | null;
  maxPageInclusive: number;
  topK?: number;
  maxChars?: number;
}): LongTermMemorySearchHit[] {
  const {
    shards,
    queryText,
    queryVector,
    maxPageInclusive,
    topK = 4,
    maxChars = 2050,
  } = options;
  if (maxPageInclusive < 1 || !Array.isArray(shards) || shards.length === 0) {
    return [];
  }

  // Strictly restrict search to shards outside the 5-turn raw sliding window
  const eligible = shards.filter(
    (s) =>
      s &&
      typeof s.pageNumber === 'number' &&
      s.pageNumber >= 1 &&
      s.pageNumber <= maxPageInclusive &&
      s.content &&
      s.content.trim().length >= 8,
  );
  if (!eligible.length) return [];

  const qTerms = Array.from(new Set(tokenizeBm25Terms(queryText)));
  const normQueryPadded = ` ${normalizeMemoryTextKey(queryText)} `;
  const qVec = Array.isArray(queryVector) ? queryVector : [];

  // Precompute BM25 document frequency & average length over eligible corpus
  const docTokensList = eligible.map((s) =>
    tokenizeBm25Terms(
      [s.content, s.location || '', ...(s.npcs || []), ...(s.keywords || [])].join(' '),
    ),
  );
  const N = eligible.length;
  const avgDl =
    docTokensList.reduce((sum, arr) => sum + arr.length, 0) / Math.max(1, N);
  const dfMap = new Map<string, number>();
  for (const docTerms of docTokensList) {
    const uniq = new Set(docTerms);
    for (const term of qTerms) {
      if (uniq.has(term)) {
        dfMap.set(term, (dfMap.get(term) || 0) + 1);
      }
    }
  }

  const k1 = 1.2;
  const b = 0.75;
  const scored: LongTermMemorySearchHit[] = [];

  for (let i = 0; i < eligible.length; i += 1) {
    const shard = eligible[i];
    const docTerms = docTokensList[i];
    const dl = Math.max(1, docTerms.length);
    const tfMap = new Map<string, number>();
    for (const term of docTerms) {
      tfMap.set(term, (tfMap.get(term) || 0) + 1);
    }

    let rawBm25 = 0;
    for (const term of qTerms) {
      const tf = tfMap.get(term) || 0;
      if (tf === 0) continue;
      const df = dfMap.get(term) || 0;
      const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);
      const tfNorm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / Math.max(1, avgDl)));
      rawBm25 += idf * tfNorm;
    }
    const bm25Score = rawBm25 > 0 ? rawBm25 / (rawBm25 + 2.2) : 0;

    // Exact metadata / proper-noun / location / NPC / keyword boost
    let metaPoints = 0;
    const metaTags = [
      shard.location || '',
      ...(shard.npcs || []),
      ...(shard.keywords || []),
    ];
    for (const tag of metaTags) {
      const cleanTag = normalizeMemoryTextKey(tag);
      if (cleanTag.length < 2) continue;
      if (normQueryPadded.includes(` ${cleanTag} `)) {
        metaPoints += cleanTag.includes(' ') ? 0.36 : 0.22;
      } else if (cleanTag.length >= 4 && normQueryPadded.includes(cleanTag)) {
        metaPoints += 0.16;
      }
    }
    const metadataBoost = Math.min(1, metaPoints);

    const hasComparableVector =
      qVec.length > 0 &&
      Array.isArray(shard.vector) &&
      shard.vector.length === qVec.length;
    const cosineScore = hasComparableVector
      ? Math.max(0, Math.min(1, cosineSimilarity(qVec, shard.vector!)))
      : 0;

    const impNorm = Math.min(5, Math.max(1, shard.importance || 3)) / 5;
    const combinedScore = hasComparableVector && cosineScore > 0
      ? cosineScore * 0.50 + bm25Score * 0.28 + metadataBoost * 0.14 + impNorm * 0.08
      : bm25Score * 0.56 + metadataBoost * 0.30 + impNorm * 0.14;

    const passesRelevanceGate = hasComparableVector
      ? cosineScore >= 0.52 || bm25Score >= 0.22 || metadataBoost >= 0.20
      : bm25Score >= 0.18 || metadataBoost >= 0.20;

    if (!passesRelevanceGate) continue;

    scored.push({
      shard,
      score: combinedScore,
      cosineScore,
      bm25Score,
      metadataBoost,
      source: hasComparableVector && cosineScore > 0 ? 'hybrid' : 'bm25_keyword',
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      (b.shard.importance || 3) - (a.shard.importance || 3) ||
      b.shard.pageNumber - a.shard.pageNumber,
  );

  // Pack strictly topK shards within ~600 tokens (~2,050 chars)
  const picked: LongTermMemorySearchHit[] = [];
  let charAcc = 64;
  for (const hit of scored) {
    if (picked.length >= topK) break;
    const estLineChars =
      hit.shard.content.length +
      (hit.shard.location?.length || 0) +
      (hit.shard.npcs?.join(', ').length || 0) +
      42;
    if (picked.length > 0 && charAcc + estLineChars > maxChars) continue;
    picked.push(hit);
    charAcc += estLineChars;
  }
  return picked;
}

export function buildHybridLongTermRagPromptBlock(
  hits: LongTermMemorySearchHit[],
  options?: {
    maxItems?: number;
    maxShardChars?: number;
    extendedVrMode?: boolean;
  },
): string {
  if (!hits || hits.length === 0) return '';
  const maxItems = options?.maxItems ?? (options?.extendedVrMode ? 8 : 4);
  const maxShardChars =
    options?.maxShardChars ?? (options?.extendedVrMode ? 1350 : 820);
  const lines = hits.slice(0, maxItems).map((h) => {
    const s = h.shard;
    const locTag = s.location ? ` [${s.location}]` : '';
    const npcTag = s.npcs && s.npcs.length > 0 ? ` (${s.npcs.slice(0, 4).join(', ')})` : '';
    return `- [Tr. ${s.pageNumber}]${locTag}${npcTag}: ${trimClean(s.content, maxShardChars)}`;
  });
  return [
    options?.extendedVrMode
      ? `[KÝ ỨC DÀI HẠN ĐƯỢC GỢI NHỚ (CHẾ ĐỘ VRMMO MỞ RỘNG x2 · TOP ${Math.min(maxItems, hits.length)})]`
      : '[KÝ ỨC DÀI HẠN ĐƯỢC GỢI NHỚ]',
    options?.extendedVrMode
      ? '(Chuỗi nhiệm vụ ẩn, trang bị/pháp bảo & phẩm cấp, công pháp/kỹ năng, giao dịch, tổ đội/bang hội, danh vọng và quan hệ VR/IRL liên quan trực tiếp tới bối cảnh hiện tại):'
      : '(Các sự kiện, lời hứa, vật phẩm hoặc bí mật cũ liên quan trực tiếp tới bối cảnh/hành động hiện tại):',
    ...lines,
  ].join('\n');
}

// ============================================================================
// DYNAMIC CONTEXT-AWARE NPC DOSSIERS (LATEST IMPRESSION · SECRET · ROLLBACK)
// ============================================================================

export const MAX_DYNAMIC_NPC_DOSSIERS = 48;
export const MAX_NPC_SNAPSHOTS_PER_DOSSIER = 24;

export function sanitizeDynamicNpcDossier(
  raw: Partial<DynamicNpcDossier> | null | undefined,
): DynamicNpcDossier | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = trimClean(String(raw.name || ''), 64);
  if (!name || name.length < 2) return null;
  const latestImpression = trimClean(String(raw.latestImpression || ''), 220);
  const activeGoalOrSecret = trimClean(String(raw.activeGoalOrSecret || ''), 220);
  const resources = trimClean(String(raw.resources || ''), 220);
  const location = sanitizeMemoryLocation(raw.location, 220);
  const vrIdentityAndLocation = trimClean(
    String(raw.vrIdentityAndLocation || ''),
    240,
  );
  const irlIdentityAndLocation = trimClean(
    String(raw.irlIdentityAndLocation || ''),
    240,
  );
  if (
    !latestImpression &&
    !activeGoalOrSecret &&
    !resources &&
    !location &&
    !vrIdentityAndLocation &&
    !irlIdentityAndLocation
  ) {
    return null;
  }

  const lastSeenPage =
    typeof raw.lastSeenPage === 'number' && Number.isFinite(raw.lastSeenPage)
      ? Math.max(1, Math.floor(raw.lastSeenPage))
      : 1;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : Date.now();
  const snapshotsRaw = Array.isArray(raw.snapshotsByPage) ? raw.snapshotsByPage : [];
  const snapMap = new Map<number, NpcDossierSnapshot>();
  for (const snap of snapshotsRaw) {
    if (!snap || typeof snap !== 'object') continue;
    const p =
      typeof snap.pageNumber === 'number' && Number.isFinite(snap.pageNumber)
        ? Math.max(1, Math.floor(snap.pageNumber))
        : 0;
    if (!p) continue;
    const snapResources = trimClean(String(snap.resources || ''), 220);
    const snapLocation = sanitizeMemoryLocation(snap.location, 220);
    const snapVr = trimClean(String(snap.vrIdentityAndLocation || ''), 240);
    const snapIrl = trimClean(String(snap.irlIdentityAndLocation || ''), 240);
    snapMap.set(p, {
      pageNumber: p,
      latestImpression: trimClean(String(snap.latestImpression || ''), 220),
      activeGoalOrSecret: trimClean(String(snap.activeGoalOrSecret || ''), 220),
      ...(snapResources ? { resources: snapResources } : {}),
      ...(snapLocation ? { location: snapLocation } : {}),
      ...(snapVr ? { vrIdentityAndLocation: snapVr } : {}),
      ...(snapIrl ? { irlIdentityAndLocation: snapIrl } : {}),
    });
  }
  if (!snapMap.has(lastSeenPage)) {
    snapMap.set(lastSeenPage, {
      pageNumber: lastSeenPage,
      latestImpression,
      activeGoalOrSecret,
      ...(resources ? { resources } : {}),
      ...(location ? { location } : {}),
      ...(vrIdentityAndLocation ? { vrIdentityAndLocation } : {}),
      ...(irlIdentityAndLocation ? { irlIdentityAndLocation } : {}),
    });
  }
  const snapshotsByPage = Array.from(snapMap.values())
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .slice(-MAX_NPC_SNAPSHOTS_PER_DOSSIER);

  return {
    id:
      String(raw.id || '').trim() ||
      `npcd_${normalizeCharacterKey(name).replace(/\s+/g, '_').slice(0, 24)}`,
    name,
    latestImpression,
    activeGoalOrSecret,
    ...(resources ? { resources } : {}),
    ...(location ? { location } : {}),
    ...(vrIdentityAndLocation ? { vrIdentityAndLocation } : {}),
    ...(irlIdentityAndLocation ? { irlIdentityAndLocation } : {}),
    lastSeenPage,
    updatedAt,
    snapshotsByPage,
  };
}

export function sanitizeDynamicNpcDossierList(
  raw: unknown,
): DynamicNpcDossier[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, DynamicNpcDossier>();
  for (const item of raw) {
    const clean = sanitizeDynamicNpcDossier(item as Partial<DynamicNpcDossier>);
    if (!clean) continue;
    const key = normalizeCharacterKey(clean.name);
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || clean.lastSeenPage >= prev.lastSeenPage) {
      byKey.set(key, clean);
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => b.lastSeenPage - a.lastSeenPage || (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_DYNAMIC_NPC_DOSSIERS);
}

export function mergeUpdatedNpcDossiers(
  existing: DynamicNpcDossier[] | undefined,
  updates: Array<{
    name: string;
    latestImpression?: string;
    activeGoalOrSecret?: string;
    resources?: string;
    location?: string;
    vrIdentityAndLocation?: string;
    irlIdentityAndLocation?: string;
  }>,
  pageNumber: number,
): DynamicNpcDossier[] {
  const safePage = Math.max(1, Math.floor(pageNumber || 1));
  const byKey = new Map<string, DynamicNpcDossier>();
  for (const item of sanitizeDynamicNpcDossierList(existing || [])) {
    byKey.set(normalizeCharacterKey(item.name), item);
  }
  const nowTs = Date.now();
  for (const upd of updates || []) {
    const cleanName = trimClean(String(upd?.name || ''), 64);
    if (!cleanName || cleanName.length < 2) continue;
    const key = normalizeCharacterKey(cleanName);
    if (!key) continue;
    const prev = byKey.get(key);
    const nextImp =
      trimClean(String(upd.latestImpression || ''), 220) ||
      prev?.latestImpression ||
      '';
    const nextGoal =
      trimClean(String(upd.activeGoalOrSecret || ''), 220) ||
      prev?.activeGoalOrSecret ||
      '';
    const nextResources =
      trimClean(String(upd.resources || ''), 220) ||
      prev?.resources ||
      '';
    const nextLocation =
      sanitizeMemoryLocation(upd.location, 220) ||
      sanitizeMemoryLocation(prev?.location, 220) ||
      '';
    const nextVr =
      trimClean(String(upd.vrIdentityAndLocation || ''), 240) ||
      prev?.vrIdentityAndLocation ||
      '';
    const rawIrlCand = trimClean(String(upd.irlIdentityAndLocation || ''), 240);
    const isUnknownIrlPlaceholder =
      !rawIrlCand ||
      /^(?:chưa\s*(?:rõ|biết|tiết\s*lộ|hé\s*lộ)|không\s*(?:rõ|biết)|ẩn\s*danh|unknown|none|n\/a|-|—)/i.test(
        rawIrlCand,
      );
    const nextIrl =
      (!isUnknownIrlPlaceholder ? rawIrlCand : '') ||
      prev?.irlIdentityAndLocation ||
      '';
    if (
      !nextImp &&
      !nextGoal &&
      !nextResources &&
      !nextLocation &&
      !nextVr &&
      !nextIrl
    ) {
      continue;
    }

    const prevSnaps = Array.isArray(prev?.snapshotsByPage)
      ? [...prev.snapshotsByPage]
      : prev
        ? [
            {
              pageNumber: prev.lastSeenPage,
              latestImpression: prev.latestImpression,
              activeGoalOrSecret: prev.activeGoalOrSecret,
              ...(prev.resources ? { resources: prev.resources } : {}),
              ...(prev.location ? { location: prev.location } : {}),
              ...(prev.vrIdentityAndLocation
                ? { vrIdentityAndLocation: prev.vrIdentityAndLocation }
                : {}),
              ...(prev.irlIdentityAndLocation
                ? { irlIdentityAndLocation: prev.irlIdentityAndLocation }
                : {}),
            },
          ]
        : [];
    const filteredSnaps = prevSnaps.filter((s) => s.pageNumber !== safePage);
    filteredSnaps.push({
      pageNumber: safePage,
      latestImpression: nextImp,
      activeGoalOrSecret: nextGoal,
      ...(nextResources ? { resources: nextResources } : {}),
      ...(nextLocation ? { location: nextLocation } : {}),
      ...(nextVr ? { vrIdentityAndLocation: nextVr } : {}),
      ...(nextIrl ? { irlIdentityAndLocation: nextIrl } : {}),
    });
    filteredSnaps.sort((a, b) => a.pageNumber - b.pageNumber);

    byKey.set(key, {
      id: prev?.id || `npcd_${key.replace(/\s+/g, '_').slice(0, 24)}`,
      name: prev?.name || cleanName,
      latestImpression: nextImp,
      activeGoalOrSecret: nextGoal,
      ...(nextResources ? { resources: nextResources } : {}),
      ...(nextLocation ? { location: nextLocation } : {}),
      ...(nextVr ? { vrIdentityAndLocation: nextVr } : {}),
      ...(nextIrl ? { irlIdentityAndLocation: nextIrl } : {}),
      lastSeenPage: Math.max(prev?.lastSeenPage || 1, safePage),
      updatedAt: nowTs,
      snapshotsByPage: filteredSnaps.slice(-MAX_NPC_SNAPSHOTS_PER_DOSSIER),
    });
  }
  return Array.from(byKey.values())
    .sort((a, b) => b.lastSeenPage - a.lastSeenPage || (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_DYNAMIC_NPC_DOSSIERS);
}

export function rollbackNpcDossiersToPage(
  dossiers: DynamicNpcDossier[] | undefined,
  survivingPageCount: number,
): DynamicNpcDossier[] {
  const safeMaxPage = Math.max(0, Math.floor(survivingPageCount || 0));
  if (safeMaxPage === 0) return [];
  const next: DynamicNpcDossier[] = [];
  for (const item of sanitizeDynamicNpcDossierList(dossiers || [])) {
    const snaps = Array.isArray(item.snapshotsByPage) ? item.snapshotsByPage : [];
    const validSnaps = snaps
      .filter((s) => s.pageNumber <= safeMaxPage)
      .sort((a, b) => a.pageNumber - b.pageNumber);
    if (validSnaps.length > 0) {
      const latest = validSnaps[validSnaps.length - 1];
      const nextResources = latest.resources ?? item.resources;
      const nextLocation = latest.location ?? item.location;
      const nextVr = latest.vrIdentityAndLocation ?? item.vrIdentityAndLocation;
      const nextIrl = latest.irlIdentityAndLocation ?? item.irlIdentityAndLocation;
      next.push({
        ...item,
        latestImpression: latest.latestImpression || item.latestImpression,
        activeGoalOrSecret: latest.activeGoalOrSecret || item.activeGoalOrSecret,
        ...(nextResources ? { resources: nextResources } : {}),
        ...(nextLocation ? { location: nextLocation } : {}),
        ...(nextVr ? { vrIdentityAndLocation: nextVr } : {}),
        ...(nextIrl ? { irlIdentityAndLocation: nextIrl } : {}),
        lastSeenPage: latest.pageNumber,
        snapshotsByPage: validSnaps.slice(-MAX_NPC_SNAPSHOTS_PER_DOSSIER),
      });
    } else if (item.lastSeenPage <= safeMaxPage) {
      next.push(item);
    }
  }
  return next;
}

export function reindexNpcDossiersOnPageDelete(
  dossiers: DynamicNpcDossier[] | undefined,
  deletedPageNumber: number,
): DynamicNpcDossier[] {
  const delPage = Math.max(1, Math.floor(deletedPageNumber || 1));
  const next: DynamicNpcDossier[] = [];
  for (const item of sanitizeDynamicNpcDossierList(dossiers || [])) {
    const snaps = (item.snapshotsByPage || [])
      .filter((s) => s.pageNumber !== delPage)
      .map((s) => ({
        ...s,
        pageNumber: s.pageNumber > delPage ? s.pageNumber - 1 : s.pageNumber,
      }))
      .sort((a, b) => a.pageNumber - b.pageNumber);
    if (snaps.length > 0) {
      const latest = snaps[snaps.length - 1];
      const nextResources = latest.resources ?? item.resources;
      const nextLocation = latest.location ?? item.location;
      const nextVr = latest.vrIdentityAndLocation ?? item.vrIdentityAndLocation;
      const nextIrl = latest.irlIdentityAndLocation ?? item.irlIdentityAndLocation;
      next.push({
        ...item,
        latestImpression: latest.latestImpression || item.latestImpression,
        activeGoalOrSecret: latest.activeGoalOrSecret || item.activeGoalOrSecret,
        ...(nextResources ? { resources: nextResources } : {}),
        ...(nextLocation ? { location: nextLocation } : {}),
        ...(nextVr ? { vrIdentityAndLocation: nextVr } : {}),
        ...(nextIrl ? { irlIdentityAndLocation: nextIrl } : {}),
        lastSeenPage: latest.pageNumber,
        snapshotsByPage: snaps.slice(-MAX_NPC_SNAPSHOTS_PER_DOSSIER),
      });
    } else if (item.lastSeenPage !== delPage) {
      next.push({
        ...item,
        lastSeenPage:
          item.lastSeenPage > delPage ? item.lastSeenPage - 1 : item.lastSeenPage,
      });
    }
  }
  return next;
}

export function ensureNpcRouteShardPrefix(
  content: string,
  focusNpcName?: string,
): string {
  const cleanContent = trimClean(String(content || ''), 1600);
  if (!cleanContent) return '';
  const existingMatch = cleanContent.match(/^\[Tuyến NPC:\s*([^\]]+)\]\s*(.*)$/i);
  if (existingMatch) {
    const existingNpc = trimClean(existingMatch[1] || '', 64);
    const body = trimClean(existingMatch[2] || '', 1500);
    if (existingNpc && body) {
      return trimClean(`[Tuyến NPC: ${existingNpc}] ${body}`, 1600);
    }
    return cleanContent;
  }
  const cleanNpc = trimClean(String(focusNpcName || ''), 64);
  if (!cleanNpc) return cleanContent;
  return trimClean(`[Tuyến NPC: ${cleanNpc}] ${cleanContent}`, 1600);
}

export function buildLocalPageShardsFallback(options: {
  sessionId: string;
  pageNumber: number;
  userText: string;
  assistantText: string;
  knownNames?: string[];
  defaultLocation?: string;
  mvuState?: unknown;
  isCutawayNpcScene?: boolean;
  cutawayNpcName?: string;
  extendedVrMode?: boolean;
}): LongTermMemoryShard[] {
  const cleanAssistantRaw = String(options.assistantText || '')
    .replace(/<(scene_audit|lk_cot|lk_mind|wave_mind|lk_parallel|wave_parallel|UpdateVariable|mvu_state|lk_choices|visual_memory|story_image_prompts)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/\[Thế giới song song\][\s\S]*$/i, ' ')
    .replace(/(?:^|\n)\s*[🎮⛰️📊🗡️🛡️👥💰🎒📍][^\n]*$/gm, ' ')
    .replace(/(?:^|\n|\s)(?:Hành động(?:\s+người\s+chơi)?|Diễn biến)\s*:\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanUserRaw = String(options.userText || '')
    .replace(/^(?:Hành động(?:\s+người\s+chơi)?|Diễn biến)\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanAssistantRaw && !cleanUserRaw) return [];

  const resolvedLocation =
    sanitizeMemoryLocation(options.defaultLocation, 88) ||
    extractLocationFromMvuState(options.mvuState, options.assistantText) ||
    '';

  const combined = `${cleanUserRaw} ${cleanAssistantRaw}`;
  const npcs = detectMentionedEntities(combined, options.knownNames || [], 6);
  const resolvedFocusNpc =
    trimClean(String(options.cutawayNpcName || ''), 64) ||
    (options.isCutawayNpcScene ? npcs[0] || 'Nhân vật phụ' : '');
  const mergedNpcs = sanitizeEntityList(
    resolvedFocusNpc ? [resolvedFocusNpc, ...npcs] : npcs,
    8,
  );

  // Build proportional complete-sentence shards:
  // Normal: ~3-5 sentences, < 1500w -> 2 shards; >= 1500w -> 3-4 shards
  // Extended VRMMO: 4-6 shards, each 4-6 complete sentences
  const sourceText =
    cleanAssistantRaw.length >= 60
      ? cleanAssistantRaw
      : `${cleanUserRaw}. ${cleanAssistantRaw}`.trim();
  const isExtVr = Boolean(options.extendedVrMode);
  const { wordCount, minShards, maxShards } = resolveTargetShardRangeForPage(
    sourceText,
    { extendedVrMode: isExtVr },
  );
  const desiredShards = isExtVr
    ? wordCount >= 1800
      ? maxShards
      : wordCount >= 900
        ? Math.min(maxShards, minShards + 1)
        : minShards
    : wordCount >= 2200
      ? maxShards
      : wordCount >= 1500
        ? minShards
        : 2;

  const allSentences = sourceText
    .split(/(?<=[.!?…]["”’»)]*)\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);

  const segments: string[] = [];
  const seenSegKeys = new Set<string>();
  const pushSegment = (seg: string) => {
    const trimmed = seg.trim();
    if (trimmed.length < 24) return;
    const key = normalizeMemoryTextKey(trimmed);
    if (!key || seenSegKeys.has(key)) return;
    seenSegKeys.add(key);
    segments.push(trimmed);
  };

  const minSentPerShard = isExtVr ? 4 : 3;
  const maxSentPerShard = isExtVr ? 6 : 5;
  const maxCharsPerShard = isExtVr ? 1050 : 680;

  if (allSentences.length >= desiredShards * minSentPerShard) {
    const step = allSentences.length / desiredShards;
    for (let i = 0; i < desiredShards; i += 1) {
      const startIdx = Math.floor(i * step);
      const endIdx = Math.min(allSentences.length, Math.floor((i + 1) * step));
      const sliceSentences = allSentences.slice(
        startIdx,
        Math.max(startIdx + minSentPerShard, endIdx),
      );
      let acc = '';
      let count = 0;
      for (const s of sliceSentences) {
        const cand = acc ? `${acc} ${s}` : s;
        if (
          count >= maxSentPerShard ||
          (count >= minSentPerShard && cand.length > maxCharsPerShard)
        ) {
          break;
        }
        acc = cand;
        count += 1;
      }
      if (acc) pushSegment(acc);
    }
  } else if (allSentences.length >= 2) {
    const chunkCount = Math.min(desiredShards, allSentences.length);
    const step = allSentences.length / chunkCount;
    for (let i = 0; i < chunkCount; i += 1) {
      const startIdx = Math.floor(i * step);
      const endIdx = Math.min(
        allSentences.length,
        Math.max(startIdx + 1, Math.floor((i + 1) * step)),
      );
      const joined = allSentences.slice(startIdx, endIdx).join(' ');
      if (joined) pushSegment(joined);
    }
  }

  if (segments.length === 0) {
    const fallbackSeg = extractCompleteSentencesBlock(
      sourceText,
      isExtVr ? 520 : 400,
      isExtVr ? 1050 : 680,
    );
    if (fallbackSeg.length >= 12) pushSegment(fallbackSeg);
  }
  if (segments.length === 0) return [];

  const outShards: LongTermMemoryShard[] = [];
  for (let idx = 0; idx < segments.length; idx += 1) {
    let content = segments[idx];
    if (options.isCutawayNpcScene && resolvedFocusNpc) {
      content = ensureNpcRouteShardPrefix(content, resolvedFocusNpc);
    }
    const segNpcs = detectMentionedEntities(content, mergedNpcs, 6);
    const effectiveNpcs = segNpcs.length > 0 ? segNpcs : mergedNpcs;
    const shard = sanitizeLongTermMemoryShard(
      {
        id: `ltm_${options.sessionId.slice(-12)}_p${options.pageNumber}_${idx}`,
        sessionId: options.sessionId,
        pageNumber: options.pageNumber,
        content,
        ...(resolvedLocation ? { location: resolvedLocation } : {}),
        npcs: effectiveNpcs,
        keywords: extractProperNounKeywords(
          `${resolvedLocation} ${content}`.trim(),
          effectiveNpcs,
          isExtVr ? 7 : 5,
        ),
        importance: effectiveNpcs.length > 0 ? 3 : 2,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      options.sessionId,
    );
    if (shard) outShards.push(shard);
  }
  return outShards;
}

export function filterContextAwareNpcDossiers(options: {
  dossiers: DynamicNpcDossier[] | undefined;
  presentNpcNames: string[];
  recentTurnsForLast3Pages: Turn[];
  currentActionText: string;
  retrievedShards: LongTermMemoryShard[];
  currentPageNumber: number;
  mcName?: string;
  maxActive?: number;
}): DynamicNpcDossier[] {
  const list = sanitizeDynamicNpcDossierList(options.dossiers || []);
  if (!list.length) return [];

  const mcKey = options.mcName ? normalizeCharacterKey(options.mcName) : '';
  const presentKeySet = new Set(
    (options.presentNpcNames || [])
      .map((n) => normalizeCharacterKey(n))
      .filter((k) => Boolean(k) && k !== mcKey),
  );
  const minRecentPage = Math.max(1, options.currentPageNumber - 3);
  const recent3Text = ` ${normalizeMemoryTextKey(
    (options.recentTurnsForLast3Pages || [])
      .slice(-3)
      .map((t) => `${t.user || ''} ${t.assistant || ''}`)
      .join(' '),
  )} `;
  const actionNorm = ` ${normalizeMemoryTextKey(options.currentActionText || '')} `;
  const shardTextNorm = ` ${normalizeMemoryTextKey(
    (options.retrievedShards || [])
      .map((s) => `${s.content} ${(s.npcs || []).join(' ')} ${(s.keywords || []).join(' ')}`)
      .join(' '),
  )} `;

  const active: DynamicNpcDossier[] = [];
  for (const dossier of list) {
    const key = normalizeCharacterKey(dossier.name);
    if (!key || key === mcKey) continue;
    const isPresentInScene = presentKeySet.has(key);
    const seenInLast3Pages =
      dossier.lastSeenPage >= minRecentPage || recent3Text.includes(` ${key} `);
    const mentionedInActionOrRag =
      actionNorm.includes(` ${key} `) || shardTextNorm.includes(` ${key} `);

    if (isPresentInScene || seenInLast3Pages || mentionedInActionOrRag) {
      active.push(dossier);
    }
  }
  return active.slice(0, options.maxActive ?? 10);
}

export function buildDynamicNpcDossierPromptBlock(
  dossiers: DynamicNpcDossier[],
  options?: { extendedVrMode?: boolean; maxChars?: number },
): string {
  if (!dossiers || dossiers.length === 0) return '';
  const extendedVrMode = Boolean(options?.extendedVrMode);
  const maxChars = options?.maxChars ?? (extendedVrMode ? 4200 : 2400);
  const lines: string[] = [];
  let chars = extendedVrMode ? 420 : 180;
  for (const d of dossiers) {
    const parts = extendedVrMode
      ? [
          `Trong Game (VR): ${
            d.vrIdentityAndLocation || d.location || 'Chưa rõ vị trí trong game'
          }`,
          `Đời Thực (IRL): ${
            d.irlIdentityAndLocation || 'Chưa tiết lộ trong truyện'
          }`,
          d.latestImpression ? `Ấn tượng/Thái độ: ${d.latestImpression}` : '',
          d.activeGoalOrSecret ? `Mục tiêu/Bí mật: ${d.activeGoalOrSecret}` : '',
          d.resources ? `Tài sản & Vật tư hiện có: ${d.resources}` : '',
        ]
          .filter(Boolean)
          .join(' | ')
      : [
          d.location
            ? `Vị trí địa lý hiện tại (mốc Tr. ${d.lastSeenPage}): ${d.location}`
            : '',
          d.latestImpression ? `Ấn tượng/Thái độ: ${d.latestImpression}` : '',
          d.activeGoalOrSecret ? `Mục tiêu/Bí mật: ${d.activeGoalOrSecret}` : '',
          d.resources ? `Tài sản & Vật tư hiện có: ${d.resources}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
    if (!parts) continue;
    const line = `- ${d.name} [Tr. ${d.lastSeenPage}]: ${parts}`;
    if (lines.length > 0 && chars + line.length > maxChars) break;
    lines.push(line);
    chars += line.length + 1;
  }
  if (!lines.length) return '';
  if (extendedVrMode) {
    return [
      '[HỒ SƠ NPC ĐỘNG THEO NGỮ CẢNH — SONG TẦNG VR & ĐỜI THỰC (IRL)]',
      '(Chỉ nạp các NPC đang có mặt, vừa xuất hiện gần đây hoặc được gợi nhắc — KHÓA CỨNG vị trí Trong Game (VR), thân phận Đời Thực (IRL) nếu đã biết, thái độ, động cơ và tài sản/trang bị thực tế):',
      '⚠️ QUY TẮC THÉP CẤM LỘ DANH TÍNH ĐỜI THỰC (IRL): TUYỆT ĐỐI CẤM AI tự ý suy diễn, bịa đặt hoặc làm lộ tên thật / thân phận / vị trí Đời Thực (IRL) của bất kỳ NPC nào nếu trong truyện chưa từng tiết lộ (mục IRL ghi "Chưa tiết lộ trong truyện"). Không tự nối nhân vật VR ↔ IRL khi cốt truyện chưa chính thức hé lộ.',
      ...lines,
    ].join('\n');
  }
  return [
    '[HỒ SƠ NPC ĐỘNG THEO NGỮ CẢNH]',
    '(Chỉ nạp các NPC đang có mặt, vừa xuất hiện gần đây hoặc được gợi nhắc — KHÓA CỨNG vị trí địa lý hiện tại, thái độ, động cơ và năng lực tài chính/vật tư thực tế):',
    ...lines,
  ].join('\n');
}

// ============================================================================
// BACKGROUND MEMORY EXTRAS CACHE (BRIDGES ASYNC API.TS UPDATES -> PROMPT & UI)
// ============================================================================

const MEMORY_EXTRAS_STORAGE_PREFIX = 'ark_mem_extras_v1::';
const LAST_ACTIVE_MEM_SESSION_STORAGE_KEY = 'ark_last_mem_session_key_v1';

export interface MemoryExtrasCachePayload {
  coreJournal?: CoreJournalState;
  memoryBooks?: AutoMemoryBookEntry[];
  memoryBooksLastTurn?: number;
  workingScratchpad?: WorkingScratchpadState;
  workingScratchpadByPage?: Record<number, WorkingScratchpadState>;
  microSummaries?: MicroJournalEntry[];
  macroSummaries?: MacroJournalEntry[];
  journalLastSummarizedPage?: number;
  longTermShards?: LongTermMemoryShard[];
  npcDossiers?: DynamicNpcDossier[];
  updatedAt: number;
}

export function setLastActiveMemorySessionKey(sessionKey: string): void {
  const clean = String(sessionKey || '').trim();
  if (!clean || typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(LAST_ACTIVE_MEM_SESSION_STORAGE_KEY, clean);
    window.localStorage?.setItem(LAST_ACTIVE_MEM_SESSION_STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function getLastActiveMemorySessionKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.sessionStorage?.getItem(LAST_ACTIVE_MEM_SESSION_STORAGE_KEY) ||
      window.localStorage?.getItem(LAST_ACTIVE_MEM_SESSION_STORAGE_KEY) ||
      ''
    );
  } catch {
    return '';
  }
}

export function readMemoryExtrasCache(
  sessionKey: string,
): MemoryExtrasCachePayload | null {
  const cleanKey = String(sessionKey || '').trim();
  if (!cleanKey || typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(
      `${MEMORY_EXTRAS_STORAGE_PREFIX}${cleanKey}`,
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MemoryExtrasCachePayload>;
    return {
      coreJournal: parsed.coreJournal
        ? sanitizeCoreJournal(parsed.coreJournal)
        : undefined,
      memoryBooks: Array.isArray(parsed.memoryBooks)
        ? sanitizeAutoMemoryBooks(parsed.memoryBooks)
        : undefined,
      memoryBooksLastTurn:
        typeof parsed.memoryBooksLastTurn === 'number' &&
        Number.isFinite(parsed.memoryBooksLastTurn)
          ? Math.max(0, Math.floor(parsed.memoryBooksLastTurn))
          : undefined,
      workingScratchpad: parsed.workingScratchpad
        ? sanitizeWorkingScratchpad(parsed.workingScratchpad)
        : undefined,
      workingScratchpadByPage: parsed.workingScratchpadByPage
        ? sanitizeWorkingScratchpadByPage(parsed.workingScratchpadByPage)
        : undefined,
      microSummaries: Array.isArray(parsed.microSummaries)
        ? sanitizeMicroJournalList(parsed.microSummaries)
        : undefined,
      macroSummaries: Array.isArray(parsed.macroSummaries)
        ? sanitizeMacroJournalList(parsed.macroSummaries)
        : undefined,
      journalLastSummarizedPage:
        typeof parsed.journalLastSummarizedPage === 'number' &&
        Number.isFinite(parsed.journalLastSummarizedPage)
          ? Math.max(0, Math.floor(parsed.journalLastSummarizedPage))
          : undefined,
      longTermShards: Array.isArray(parsed.longTermShards)
        ? stripVectorsFromLongTermShards(
            sanitizeLongTermShardList(parsed.longTermShards, cleanKey),
          )
        : undefined,
      npcDossiers: Array.isArray(parsed.npcDossiers)
        ? sanitizeDynamicNpcDossierList(parsed.npcDossiers)
        : undefined,
      updatedAt:
        typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeMemoryExtrasCache(
  sessionKey: string,
  patch: Partial<MemoryExtrasCachePayload>,
  options?: { replaceJournal?: boolean },
): MemoryExtrasCachePayload {
  const cleanKey = String(sessionKey || '').trim();
  const prev = cleanKey ? readMemoryExtrasCache(cleanKey) : null;
  const replaceJournal = Boolean(options?.replaceJournal);
  const next: MemoryExtrasCachePayload = {
    coreJournal: patch.coreJournal
      ? sanitizeCoreJournal(patch.coreJournal)
      : prev?.coreJournal,
    memoryBooks:
      patch.memoryBooks !== undefined
        ? sanitizeAutoMemoryBooks(patch.memoryBooks)
        : prev?.memoryBooks,
    memoryBooksLastTurn:
      typeof patch.memoryBooksLastTurn === 'number'
        ? replaceJournal
          ? Math.max(0, Math.floor(patch.memoryBooksLastTurn))
          : Math.max(prev?.memoryBooksLastTurn || 0, patch.memoryBooksLastTurn)
        : prev?.memoryBooksLastTurn,
    workingScratchpad:
      patch.workingScratchpad !== undefined
        ? sanitizeWorkingScratchpad(patch.workingScratchpad)
        : prev?.workingScratchpad,
    workingScratchpadByPage:
      patch.workingScratchpadByPage !== undefined
        ? sanitizeWorkingScratchpadByPage(patch.workingScratchpadByPage)
        : prev?.workingScratchpadByPage,
    microSummaries:
      patch.microSummaries !== undefined
        ? sanitizeMicroJournalList(patch.microSummaries)
        : prev?.microSummaries,
    macroSummaries:
      patch.macroSummaries !== undefined
        ? sanitizeMacroJournalList(patch.macroSummaries)
        : prev?.macroSummaries,
    journalLastSummarizedPage:
      typeof patch.journalLastSummarizedPage === 'number'
        ? replaceJournal
          ? Math.max(0, Math.floor(patch.journalLastSummarizedPage))
          : Math.max(
              prev?.journalLastSummarizedPage || 0,
              Math.floor(patch.journalLastSummarizedPage),
            )
        : prev?.journalLastSummarizedPage,
    longTermShards:
      patch.longTermShards !== undefined
        ? stripVectorsFromLongTermShards(
            sanitizeLongTermShardList(patch.longTermShards, cleanKey),
          )
        : prev?.longTermShards,
    npcDossiers:
      patch.npcDossiers !== undefined
        ? sanitizeDynamicNpcDossierList(patch.npcDossiers)
        : prev?.npcDossiers,
    updatedAt: Date.now(),
  };

  if (cleanKey && typeof window !== 'undefined' && window.localStorage) {
    setLastActiveMemorySessionKey(cleanKey);
    try {
      window.localStorage.setItem(
        `${MEMORY_EXTRAS_STORAGE_PREFIX}${cleanKey}`,
        JSON.stringify(next),
      );
    } catch {
      // ignore quota limits on mobile
    }
  }
  return next;
}

export function rollbackMemoryExtrasCacheToPage(
  sessionKey: string,
  survivingPageCount: number,
): void {
  const cleanKey = String(sessionKey || '').trim();
  if (!cleanKey || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  const safePages = Math.max(0, Math.floor(survivingPageCount || 0));
  const prev = readMemoryExtrasCache(cleanKey);
  if (!prev) return;

  if (safePages === 0) {
    try {
      window.localStorage.removeItem(`${MEMORY_EXTRAS_STORAGE_PREFIX}${cleanKey}`);
    } catch {
      // ignore
    }
    return;
  }

  const rolled = rollbackHierarchicalJournalToPage(
    {
      workingScratchpad: prev.workingScratchpad,
      workingScratchpadByPage: prev.workingScratchpadByPage,
      microSummaries: prev.microSummaries,
      macroSummaries: prev.macroSummaries,
      journalLastSummarizedPage: prev.journalLastSummarizedPage,
    },
    safePages,
  );
  const nextBooks = (prev.memoryBooks || []).filter(
    (b) => typeof b.turnIndex !== 'number' || b.turnIndex < safePages,
  );
  const nextJournal =
    prev.coreJournal &&
    (prev.coreJournal.lastUpdatedTurn || 0) > safePages
      ? { ...prev.coreJournal, lastUpdatedTurn: safePages, updatedAt: Date.now() }
      : prev.coreJournal;
  const nextShards = (prev.longTermShards || []).filter(
    (s) => s.pageNumber <= safePages,
  );
  const nextDossiers = rollbackNpcDossiersToPage(prev.npcDossiers, safePages);

  writeMemoryExtrasCache(
    cleanKey,
    {
      coreJournal: nextJournal,
      memoryBooks: nextBooks,
      memoryBooksLastTurn: Math.min(prev.memoryBooksLastTurn || 0, safePages),
      workingScratchpad: rolled.workingScratchpad,
      workingScratchpadByPage: rolled.workingScratchpadByPage,
      microSummaries: rolled.microSummaries,
      macroSummaries: rolled.macroSummaries,
      journalLastSummarizedPage: rolled.journalLastSummarizedPage,
      longTermShards: nextShards,
      npcDossiers: nextDossiers,
    },
    { replaceJournal: true },
  );
}

export function mergeMemoryWithExtrasCache(
  memory: MemoryManagerConfig,
  sessionKey?: string,
): MemoryManagerConfig {
  const resolvedKey = sessionKey || getLastActiveMemorySessionKey();
  const cached = resolvedKey ? readMemoryExtrasCache(resolvedKey) : null;
  if (!cached) return memory;

  const stateJournal = memory.coreJournal
    ? sanitizeCoreJournal(memory.coreJournal)
    : undefined;
  const cacheJournal = cached.coreJournal;
  let mergedJournal = stateJournal;
  if (
    cacheJournal &&
    hasCoreJournalContent(cacheJournal) &&
    (!stateJournal ||
      !hasCoreJournalContent(stateJournal) ||
      (cacheJournal.updatedAt || 0) > (stateJournal.updatedAt || 0))
  ) {
    mergedJournal = cacheJournal;
  }

  const stateBooks = sanitizeAutoMemoryBooks(memory.memoryBooks);
  const cacheBooks = cached.memoryBooks || [];
  const mergedBooks =
    cacheBooks.length > 0
      ? mergeAutoMemoryBooks(stateBooks, cacheBooks)
      : stateBooks;
  const mergedLastBookTurn = Math.max(
    memory.memoryBooksLastTurn || 0,
    cached.memoryBooksLastTurn || 0,
  );

  // Merge Working Scratchpad (newer updatedAt or higher lastTurnNumber wins)
  const statePad = memory.workingScratchpad
    ? sanitizeWorkingScratchpad(memory.workingScratchpad)
    : undefined;
  const cachePad = cached.workingScratchpad
    ? sanitizeWorkingScratchpad(cached.workingScratchpad)
    : undefined;
  let mergedPad = statePad;
  if (
    cachePad &&
    hasWorkingScratchpadContent(cachePad) &&
    (!statePad ||
      !hasWorkingScratchpadContent(statePad) ||
      (cachePad.updatedAt || 0) > (statePad.updatedAt || 0))
  ) {
    mergedPad = cachePad;
  }

  const mergedPadByPage = sanitizeWorkingScratchpadByPage({
    ...(memory.workingScratchpadByPage || {}),
    ...(cached.workingScratchpadByPage || {}),
  });

  // Merge Hierarchical Journal (version with higher journalLastSummarizedPage wins)
  const stateMacros = sanitizeMacroJournalList(memory.macroSummaries);
  const cacheMacros = cached.macroSummaries || [];
  const stateMicros = sanitizeMicroJournalList(memory.microSummaries);
  const cacheMicros = cached.microSummaries || [];
  const stateLastPage = computeJournalLastSummarizedPage(
    stateMacros,
    stateMicros,
    memory.journalLastSummarizedPage,
  );
  const cacheLastPage = computeJournalLastSummarizedPage(
    cacheMacros,
    cacheMicros,
    cached.journalLastSummarizedPage,
  );
  const useCacheJournal =
    cacheLastPage > stateLastPage ||
    (cacheLastPage === stateLastPage &&
      cacheMacros.length + cacheMicros.length >
        stateMacros.length + stateMicros.length);
  const mergedMacros = useCacheJournal ? cacheMacros : stateMacros;
  const mergedMicros = useCacheJournal ? cacheMicros : stateMicros;
  const mergedLastJournalPage = Math.max(stateLastPage, cacheLastPage);

  const stateShards = sanitizeLongTermShardList(memory.longTermShards, resolvedKey);
  const cacheShards = sanitizeLongTermShardList(cached.longTermShards, resolvedKey);
  const mergedShards =
    cacheShards.length > 0
      ? stripVectorsFromLongTermShards(
          mergeLongTermShardsWithFallback(cacheShards, stateShards, resolvedKey),
        )
      : stripVectorsFromLongTermShards(stateShards);

  const stateDossiers = sanitizeDynamicNpcDossierList(memory.npcDossiers);
  const cacheDossiers = sanitizeDynamicNpcDossierList(cached.npcDossiers);
  const dossierMap = new Map<string, DynamicNpcDossier>();
  for (const d of [...stateDossiers, ...cacheDossiers]) {
    const k = normalizeCharacterKey(d.name);
    if (!k) continue;
    const prev = dossierMap.get(k);
    if (!prev || d.lastSeenPage > prev.lastSeenPage || (d.updatedAt || 0) > (prev.updatedAt || 0)) {
      dossierMap.set(k, d);
    }
  }
  const mergedDossiers = Array.from(dossierMap.values())
    .sort((a, b) => b.lastSeenPage - a.lastSeenPage || (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_DYNAMIC_NPC_DOSSIERS);

  return {
    ...memory,
    ...(mergedJournal ? { coreJournal: mergedJournal } : {}),
    ...(mergedBooks.length ? { memoryBooks: mergedBooks } : {}),
    ...(mergedLastBookTurn > 0
      ? { memoryBooksLastTurn: mergedLastBookTurn }
      : {}),
    workingScratchpad: mergedPad || createEmptyWorkingScratchpad(0),
    workingScratchpadByPage: mergedPadByPage,
    microSummaries: mergedMicros,
    macroSummaries: mergedMacros,
    journalLastSummarizedPage: mergedLastJournalPage,
    longTermShards: mergedShards,
    npcDossiers: mergedDossiers,
  };
}

export interface MemoryBackfillBatch {
  fromPage: number;
  toPage: number;
  needsMicro: boolean;
  needsShards: boolean;
}

export interface MemoryBackfillPlan {
  totalPages: number;
  outsideWindowUpTo: number;
  batches: MemoryBackfillBatch[];
  needsScratchpad: boolean;
  hasPending: boolean;
}

export function computeMemoryBackfillPlan(options: {
  totalPages: number;
  memory?: Partial<MemoryManagerConfig> | null;
  shards?: LongTermMemoryShard[];
  forceOverwrite?: boolean;
}): MemoryBackfillPlan {
  const totalPages = Math.max(0, Math.floor(options.totalPages || 0));
  if (totalPages <= 1) {
    return {
      totalPages,
      outsideWindowUpTo: 0,
      batches: [],
      needsScratchpad: false,
      hasPending: false,
    };
  }

  const forceOverwrite = Boolean(options.forceOverwrite);
  const outsideWindowUpTo = Math.max(0, totalPages - 5);
  const norm = normalizeHierarchicalJournalState(options.memory);
  const combinedShards = mergeLongTermShardsWithFallback(
    options.shards || [],
    options.memory?.longTermShards || [],
  );
  const shardPagesSet = new Set<number>();
  for (const shard of combinedShards) {
    if (shard && typeof shard.pageNumber === 'number' && shard.pageNumber >= 1) {
      shardPagesSet.add(Math.floor(shard.pageNumber));
    }
  }

  const isRangeCoveredInJournal = (fromP: number, toP: number): boolean => {
    if (norm.macroSummaries.some((m) => m.fromPage <= fromP && m.toPage >= toP)) {
      return true;
    }
    if (norm.microSummaries.some((mi) => mi.fromPage <= fromP && mi.toPage >= toP)) {
      return true;
    }
    return false;
  };

  const batches: MemoryBackfillBatch[] = [];
  for (let fromPage = 1; fromPage <= totalPages; fromPage += MICRO_JOURNAL_BATCH_PAGES) {
    const toPage = Math.min(totalPages, fromPage + MICRO_JOURNAL_BATCH_PAGES - 1);
    const isFull5OutsideWindow =
      toPage - fromPage + 1 === MICRO_JOURNAL_BATCH_PAGES &&
      toPage <= outsideWindowUpTo;
    const needsMicro =
      isFull5OutsideWindow && (forceOverwrite || !isRangeCoveredInJournal(fromPage, toPage));

    let hasAnyShardInRange = false;
    if (!forceOverwrite) {
      for (let p = fromPage; p <= toPage; p += 1) {
        if (shardPagesSet.has(p)) {
          hasAnyShardInRange = true;
          break;
        }
      }
    }
    const needsShards = forceOverwrite || !hasAnyShardInRange;

    if (needsMicro || needsShards) {
      batches.push({
        fromPage,
        toPage,
        needsMicro,
        needsShards,
      });
    }
  }

  const pad = norm.workingScratchpad;
  const needsScratchpad =
    totalPages > 1 &&
    (forceOverwrite ||
      !hasWorkingScratchpadContent(pad) ||
      (pad.lastTurnNumber || 0) < Math.max(1, totalPages - 1));

  return {
    totalPages,
    outsideWindowUpTo,
    batches,
    needsScratchpad,
    hasPending: batches.length > 0 || needsScratchpad,
  };
}

