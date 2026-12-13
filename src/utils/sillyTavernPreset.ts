import type {
  SillyTavernPresetPack,
  SillyTavernPromptItem,
  SillyTavernPromptRole,
  TawaPreset,
} from '../types/ark';

const KNOWN_ST_MARKER_IDS = new Set([
  'chatHistory',
  'dialogueExamples',
  'worldInfoBefore',
  'worldInfoAfter',
  'charDescription',
  'charPersonality',
  'scenario',
  'personaDescription',
]);

const KNOWN_ST_MARKER_LABELS: Record<string, string> = {
  chatHistory: 'Chat History (Vị trí chèn Lịch sử truyện)',
  dialogueExamples: 'Dialogue Examples (Ví dụ hội thoại)',
  worldInfoBefore: 'World Info (Before)',
  worldInfoAfter: 'World Info (After)',
  charDescription: 'Character Description',
  charPersonality: 'Character Personality',
  scenario: 'Scenario',
  personaDescription: 'Persona Description',
};

function normalizePromptRole(raw: unknown): SillyTavernPromptRole {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'user') return 'user';
  if (val === 'assistant' || val === 'model') return 'assistant';
  return 'system';
}

function derivePresetNameFromFile(fileName?: string): string {
  if (!fileName || !fileName.trim()) return '';
  return fileName
    .trim()
    .replace(/\.json$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
}

export function isSillyTavernPresetObject(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const rec = obj as Record<string, unknown>;
  // Never misclassify Ark Lite export bundles or full Ark Lite saves
  if (rec.format === 'ark_lite_user_presets_v1') return false;
  if (Array.isArray(rec.turns) && rec.tawaPreset && typeof rec.tawaPreset === 'object') {
    return false;
  }
  const hasPrompts = Array.isArray(rec.prompts) && rec.prompts.length > 0;
  const hasPromptOrder = Array.isArray(rec.prompt_order) && rec.prompt_order.length > 0;
  if (!hasPrompts && !hasPromptOrder) return false;
  if (hasPrompts) {
    const firstValid = (rec.prompts as unknown[]).some(
      (item) =>
        item &&
        typeof item === 'object' &&
        ('identifier' in (item as Record<string, unknown>) ||
          'content' in (item as Record<string, unknown>) ||
          'name' in (item as Record<string, unknown>)),
    );
    if (firstValid) return true;
  }
  return hasPromptOrder;
}

interface RawOrderEntry {
  identifier: string;
  enabled?: boolean;
}

function extractCanonicalPromptOrder(rawOrder: unknown): RawOrderEntry[] {
  if (!Array.isArray(rawOrder) || rawOrder.length === 0) return [];

  // Case 1: Flat array of { identifier, enabled }
  const first = rawOrder[0];
  if (
    first &&
    typeof first === 'object' &&
    typeof (first as Record<string, unknown>).identifier === 'string' &&
    !Array.isArray((first as Record<string, unknown>).order)
  ) {
    return rawOrder
      .filter(
        (entry): entry is Record<string, unknown> =>
          Boolean(entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).identifier === 'string'),
      )
      .map((entry) => ({
        identifier: String(entry.identifier).trim(),
        ...(typeof entry.enabled === 'boolean' ? { enabled: entry.enabled } : {}),
      }))
      .filter((e) => e.identifier.length > 0);
  }

  // Case 2: Standard SillyTavern array of { character_id, order: [...] }
  const buckets = rawOrder
    .filter(
      (b): b is { character_id?: unknown; order?: unknown[] } =>
        Boolean(b && typeof b === 'object' && Array.isArray((b as { order?: unknown }).order)),
    )
    .map((b) => ({
      characterId:
        typeof b.character_id === 'number'
          ? b.character_id
          : Number(b.character_id),
      order: (b.order as unknown[])
        .filter(
          (entry): entry is Record<string, unknown> =>
            Boolean(
              entry &&
                typeof entry === 'object' &&
                typeof (entry as Record<string, unknown>).identifier === 'string',
            ),
        )
        .map((entry) => ({
          identifier: String(entry.identifier).trim(),
          ...(typeof entry.enabled === 'boolean'
            ? { enabled: entry.enabled }
            : {}),
        }))
        .filter((e) => e.identifier.length > 0),
    }))
    .filter((b) => b.order.length > 0);

  if (buckets.length === 0) return [];

  // SillyTavern uses character_id 100001 as the global Chat Completion order
  const globalBucket = buckets.find((b) => b.characterId === 100001);
  if (globalBucket) return globalBucket.order;

  // Otherwise pick the bucket with the most entries (tie-break: last bucket)
  let best = buckets[buckets.length - 1];
  for (const b of buckets) {
    if (b.order.length > best.order.length) {
      best = b;
    }
  }
  return best.order;
}

export function parseSillyTavernPresetJson(
  rawText: string,
  fileName?: string,
): { ok: true; pack: SillyTavernPresetPack } | { ok: false; error: string } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Nội dung JSON trống.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Tệp không phải định dạng JSON hợp lệ.' };
  }

  if (!isSillyTavernPresetObject(parsed)) {
    return {
      ok: false,
      error: 'Không phát hiện cấu trúc SillyTavern Chat Completion Preset (prompts / prompt_order).',
    };
  }

  const rec = parsed as Record<string, unknown>;
  const rawPrompts = Array.isArray(rec.prompts) ? rec.prompts : [];
  const promptMap = new Map<string, SillyTavernPromptItem>();
  const rawPromptOrderIds: string[] = [];

  rawPrompts.forEach((rawItem, idx) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const p = rawItem as Record<string, unknown>;
    const rawId =
      typeof p.identifier === 'string' && p.identifier.trim()
        ? p.identifier.trim()
        : `st_prompt_${idx + 1}`;
    const content = typeof p.content === 'string' ? p.content : '';
    const isMarker =
      Boolean(p.marker) ||
      (KNOWN_ST_MARKER_IDS.has(rawId) && content.trim().length === 0);
    const fallbackName =
      KNOWN_ST_MARKER_LABELS[rawId] ||
      (rawId.length <= 42 ? rawId : `Mục Prompt #${idx + 1}`);
    const name =
      typeof p.name === 'string' && p.name.trim()
        ? p.name.trim().slice(0, 140)
        : fallbackName;

    const item: SillyTavernPromptItem = {
      identifier: rawId,
      name,
      role: normalizePromptRole(p.role),
      content,
      enabled: isMarker && !content.trim()
        ? false
        : typeof p.enabled === 'boolean'
          ? p.enabled
          : true,
      ...(isMarker ? { isMarker: true } : {}),
      ...(typeof p.injection_position === 'number' &&
      Number.isFinite(p.injection_position)
        ? { injectionPosition: p.injection_position }
        : {}),
      ...(typeof p.injection_depth === 'number' &&
      Number.isFinite(p.injection_depth)
        ? { injectionDepth: p.injection_depth }
        : {}),
      ...(typeof p.injection_order === 'number' &&
      Number.isFinite(p.injection_order)
        ? { injectionOrder: p.injection_order }
        : {}),
    };

    if (!promptMap.has(rawId)) {
      promptMap.set(rawId, item);
      rawPromptOrderIds.push(rawId);
    }
  });

  const orderEntries = extractCanonicalPromptOrder(rec.prompt_order);
  const orderedPrompts: SillyTavernPromptItem[] = [];
  const placedIds = new Set<string>();

  for (const entry of orderEntries) {
    if (placedIds.has(entry.identifier)) continue;
    const found = promptMap.get(entry.identifier);
    if (found) {
      placedIds.add(entry.identifier);
      const effectiveEnabled =
        found.isMarker && !found.content.trim()
          ? false
          : typeof entry.enabled === 'boolean'
            ? entry.enabled
            : found.enabled;
      orderedPrompts.push({
        ...found,
        enabled: effectiveEnabled,
      });
    } else if (KNOWN_ST_MARKER_IDS.has(entry.identifier)) {
      placedIds.add(entry.identifier);
      orderedPrompts.push({
        identifier: entry.identifier,
        name: KNOWN_ST_MARKER_LABELS[entry.identifier] || entry.identifier,
        role: 'system',
        content: '',
        enabled: false,
        isMarker: true,
      });
    }
  }

  // Append prompts that exist in `prompts` but were omitted from `prompt_order`
  for (const id of rawPromptOrderIds) {
    if (placedIds.has(id)) continue;
    const found = promptMap.get(id);
    if (!found) continue;
    placedIds.add(id);
    orderedPrompts.push({
      ...found,
      // When prompt_order exists, unlisted items in ST are inactive by default unless explicitly enabled
      enabled:
        orderEntries.length > 0
          ? false
          : found.isMarker && !found.content.trim()
            ? false
            : found.enabled,
    });
  }

  const nonEmptyCount = orderedPrompts.filter(
    (p) => !p.isMarker && p.content.trim().length > 0,
  ).length;
  if (orderedPrompts.length === 0 || nonEmptyCount === 0) {
    return {
      ok: false,
      error: 'Preset SillyTavern không có mục prompt nội dung nào hợp lệ.',
    };
  }

  const rawPackName =
    (typeof rec.name === 'string' && rec.name.trim()) ||
    (typeof rec.preset_name === 'string' && rec.preset_name.trim()) ||
    (typeof rec.title === 'string' && rec.title.trim()) ||
    derivePresetNameFromFile(fileName) ||
    `SillyTavern Preset ${new Date().toLocaleDateString('vi-VN')}`;

  const pack: SillyTavernPresetPack = {
    id: `st_preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: rawPackName.slice(0, 96),
    importedAt: new Date().toISOString(),
    ...(fileName && fileName.trim()
      ? { sourceFileName: fileName.trim().slice(0, 120) }
      : {}),
    prompts: orderedPrompts,
  };

  return { ok: true, pack };
}

export function normalizeSillyTavernPresetPacks(
  raw: unknown,
): SillyTavernPresetPack[] {
  if (!Array.isArray(raw)) return [];
  const seenPackIds = new Set<string>();
  const out: SillyTavernPresetPack[] = [];

  raw.forEach((entry, packIdx) => {
    if (!entry || typeof entry !== 'object') return;
    const rec = entry as Record<string, unknown>;
    const rawId =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim().slice(0, 96)
        : `st_preset_norm_${packIdx + 1}`;
    if (seenPackIds.has(rawId)) return;
    seenPackIds.add(rawId);

    const rawPrompts = Array.isArray(rec.prompts) ? rec.prompts : [];
    const seenPromptIds = new Set<string>();
    const prompts: SillyTavernPromptItem[] = [];

    rawPrompts.forEach((pRaw, pIdx) => {
      if (!pRaw || typeof pRaw !== 'object') return;
      const p = pRaw as Record<string, unknown>;
      let identifier =
        typeof p.identifier === 'string' && p.identifier.trim()
          ? p.identifier.trim().slice(0, 120)
          : `st_item_${pIdx + 1}`;
      if (seenPromptIds.has(identifier)) {
        identifier = `${identifier}_${pIdx + 1}`;
      }
      seenPromptIds.add(identifier);

      const content = typeof p.content === 'string' ? p.content : '';
      const isMarker =
        Boolean(p.isMarker) ||
        (KNOWN_ST_MARKER_IDS.has(identifier) && !content.trim());
      const name =
        typeof p.name === 'string' && p.name.trim()
          ? p.name.trim().slice(0, 140)
          : KNOWN_ST_MARKER_LABELS[identifier] || `Mục #${pIdx + 1}`;

      prompts.push({
        identifier,
        name,
        role: normalizePromptRole(p.role),
        content,
        enabled: isMarker && !content.trim() ? false : Boolean(p.enabled),
        ...(isMarker ? { isMarker: true } : {}),
        ...(typeof p.injectionPosition === 'number' &&
        Number.isFinite(p.injectionPosition)
          ? { injectionPosition: p.injectionPosition }
          : {}),
        ...(typeof p.injectionDepth === 'number' &&
        Number.isFinite(p.injectionDepth)
          ? { injectionDepth: p.injectionDepth }
          : {}),
        ...(typeof p.injectionOrder === 'number' &&
        Number.isFinite(p.injectionOrder)
          ? { injectionOrder: p.injectionOrder }
          : {}),
      });
    });

    if (prompts.length === 0) return;
    out.push({
      id: rawId,
      name:
        typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim().slice(0, 96)
          : `Preset #${packIdx + 1}`,
      importedAt:
        typeof rec.importedAt === 'string' && rec.importedAt.trim()
          ? rec.importedAt.trim()
          : new Date().toISOString(),
      ...(typeof rec.sourceFileName === 'string' && rec.sourceFileName.trim()
        ? { sourceFileName: rec.sourceFileName.trim().slice(0, 120) }
        : {}),
      prompts,
    });
  });

  return out;
}

export function countActiveSillyTavernPrompts(
  pack?: SillyTavernPresetPack | null,
): number {
  if (!pack || !Array.isArray(pack.prompts)) return 0;
  return pack.prompts.filter(
    (p) => p.enabled && !p.isMarker && p.content.trim().length > 0,
  ).length;
}

export function countContentSillyTavernPrompts(
  pack?: SillyTavernPresetPack | null,
): number {
  if (!pack || !Array.isArray(pack.prompts)) return 0;
  return pack.prompts.filter((p) => !p.isMarker && p.content.trim().length > 0)
    .length;
}

export function getActiveSillyTavernPreset(
  tawaPreset?: Pick<
    TawaPreset,
    'sillyTavernPresets' | 'activeSillyTavernPresetId'
  > | null,
): {
  pack: SillyTavernPresetPack | null;
  activeCount: number;
  totalCount: number;
} {
  const packs = Array.isArray(tawaPreset?.sillyTavernPresets)
    ? tawaPreset.sillyTavernPresets
    : [];
  const activeId =
    typeof tawaPreset?.activeSillyTavernPresetId === 'string'
      ? tawaPreset.activeSillyTavernPresetId.trim()
      : '';
  if (!activeId || packs.length === 0) {
    return { pack: null, activeCount: 0, totalCount: 0 };
  }
  const pack = packs.find((p) => p.id === activeId) || null;
  if (!pack) {
    return { pack: null, activeCount: 0, totalCount: 0 };
  }
  return {
    pack,
    activeCount: countActiveSillyTavernPrompts(pack),
    totalCount: countContentSillyTavernPrompts(pack),
  };
}

export function estimateTextTokens(text: string): number {
  const len = (text || '').trim().length;
  if (len <= 0) return 0;
  return Math.max(1, Math.ceil(len / 3.5));
}

export function estimateActivePackTokens(
  pack?: SillyTavernPresetPack | null,
): number {
  if (!pack || !Array.isArray(pack.prompts)) return 0;
  let chars = 0;
  for (const p of pack.prompts) {
    if (p.enabled && !p.isMarker && p.content.trim()) {
      chars += p.content.trim().length;
    }
  }
  return chars > 0 ? Math.ceil(chars / 3.5) : 0;
}

export interface SillyTavernMacroContext {
  userName: string;
  charName: string;
  worldName?: string;
  persona?: string;
  scenario?: string;
}

export function resolveSillyTavernMacros(
  content: string,
  ctx: SillyTavernMacroContext,
): string {
  if (!content) return '';
  const userName = (ctx.userName || '').trim() || 'Nhân vật chính';
  const charName =
    (ctx.charName || '').trim() ||
    (ctx.worldName || '').trim() ||
    'Người dẫn chuyện';
  const worldName = (ctx.worldName || '').trim() || charName;
  const persona = (ctx.persona || '').trim();
  const scenario = (ctx.scenario || '').trim();

  return content
    // Strip SillyTavern inline comments {{// ...}}
    .replace(/\{\{\/\/[\s\S]*?\}\}/g, '')
    // Strip SillyTavern {{trim}} macro cleanly
    .replace(/[ \t]*\{\{\s*trim\s*\}\}[ \t]*/gi, '')
    // Replace standard ST macros
    .replace(/\{\{\s*user\s*\}\}/gi, userName)
    .replace(/\{\{\s*char\s*\}\}/gi, charName)
    .replace(/\{\{\s*world(?:_name)?\s*\}\}/gi, worldName)
    .replace(/\{\{\s*persona\s*\}\}/gi, persona)
    .replace(/\{\{\s*scenario\s*\}\}/gi, scenario)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ActiveSillyTavernPromptBlocks {
  packName: string;
  activeCount: number;
  preHistoryText: string;
  postHistoryText: string;
}

export function buildActiveSillyTavernPromptBlocks(
  tawaPreset: Pick<
    TawaPreset,
    'sillyTavernPresets' | 'activeSillyTavernPresetId'
  > | null | undefined,
  ctx: SillyTavernMacroContext,
): ActiveSillyTavernPromptBlocks {
  const { pack } = getActiveSillyTavernPreset(tawaPreset);
  if (!pack) {
    return {
      packName: '',
      activeCount: 0,
      preHistoryText: '',
      postHistoryText: '',
    };
  }

  const chatHistoryIdx = pack.prompts.findIndex(
    (p) =>
      p.identifier === 'chatHistory' ||
      (p.isMarker && /chat\s*history/i.test(p.name)),
  );

  const preParts: string[] = [];
  const postParts: string[] = [];
  let activeCount = 0;

  pack.prompts.forEach((item, idx) => {
    if (!item.enabled || item.isMarker) return;
    const resolved = resolveSillyTavernMacros(item.content, ctx);
    if (!resolved) return;
    activeCount += 1;
    const roleTag = item.role !== 'system' ? ` · ${item.role}` : '';
    const block = `<!-- ST Preset: ${item.name}${roleTag} -->\n${resolved}`;
    if (chatHistoryIdx >= 0 && idx > chatHistoryIdx) {
      postParts.push(block);
    } else {
      preParts.push(block);
    }
  });

  if (activeCount === 0) {
    return {
      packName: pack.name,
      activeCount: 0,
      preHistoryText: '',
      postHistoryText: '',
    };
  }

  const compatNote =
    '[TƯƠNG THÍCH ARK LITE]: Luôn giữ nguyên và tôn trọng Lorebook đang kích hoạt, bảng trạng thái MVU (<mvu_state> / <UpdateVariable>), và khối gợi ý <lk_choices> của Ark Lite; không ghi đè hay bỏ qua các thẻ trạng thái hệ thống của Ark Lite.';

  const preHistoryText =
    preParts.length > 0
      ? `<sillytavern_preset name="${pack.name.replace(/"/g, "'")}" phase="pre_history" active_items="${activeCount}">\n${compatNote}\n\n${preParts.join('\n\n')}\n</sillytavern_preset>`
      : '';

  const postHistoryText =
    postParts.length > 0
      ? `<sillytavern_preset name="${pack.name.replace(/"/g, "'")}" phase="post_history">\n${postParts.join('\n\n')}\n</sillytavern_preset>`
      : '';

  return {
    packName: pack.name,
    activeCount,
    preHistoryText,
    postHistoryText,
  };
}

export function exportSillyTavernPresetPackToJson(
  pack: SillyTavernPresetPack,
): string {
  const payload = {
    name: pack.name,
    prompts: pack.prompts.map((p) => ({
      identifier: p.identifier,
      name: p.name,
      role: p.role,
      content: p.content,
      enabled: p.enabled,
      system_prompt: p.role === 'system',
      ...(p.isMarker ? { marker: true } : {}),
      ...(typeof p.injectionPosition === 'number'
        ? { injection_position: p.injectionPosition }
        : {}),
      ...(typeof p.injectionDepth === 'number'
        ? { injection_depth: p.injectionDepth }
        : {}),
      ...(typeof p.injectionOrder === 'number'
        ? { injection_order: p.injectionOrder }
        : {}),
    })),
    prompt_order: [
      {
        character_id: 100001,
        order: pack.prompts.map((p) => ({
          identifier: p.identifier,
          enabled: p.enabled,
        })),
      },
    ],
  };
  return JSON.stringify(payload, null, 2);
}
