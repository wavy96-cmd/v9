import type {
  LkPrismMeta,
  LkPrismMetaBundle,
  LkPrismMetaItem,
  LkPrismMetaTab,
  PresetModule,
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

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim()) {
      out.push(entry.trim());
    }
  }
  return out;
}

export function parseLkPrismMeta(raw: unknown): LkPrismMeta | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;

  // Parse bundles (array or keyed object)
  const bundles: LkPrismMetaBundle[] = [];
  const rawBundles = rec.bundles;
  const bundleList: Array<[string | undefined, unknown]> = Array.isArray(rawBundles)
    ? rawBundles.map((b, i) => [
        b && typeof b === 'object' && typeof (b as Record<string, unknown>).id === 'string'
          ? String((b as Record<string, unknown>).id)
          : `bundle_${i + 1}`,
        b,
      ])
    : rawBundles && typeof rawBundles === 'object'
      ? Object.entries(rawBundles as Record<string, unknown>)
      : [];

  for (const [fallbackId, rawB] of bundleList) {
    if (!rawB || typeof rawB !== 'object' || Array.isArray(rawB)) continue;
    const b = rawB as Record<string, unknown>;
    const id =
      (typeof b.id === 'string' && b.id.trim()) ||
      (fallbackId && fallbackId.trim()) ||
      `bundle_${bundles.length + 1}`;
    const name =
      (typeof b.name === 'string' && b.name.trim()) ||
      (typeof b.title === 'string' && b.title.trim()) ||
      (typeof b.label === 'string' && b.label.trim()) ||
      id;
    const desc =
      (typeof b.desc === 'string' && b.desc.trim()) ||
      (typeof b.description === 'string' && b.description.trim()) ||
      (typeof b.sub === 'string' && b.sub.trim()) ||
      undefined;
    const icon =
      (typeof b.icon === 'string' && b.icon.trim()) ||
      (typeof b.emoji === 'string' && b.emoji.trim()) ||
      undefined;
    const tag =
      (typeof b.tag === 'string' && b.tag.trim()) ||
      (typeof b.badge === 'string' && b.badge.trim()) ||
      undefined;
    const enable = normalizeStringArray(b.enable ?? b.on ?? b.enabled);
    const disable = normalizeStringArray(b.disable ?? b.off ?? b.disabled);
    if (enable.length === 0 && disable.length === 0) continue;
    bundles.push({
      id,
      name,
      ...(desc ? { desc } : {}),
      ...(icon ? { icon } : {}),
      ...(tag ? { tag } : {}),
      enable,
      disable,
    });
  }

  // Parse tabs (array or keyed object)
  const tabs: LkPrismMetaTab[] = [];
  const rawTabs = rec.tabs;
  const tabList: Array<[string | undefined, unknown]> = Array.isArray(rawTabs)
    ? rawTabs.map((t, i) => [
        t && typeof t === 'object' && typeof (t as Record<string, unknown>).id === 'string'
          ? String((t as Record<string, unknown>).id)
          : `tab_${i + 1}`,
        t,
      ])
    : rawTabs && typeof rawTabs === 'object'
      ? Object.entries(rawTabs as Record<string, unknown>)
      : [];

  for (const [fallbackId, rawT] of tabList) {
    if (typeof rawT === 'string' && rawT.trim()) {
      tabs.push({
        id: (fallbackId || rawT).trim(),
        name: rawT.trim(),
      });
      continue;
    }
    if (!rawT || typeof rawT !== 'object' || Array.isArray(rawT)) continue;
    const t = rawT as Record<string, unknown>;
    const id =
      (typeof t.id === 'string' && t.id.trim()) ||
      (fallbackId && fallbackId.trim()) ||
      `tab_${tabs.length + 1}`;
    const name =
      (typeof t.name === 'string' && t.name.trim()) ||
      (typeof t.label === 'string' && t.label.trim()) ||
      (typeof t.title === 'string' && t.title.trim()) ||
      id;
    const icon =
      (typeof t.icon === 'string' && t.icon.trim()) ||
      (typeof t.emoji === 'string' && t.emoji.trim()) ||
      undefined;
    const desc =
      (typeof t.desc === 'string' && t.desc.trim()) ||
      (typeof t.description === 'string' && t.description.trim()) ||
      undefined;
    tabs.push({
      id,
      name,
      ...(icon ? { icon } : {}),
      ...(desc ? { desc } : {}),
    });
  }

  // Parse items (array or keyed object)
  const items: LkPrismMetaItem[] = [];
  const rawItems = rec.items;
  const itemList: Array<[string | undefined, unknown]> = Array.isArray(rawItems)
    ? rawItems.map((it) => [
        it && typeof it === 'object'
          ? String(
              (it as Record<string, unknown>).id ||
                (it as Record<string, unknown>).identifier ||
                '',
            )
          : undefined,
        it,
      ])
    : rawItems && typeof rawItems === 'object'
      ? Object.entries(rawItems as Record<string, unknown>)
      : [];

  for (const [fallbackId, rawIt] of itemList) {
    if (!rawIt || typeof rawIt !== 'object' || Array.isArray(rawIt)) continue;
    const it = rawIt as Record<string, unknown>;
    const id =
      (typeof it.id === 'string' && it.id.trim()) ||
      (typeof it.identifier === 'string' && it.identifier.trim()) ||
      (fallbackId && fallbackId.trim()) ||
      '';
    if (!id) continue;
    const tab =
      (typeof it.tab === 'string' && it.tab.trim()) ||
      (typeof it.tabId === 'string' && it.tabId.trim()) ||
      tabs[0]?.id ||
      'general';
    const sec =
      (typeof it.sec === 'string' && it.sec.trim()) ||
      (typeof it.section === 'string' && it.section.trim()) ||
      (typeof it.category === 'string' && it.category.trim()) ||
      'Thiết lập chung';
    const rawKind = String(it.kind || it.type || '').trim().toLowerCase();
    const isTextSlot =
      rawKind === 'text' ||
      rawKind === 'textarea' ||
      rawKind === 'input' ||
      rawKind === 'slot' ||
      /^(?:slot_front|slot_mid|slot_tail)$/i.test(id);
    const isRadio =
      !isTextSlot &&
      (rawKind === 'radio' ||
        rawKind === 'single' ||
        rawKind === 'choice' ||
        Boolean(it.radioGroup || it.radio_group || it.rgroup));
    const kind: 'toggle' | 'radio' | 'text' = isTextSlot
      ? 'text'
      : isRadio
        ? 'radio'
        : 'toggle';
    const radioGroup = isRadio
      ? (typeof it.radioGroup === 'string' && it.radioGroup.trim()) ||
        (typeof it.radio_group === 'string' && it.radio_group.trim()) ||
        (typeof it.rgroup === 'string' && it.rgroup.trim()) ||
        (typeof it.group === 'string' && it.group.trim()) ||
        `${tab}::${sec}`
      : undefined;
    const name =
      (typeof it.name === 'string' && it.name.trim()) ||
      (typeof it.label === 'string' && it.label.trim()) ||
      (typeof it.title === 'string' && it.title.trim()) ||
      id;
    const desc =
      (typeof it.desc === 'string' && it.desc.trim()) ||
      (typeof it.description === 'string' && it.description.trim()) ||
      (typeof it.hint === 'string' && it.hint.trim()) ||
      undefined;
    const placeholder =
      (typeof it.placeholder === 'string' && it.placeholder.trim()) ||
      undefined;

    items.push({
      id,
      tab,
      sec,
      kind,
      name,
      ...(desc ? { desc } : {}),
      ...(radioGroup ? { radioGroup } : {}),
      ...(placeholder ? { placeholder } : {}),
    });
  }

  if (bundles.length === 0 && tabs.length === 0 && items.length === 0) {
    return undefined;
  }

  // Synthesize tabs from items if meta omitted explicit tabs array
  if (tabs.length === 0 && items.length > 0) {
    const seenTabIds = new Set<string>();
    for (const item of items) {
      if (!seenTabIds.has(item.tab)) {
        seenTabIds.add(item.tab);
        tabs.push({ id: item.tab, name: item.tab });
      }
    }
  }

  const emergencyIds = normalizeStringArray(
    rec.emergencyIds ?? rec.emergency_ids ?? rec.emergency,
  );

  return {
    ...(typeof rec.version === 'string' && rec.version.trim()
      ? { version: rec.version.trim() }
      : {}),
    ...(typeof rec.title === 'string' && rec.title.trim()
      ? { title: rec.title.trim() }
      : {}),
    ...(typeof rec.subtitle === 'string' && rec.subtitle.trim()
      ? { subtitle: rec.subtitle.trim() }
      : {}),
    bundles,
    tabs,
    items,
    ...(emergencyIds.length > 0 ? { emergencyIds } : {}),
    raw: rec,
  };
}

export function hasLkPrismMeta(
  pack?: Pick<SillyTavernPresetPack, 'lkPrismMeta'> | null,
): boolean {
  const meta = pack?.lkPrismMeta;
  if (!meta) return false;
  return (
    meta.bundles.length > 0 || meta.tabs.length > 0 || meta.items.length > 0
  );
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

  const extObj =
    rec.extensions && typeof rec.extensions === 'object'
      ? (rec.extensions as Record<string, unknown>)
      : null;
  const lkPrismMeta = parseLkPrismMeta(
    extObj?.lk_prism_meta ?? rec.lk_prism_meta ?? rec.lkPrismMeta,
  );

  const pack: SillyTavernPresetPack = {
    id: `st_preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: rawPackName.slice(0, 96),
    importedAt: new Date().toISOString(),
    ...(fileName && fileName.trim()
      ? { sourceFileName: fileName.trim().slice(0, 120) }
      : {}),
    prompts: orderedPrompts,
    ...(lkPrismMeta ? { lkPrismMeta } : {}),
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
    const extObj =
      rec.extensions && typeof rec.extensions === 'object'
        ? (rec.extensions as Record<string, unknown>)
        : null;
    const lkPrismMeta = parseLkPrismMeta(
      rec.lkPrismMeta ?? extObj?.lk_prism_meta ?? rec.lk_prism_meta,
    );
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
      ...(lkPrismMeta ? { lkPrismMeta } : {}),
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

function findMatchingMacroClose(text: string, startAfterOpen: number): number {
  let depth = 1;
  let i = startAfterOpen;
  const len = text.length;
  while (i < len - 1) {
    const ch = text.charCodeAt(i);
    const next = text.charCodeAt(i + 1);
    if (ch === 123 && next === 123) {
      // '{{'
      depth += 1;
      i += 2;
      continue;
    }
    if (ch === 125 && next === 125) {
      // '}}'
      depth -= 1;
      if (depth === 0) {
        return i;
      }
      i += 2;
      continue;
    }
    i += 1;
  }
  return -1;
}

function stripSillyTavernComments(text: string): string {
  if (!text || !text.includes('{{')) return text || '';
  let out = '';
  let i = 0;
  const len = text.length;
  while (i < len) {
    const openIdx = text.indexOf('{{', i);
    if (openIdx < 0) {
      out += text.slice(i);
      break;
    }
    out += text.slice(i, openIdx);
    const closeIdx = findMatchingMacroClose(text, openIdx + 2);
    if (closeIdx < 0) {
      out += text.slice(openIdx);
      break;
    }
    const inner = text.slice(openIdx + 2, closeIdx);
    if (inner.trimStart().startsWith('//')) {
      i = closeIdx + 2;
      continue;
    }
    out += text.slice(openIdx, closeIdx + 2);
    i = closeIdx + 2;
  }
  return out;
}

function evaluateVariableMacrosPass(
  input: string,
  vars: Map<string, string>,
  mode: 'execute' | 'resolve_only',
  depth = 0,
): string {
  if (!input || !input.includes('{{') || depth > 8) return input || '';
  let out = '';
  let i = 0;
  const len = input.length;

  while (i < len) {
    const openIdx = input.indexOf('{{', i);
    if (openIdx < 0) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, openIdx);
    const closeIdx = findMatchingMacroClose(input, openIdx + 2);
    if (closeIdx < 0) {
      out += input.slice(openIdx);
      break;
    }

    const inner = input.slice(openIdx + 2, closeIdx);
    if (inner.trimStart().startsWith('//')) {
      i = closeIdx + 2;
      continue;
    }

    const sepIdx = inner.indexOf('::');
    if (sepIdx > 0) {
      const cmd = inner.slice(0, sepIdx).trim().toLowerCase();
      const rest = inner.slice(sepIdx + 2);

      if (
        mode === 'execute' &&
        (cmd === 'setvar' ||
          cmd === 'setglobalvar' ||
          cmd === 'addvar' ||
          cmd === 'addglobalvar')
      ) {
        const valSepIdx = rest.indexOf('::');
        const varName = (
          valSepIdx >= 0 ? rest.slice(0, valSepIdx) : rest
        ).trim();
        const rawVal = valSepIdx >= 0 ? rest.slice(valSepIdx + 2) : '';
        const evaluatedVal = evaluateVariableMacrosPass(
          stripSillyTavernComments(rawVal),
          vars,
          'execute',
          depth + 1,
        );
        if (varName) {
          if (cmd === 'setvar' || cmd === 'setglobalvar') {
            vars.set(varName, evaluatedVal);
          } else {
            const prev = vars.get(varName) ?? '';
            vars.set(varName, prev + evaluatedVal);
          }
        }
        i = closeIdx + 2;
        continue;
      }

      if (cmd === 'getvar' || cmd === 'getglobalvar') {
        const varName = rest.trim();
        if (varName && vars.has(varName)) {
          out += vars.get(varName) ?? '';
        } else if (mode === 'execute' && varName) {
          // Keep unresolved getvar for Pass 2 (forward-declared or nested variables)
          out += `{{getvar::${varName}}}`;
        }
        i = closeIdx + 2;
        continue;
      }
    }

    out += input.slice(openIdx, closeIdx + 2);
    i = closeIdx + 2;
  }

  return out;
}

function applySillyTavernTrimMacro(text: string): string {
  if (!text) return '';
  if (!/\{\{\s*trim\s*\}\}/i.test(text)) return text;
  return text.replace(/[\t\r\n ]*\{\{\s*trim\s*\}\}[\t\r\n ]*/gi, '').trim();
}

function substituteStandardSillyTavernMacros(
  text: string,
  ctx: SillyTavernMacroContext,
): string {
  if (!text) return '';
  const userName = (ctx.userName || '').trim() || 'Nhân vật chính';
  const charName =
    (ctx.charName || '').trim() ||
    (ctx.worldName || '').trim() ||
    'Người dẫn chuyện';
  const worldName = (ctx.worldName || '').trim() || charName;
  const persona = (ctx.persona || '').trim();
  const scenario = (ctx.scenario || '').trim();

  return text
    .replace(/\{\{\s*user\s*\}\}/gi, userName)
    .replace(/\{\{\s*char\s*\}\}/gi, charName)
    .replace(/\{\{\s*world(?:_name)?\s*\}\}/gi, worldName)
    .replace(/\{\{\s*persona\s*\}\}/gi, persona)
    .replace(/\{\{\s*scenario\s*\}\}/gi, scenario)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function resolveSillyTavernMacros(
  content: string,
  ctx: SillyTavernMacroContext,
  sharedVars?: Map<string, string>,
): string {
  if (!content) return '';
  const vars = sharedVars ?? new Map<string, string>();
  const noComments = stripSillyTavernComments(content);
  const pass1 = evaluateVariableMacrosPass(noComments, vars, 'execute');
  const pass2 = evaluateVariableMacrosPass(
    stripSillyTavernComments(pass1),
    vars,
    'resolve_only',
  );
  const trimmed = applySillyTavernTrimMacro(stripSillyTavernComments(pass2));
  return substituteStandardSillyTavernMacros(trimmed, ctx);
}

export function isKinhGioiPresetPack(
  pack: Pick<SillyTavernPresetPack, 'name' | 'prompts'> | null | undefined,
): boolean {
  if (!pack) return false;
  if (/kính\s*giới|quang\s*vực|kinh\s*gioi|light\s*realm/i.test(pack.name || '')) {
    return true;
  }
  return pack.prompts.some((p) => {
    const sample = `${p.identifier || ''} ${p.name || ''} ${p.content || ''}`;
    return /\b(?:lk_cot|lk_mind|lk_ruby|lk_review|lk_beat|lk_wc)\b/i.test(sample);
  });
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

  // Pass 1: Execute setvar / addvar / getvar sequentially top-to-bottom across enabled items
  const vars = new Map<string, string>();
  const stagedItems: Array<{
    item: SillyTavernPromptItem;
    idx: number;
    pass1Text: string;
  }> = [];

  pack.prompts.forEach((item, idx) => {
    if (!item.enabled || item.isMarker) return;
    const stripped = stripSillyTavernComments(item.content || '');
    const pass1Text = evaluateVariableMacrosPass(stripped, vars, 'execute');
    stagedItems.push({ item, idx, pass1Text });
  });

  // Settle nested getvar references stored inside variable values (up to 3 rounds)
  if (vars.size > 0) {
    for (let round = 0; round < 3; round += 1) {
      let changed = false;
      for (const [k, v] of vars.entries()) {
        if (!v.includes('{{')) continue;
        const expanded = evaluateVariableMacrosPass(
          stripSillyTavernComments(v),
          vars,
          round === 2 ? 'resolve_only' : 'execute',
        );
        if (expanded !== v) {
          vars.set(k, expanded);
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  // Pass 2: Expand all remaining/nested getvar calls, apply {{trim}}, and replace standard macros
  const preParts: string[] = [];
  const postParts: string[] = [];
  let activeCount = 0;

  for (const entry of stagedItems) {
    let resolved = entry.pass1Text;
    for (let round = 0; round < 2; round += 1) {
      if (!resolved.includes('{{')) break;
      resolved = evaluateVariableMacrosPass(
        stripSillyTavernComments(resolved),
        vars,
        'resolve_only',
      );
    }
    resolved = applySillyTavernTrimMacro(stripSillyTavernComments(resolved));
    resolved = substituteStandardSillyTavernMacros(resolved, ctx);
    if (!resolved) continue;

    activeCount += 1;
    const roleTag = entry.item.role !== 'system' ? ` · ${entry.item.role}` : '';
    const block = `<!-- ST Preset: ${entry.item.name}${roleTag} -->\n${resolved}`;
    if (chatHistoryIdx >= 0 && entry.idx > chatHistoryIdx) {
      postParts.push(block);
    } else {
      preParts.push(block);
    }
  }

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
    ...(pack.lkPrismMeta
      ? {
          extensions: {
            lk_prism_meta: pack.lkPrismMeta.raw ?? {
              version: pack.lkPrismMeta.version,
              title: pack.lkPrismMeta.title,
              subtitle: pack.lkPrismMeta.subtitle,
              bundles: pack.lkPrismMeta.bundles,
              tabs: pack.lkPrismMeta.tabs,
              items: pack.lkPrismMeta.items,
              ...(pack.lkPrismMeta.emergencyIds
                ? { emergencyIds: pack.lkPrismMeta.emergencyIds }
                : {}),
            },
          },
        }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
}

// ============================================================================
// SillyTavern Regex Scripts — Parser, Safe Compiler, Executor & Persistence
// ============================================================================

export type SillyTavernRegexScope = 'display' | 'prompt' | 'both';

export interface SillyTavernRegexRule {
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  enabled: boolean;
  placement: number[];
  markdownOnly: boolean;
  promptOnly: boolean;
  scope: SillyTavernRegexScope;
  importedAt?: string;
}

export interface CompiledSillyTavernRegexResult {
  regex: RegExp | null;
  error?: string;
  normalizedFlags?: string;
}

export const SILLYTAVERN_REGEX_STORAGE_KEY = 'ark_lite_st_regex_rules_v1';

const VALID_JS_REGEX_FLAGS = new Set(['g', 'i', 'm', 's', 'u', 'v', 'd', 'y']);
const MAX_COMPILED_REGEX_CACHE = 200;
const compiledRegexCache = new Map<string, CompiledSillyTavernRegexResult>();

let cachedRegexRules: SillyTavernRegexRule[] | null = null;
let regexStoreVersion = 0;
const regexStoreListeners = new Set<() => void>();

function notifySillyTavernRegexListeners(): void {
  regexStoreVersion += 1;
  regexStoreListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never allow subscriber errors to break storage updates
    }
  });
}

export function subscribeSillyTavernRegexRules(listener: () => void): () => void {
  regexStoreListeners.add(listener);
  return () => {
    regexStoreListeners.delete(listener);
  };
}

export function getSillyTavernRegexVersion(): number {
  return regexStoreVersion;
}

export function resolveRegexRuleScope(
  placement: number[],
  markdownOnly?: boolean,
  promptOnly?: boolean,
): SillyTavernRegexScope {
  if (markdownOnly && !promptOnly) return 'display';
  if (promptOnly && !markdownOnly) return 'prompt';
  if (markdownOnly && promptOnly) return 'both';

  const hasPrompt = placement.includes(1);
  const hasDisplay = placement.includes(2);
  if (hasPrompt && hasDisplay) return 'both';
  if (hasPrompt) return 'prompt';
  if (hasDisplay) return 'display';
  return 'display';
}

export function buildPlacementFlagsForScope(scope: SillyTavernRegexScope): {
  placement: number[];
  markdownOnly: boolean;
  promptOnly: boolean;
} {
  if (scope === 'prompt') {
    return { placement: [1], markdownOnly: false, promptOnly: true };
  }
  if (scope === 'both') {
    return { placement: [1, 2], markdownOnly: false, promptOnly: false };
  }
  return { placement: [2], markdownOnly: true, promptOnly: false };
}

export function compileSillyTavernRegex(
  rawPattern: string,
): CompiledSillyTavernRegexResult {
  const input = typeof rawPattern === 'string' ? rawPattern : '';
  if (!input) {
    return { regex: null, error: 'Biểu thức findRegex đang trống.' };
  }

  const cached = compiledRegexCache.get(input);
  if (cached) return cached;

  let pattern = input;
  let flagChars = 'g';

  // Standard SillyTavern slash-delimited regex: /pattern/flags
  const trimmedInput = input.trim();
  const literalMatch = /^\/([\s\S]*)\/([a-zA-Z]*)$/.exec(trimmedInput);
  if (literalMatch) {
    pattern = literalMatch[1];
    flagChars = literalMatch[2] || '';
  }

  // Convert common PCRE leading inline flags (?i), (?s), (?m), (?is), (?ims) into JS flags
  const inlineFlagsMatch = /^\(\?([ims]+)\)/.exec(pattern);
  if (inlineFlagsMatch) {
    flagChars += inlineFlagsMatch[1];
    pattern = pattern.slice(inlineFlagsMatch[0].length);
  }

  // Deduplicate and keep only JS-supported RegExp flags
  const flagSet = new Set<string>();
  const unsupportedFlags: string[] = [];
  for (const ch of flagChars) {
    if (VALID_JS_REGEX_FLAGS.has(ch)) {
      flagSet.add(ch);
    } else if (!unsupportedFlags.includes(ch)) {
      unsupportedFlags.push(ch);
    }
  }
  const normalizedFlags = Array.from(flagSet).join('');

  let result: CompiledSillyTavernRegexResult;
  try {
    const regex = new RegExp(pattern, normalizedFlags);
    result = {
      regex,
      normalizedFlags,
      ...(unsupportedFlags.length > 0
        ? {
            error: `Đã bỏ qua cờ PCRE không hỗ trợ trong JS: ${unsupportedFlags.join(', ')}`,
          }
        : {}),
    };
  } catch (err) {
    result = {
      regex: null,
      error:
        err instanceof Error
          ? err.message
          : 'Biểu thức Regex không tương thích với JavaScript.',
    };
  }

  if (compiledRegexCache.size >= MAX_COMPILED_REGEX_CACHE) {
    const firstKey = compiledRegexCache.keys().next().value;
    if (typeof firstKey === 'string') {
      compiledRegexCache.delete(firstKey);
    }
  }
  compiledRegexCache.set(input, result);
  return result;
}

function isLikelyRawRegexRuleObject(obj: unknown): obj is Record<string, unknown> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const rec = obj as Record<string, unknown>;
  return (
    typeof rec.findRegex === 'string' ||
    typeof rec.scriptName === 'string' ||
    typeof rec.replaceString === 'string'
  );
}

function normalizeSingleRegexRule(
  raw: unknown,
  fallbackIndex: number,
): SillyTavernRegexRule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;

  const findRegex = typeof rec.findRegex === 'string' ? rec.findRegex : '';
  const replaceString =
    typeof rec.replaceString === 'string' ? rec.replaceString : '';
  const rawName =
    typeof rec.scriptName === 'string' && rec.scriptName.trim()
      ? rec.scriptName.trim()
      : typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim()
        : '';

  if (!findRegex.trim() && !rawName) return null;

  const trimStrings = Array.isArray(rec.trimStrings)
    ? rec.trimStrings
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s)
        .filter((s) => s.length > 0)
    : [];

  const placement = Array.isArray(rec.placement)
    ? rec.placement
        .map((n) => (typeof n === 'number' ? n : Number(n)))
        .filter((n) => Number.isFinite(n))
    : [];

  const markdownOnly = Boolean(rec.markdownOnly);
  const promptOnly = Boolean(rec.promptOnly);

  const explicitScope =
    rec.scope === 'display' || rec.scope === 'prompt' || rec.scope === 'both'
      ? rec.scope
      : null;
  const scope =
    explicitScope || resolveRegexRuleScope(placement, markdownOnly, promptOnly);

  const normalizedPlacement =
    placement.length > 0
      ? Array.from(new Set(placement))
      : buildPlacementFlagsForScope(scope).placement;

  const enabled =
    typeof rec.enabled === 'boolean'
      ? rec.enabled
      : typeof rec.disabled === 'boolean'
        ? !rec.disabled
        : true;

  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim().slice(0, 96)
      : `st_regex_${Date.now()}_${fallbackIndex}_${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    scriptName: (rawName || `Regex Rule #${fallbackIndex + 1}`).slice(0, 120),
    findRegex,
    replaceString,
    trimStrings,
    enabled,
    placement: normalizedPlacement,
    markdownOnly,
    promptOnly,
    scope,
    importedAt:
      typeof rec.importedAt === 'string' && rec.importedAt.trim()
        ? rec.importedAt.trim()
        : new Date().toISOString(),
  };
}

export function getDefaultKinhGioiRegexRules(): SillyTavernRegexRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'st_regex_kg_prompt_strip_hidden',
      scriptName: 'Kính Giới · Xóa CoT & chú thích ẩn khi gửi AI',
      findRegex:
        '/<(?:lk_cot|lk_review)\\b[^>]*>[\\s\\S]*?<\\/(?:lk_cot|lk_review)\\s*>|<!--\\s*lk_[\\s\\S]*?-->/gi',
      replaceString: '',
      trimStrings: [],
      enabled: true,
      placement: [1],
      markdownOnly: false,
      promptOnly: true,
      scope: 'prompt',
      importedAt: now,
    },
    {
      id: 'st_regex_kg_display_clean_hidden',
      scriptName: 'Kính Giới · Dọn thẻ ẩn & Render <lk_mind>/<lk_ruby>',
      findRegex:
        '/<lk_review\\b[^>]*>[\\s\\S]*?<\\/lk_review\\s*>|<!--\\s*lk_[\\s\\S]*?-->/gi',
      replaceString: '',
      trimStrings: [],
      enabled: true,
      placement: [2],
      markdownOnly: true,
      promptOnly: false,
      scope: 'display',
      importedAt: now,
    },
  ];
}

export function ensureKinhGioiDefaultRegexRules(
  existingRules: SillyTavernRegexRule[],
): {
  nextRules: SillyTavernRegexRule[];
  addedRules: SillyTavernRegexRule[];
} {
  const defaults = getDefaultKinhGioiRegexRules();
  const nextRules = [...existingRules];
  const addedRules: SillyTavernRegexRule[] = [];

  for (const def of defaults) {
    const alreadyExists = nextRules.some((r) => {
      if (r.id === def.id) return true;
      if (
        def.id === 'st_regex_kg_prompt_strip_hidden' &&
        (r.scope === 'prompt' || r.scope === 'both') &&
        /lk_cot/i.test(r.findRegex) &&
        /lk_review/i.test(r.findRegex)
      ) {
        return true;
      }
      if (
        def.id === 'st_regex_kg_display_clean_hidden' &&
        (r.scope === 'display' || r.scope === 'both') &&
        /lk_review/i.test(r.findRegex) &&
        /<!--/.test(r.findRegex)
      ) {
        return true;
      }
      return false;
    });
    if (!alreadyExists) {
      nextRules.push(def);
      addedRules.push(def);
    }
  }

  return { nextRules, addedRules };
}

function isSingleTavernHelperScriptObject(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const rec = obj as Record<string, unknown>;
  if (typeof rec.script_type === 'string' && rec.script_type.trim()) {
    return true;
  }
  if (
    typeof rec.type === 'string' &&
    /^(?:script|tavern_helper|js_slash_runner|helper)$/i.test(rec.type.trim())
  ) {
    return true;
  }
  if (
    typeof rec.content === 'string' &&
    rec.content.trim().length > 0 &&
    (typeof rec.name === 'string' || typeof rec.id === 'string') &&
    /(?:TavernHelper|eventOn|getChatMessages|lk_mind|lk_ruby|lk_cot|lk_review|lk_beat|lk_wc|<script\b|MutationObserver|addEventListener)/i.test(
      rec.content,
    )
  ) {
    return true;
  }
  return false;
}

export function isTavernHelperScriptPayload(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => isSingleTavernHelperScriptObject(item));
  }
  if (isSingleTavernHelperScriptObject(obj)) return true;
  const rec = obj as Record<string, unknown>;
  if (Array.isArray(rec.scripts) && rec.scripts.length > 0) return true;
  if (rec.tavern_helper && typeof rec.tavern_helper === 'object') return true;
  const ext =
    rec.extensions && typeof rec.extensions === 'object'
      ? (rec.extensions as Record<string, unknown>)
      : null;
  if (ext?.tavern_helper && typeof ext.tavern_helper === 'object') return true;
  const dataRec =
    rec.data && typeof rec.data === 'object'
      ? (rec.data as Record<string, unknown>)
      : null;
  if (Array.isArray(dataRec?.scripts) && dataRec.scripts.length > 0) return true;
  return false;
}

function hasKinhGioiSignature(obj: unknown): boolean {
  try {
    const serialized = JSON.stringify(obj);
    if (!serialized) return false;
    return /lk_cot|lk_mind|lk_ruby|lk_review|lk_beat|lk_wc|kính\s*giới|quang\s*vực/i.test(
      serialized,
    );
  } catch {
    return false;
  }
}

export function extractEmbeddedSillyTavernRegexRules(
  obj: unknown,
): SillyTavernRegexRule[] {
  if (!obj || typeof obj !== 'object') return [];

  const candidates: unknown[] = [];
  const visited = new Set<unknown>();

  const collectCandidates = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 5 || visited.has(node)) {
      return;
    }
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        if (isLikelyRawRegexRuleObject(item)) {
          candidates.push(item);
        } else if (item && typeof item === 'object') {
          collectCandidates(item, depth + 1);
        }
      }
      return;
    }

    const rec = node as Record<string, unknown>;
    if (isLikelyRawRegexRuleObject(rec)) {
      candidates.push(rec);
    }

    const arrayKeys = [
      'regex_scripts',
      'regexScripts',
      'regex',
      'rules',
      'scripts',
    ];
    for (const key of arrayKeys) {
      const val = rec[key];
      if (Array.isArray(val)) {
        collectCandidates(val, depth + 1);
      } else if (val && typeof val === 'object') {
        collectCandidates(val, depth + 1);
      }
    }

    const nestedObjKeys = ['extensions', 'data', 'tavern_helper', 'tavernHelper'];
    for (const key of nestedObjKeys) {
      const val = rec[key];
      if (val && typeof val === 'object') {
        collectCandidates(val, depth + 1);
      }
    }
  };

  collectCandidates(obj, 0);

  const out: SillyTavernRegexRule[] = [];
  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  candidates.forEach((item, idx) => {
    const normalized = normalizeSingleRegexRule(item, idx);
    if (!normalized) return;
    const sig = `${normalized.scriptName.trim().toLowerCase()}\u0001${normalized.findRegex}\u0001${normalized.replaceString}\u0001${normalized.scope}`;
    if (seenSignatures.has(sig)) return;
    seenSignatures.add(sig);

    let uniqueId = normalized.id;
    if (seenIds.has(uniqueId)) {
      uniqueId = `${uniqueId}_${idx + 1}`;
    }
    seenIds.add(uniqueId);
    out.push({ ...normalized, id: uniqueId });
  });
  return out;
}

export const LKP_HTML_CLASS_RE =
  /\blkp-(?:w|cot-box|status|ccard|ch-wrap|mind|paper|folio|fx|dlg)\b/i;

export function hasLkpHtmlMarkup(text: string): boolean {
  if (!text || !text.includes('<')) return false;
  return LKP_HTML_CLASS_RE.test(text);
}

export function hasActiveLkpDisplayRegexRules(
  customRules?: SillyTavernRegexRule[],
): boolean {
  const rules = customRules ?? readStoredSillyTavernRegexRules();
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.scope !== 'both' && rule.scope !== 'display') continue;
    if (
      LKP_HTML_CLASS_RE.test(rule.replaceString || '') ||
      LKP_HTML_CLASS_RE.test(rule.findRegex || '')
    ) {
      return true;
    }
  }
  return false;
}

export function parseSillyTavernRegexJson(
  rawText: string,
):
  | {
      ok: true;
      rules: SillyTavernRegexRule[];
      invalidWarnings: string[];
      isScriptJson: boolean;
      addedKinhGioiDefaults: number;
    }
  | { ok: false; error: string } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Nội dung JSON Regex đang trống.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Dữ liệu không phải định dạng JSON hợp lệ.' };
  }

  const isScriptJson = isTavernHelperScriptPayload(parsed);
  const isKinhGioi = hasKinhGioiSignature(parsed);
  let rules = extractEmbeddedSillyTavernRegexRules(parsed);
  let addedKinhGioiDefaults = 0;

  const hasLkpUiPack = rules.some(
    (r) =>
      LKP_HTML_CLASS_RE.test(r.replaceString || '') ||
      LKP_HTML_CLASS_RE.test(r.findRegex || ''),
  );

  if (isScriptJson || (isKinhGioi && !hasLkpUiPack)) {
    const ensured = ensureKinhGioiDefaultRegexRules(rules);
    rules = ensured.nextRules;
    addedKinhGioiDefaults = ensured.addedRules.length;
  }

  if (rules.length === 0) {
    return {
      ok: false,
      error:
        'Không tìm thấy rule Regex SillyTavern hợp lệ (hỗ trợ file Regex JSON, extensions.regex_scripts, hoặc Script JSON Tavern Helper / Kính Giới).',
    };
  }

  const invalidWarnings: string[] = [];
  for (const rule of rules) {
    if (!rule.findRegex.trim()) {
      invalidWarnings.push(`"${rule.scriptName}": thiếu findRegex.`);
      continue;
    }
    const compiled = compileSillyTavernRegex(rule.findRegex);
    if (!compiled.regex) {
      invalidWarnings.push(
        `"${rule.scriptName}": ${compiled.error || 'Regex không hợp lệ trong JS'} (sẽ tự bỏ qua khi chạy).`,
      );
    }
  }

  return {
    ok: true,
    rules,
    invalidWarnings,
    isScriptJson,
    addedKinhGioiDefaults,
  };
}

export function readStoredSillyTavernRegexRules(): SillyTavernRegexRule[] {
  if (cachedRegexRules !== null) {
    return cachedRegexRules;
  }
  try {
    if (typeof localStorage === 'undefined') {
      cachedRegexRules = [];
      return cachedRegexRules;
    }
    const raw = localStorage.getItem(SILLYTAVERN_REGEX_STORAGE_KEY);
    if (!raw) {
      cachedRegexRules = [];
      return cachedRegexRules;
    }
    const parsed = JSON.parse(raw);
    cachedRegexRules = extractEmbeddedSillyTavernRegexRules(parsed);
    return cachedRegexRules;
  } catch {
    cachedRegexRules = [];
    return cachedRegexRules;
  }
}

export function writeStoredSillyTavernRegexRules(
  rules: SillyTavernRegexRule[],
): SillyTavernRegexRule[] {
  const normalized = extractEmbeddedSillyTavernRegexRules(rules);
  cachedRegexRules = normalized;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        SILLYTAVERN_REGEX_STORAGE_KEY,
        JSON.stringify(normalized),
      );
    }
  } catch {
    // Ignore storage quota or private mode errors
  }
  notifySillyTavernRegexListeners();
  return normalized;
}

export function mergeSillyTavernRegexRules(
  existing: SillyTavernRegexRule[],
  incoming: SillyTavernRegexRule[],
): {
  nextRules: SillyTavernRegexRule[];
  addedCount: number;
  updatedCount: number;
} {
  const next = [...existing];
  let addedCount = 0;
  let updatedCount = 0;

  for (const rule of incoming) {
    const byIdIdx = next.findIndex((r) => r.id === rule.id);
    const byNameAndPatternIdx =
      byIdIdx >= 0
        ? byIdIdx
        : next.findIndex(
            (r) =>
              r.scriptName.trim().toLowerCase() ===
                rule.scriptName.trim().toLowerCase() &&
              r.findRegex === rule.findRegex,
          );
    if (byNameAndPatternIdx >= 0) {
      const preservedId = next[byNameAndPatternIdx].id;
      next[byNameAndPatternIdx] = { ...rule, id: preservedId };
      updatedCount += 1;
    } else {
      next.push(rule);
      addedCount += 1;
    }
  }

  return { nextRules: next, addedCount, updatedCount };
}

export function applySingleSillyTavernRegexRule(
  text: string,
  rule: SillyTavernRegexRule,
): string {
  if (!text || !rule.enabled || !rule.findRegex.trim()) return text;

  const compiled = compileSillyTavernRegex(rule.findRegex);
  if (!compiled.regex) return text;

  try {
    const regex = compiled.regex;
    regex.lastIndex = 0;
    return text.replace(regex, (...args) => {
      const fullMatch = typeof args[0] === 'string' ? args[0] : '';
      const lastArg = args[args.length - 1];
      const hasNamedGroups = Boolean(lastArg && typeof lastArg === 'object');
      const namedGroups = hasNamedGroups
        ? (lastArg as Record<string, string | undefined>)
        : undefined;
      const captureEnd = args.length - (hasNamedGroups ? 3 : 2);
      const captures = args
        .slice(1, Math.max(1, captureEnd))
        .map((c) => (typeof c === 'string' ? c : ''));

      const applyTrimList = (val: string): string => {
        if (!val || !Array.isArray(rule.trimStrings) || rule.trimStrings.length === 0) {
          return val;
        }
        let cleaned = val;
        for (const rawTrim of rule.trimStrings) {
          if (typeof rawTrim === 'string' && rawTrim.length > 0) {
            cleaned = cleaned.split(rawTrim).join('');
          }
        }
        return cleaned;
      };

      const trimmedMatch = applyTrimList(fullMatch);

      const template = rule.replaceString ?? '';
      if (!template) return '';

      return template.replace(
        /\{\{\s*match\s*\}\}|\$\$|\$&|\$<([^>]+)>|\$(\d{1,2})/gi,
        (
          token: string,
          namedKey: string | undefined,
          digitStr: string | undefined,
        ) => {
          if (token === '$$') return '$';
          if (token === '$&') return trimmedMatch;
          if (/^\{\{\s*match\s*\}\}$/i.test(token)) return trimmedMatch;
          if (namedKey !== undefined) {
            return applyTrimList(namedGroups?.[namedKey] ?? '');
          }
          if (digitStr !== undefined) {
            const idx = Number(digitStr);
            if (idx >= 1 && idx <= captures.length) {
              return applyTrimList(captures[idx - 1] ?? '');
            }
            if (digitStr.length === 2) {
              const firstIdx = Number(digitStr[0]);
              if (firstIdx >= 1 && firstIdx <= captures.length) {
                return `${applyTrimList(captures[firstIdx - 1] ?? '')}${digitStr[1]}`;
              }
            }
            return token;
          }
          return token;
        },
      );
    });
  } catch {
    // Gracefully skip any runtime regex evaluation failure
    return text;
  }
}

export function applySillyTavernRegexRules(
  text: string,
  target: 'display' | 'prompt',
  customRules?: SillyTavernRegexRule[],
): string {
  const input = String(text || '');
  if (!input) return input;

  const rules = customRules ?? readStoredSillyTavernRegexRules();
  if (rules.length === 0) return input;

  // Run fallback display cleanup rule AFTER user-imported Kính Giới V2.1 rules so it never strips tags needed by V2.1
  const orderedRules =
    target === 'display'
      ? [
          ...rules.filter((r) => r.id !== 'st_regex_kg_display_clean_hidden'),
          ...rules.filter((r) => r.id === 'st_regex_kg_display_clean_hidden'),
        ]
      : rules;

  let out = input;
  for (const rule of orderedRules) {
    if (!rule.enabled) continue;
    if (rule.scope !== 'both' && rule.scope !== target) continue;
    out = applySingleSillyTavernRegexRule(out, rule);
  }
  return out;
}

export function exportSillyTavernRegexRulesToJson(
  rules: SillyTavernRegexRule[],
): string {
  const payload = rules.map((r) => ({
    id: r.id,
    scriptName: r.scriptName,
    findRegex: r.findRegex,
    replaceString: r.replaceString,
    trimStrings: r.trimStrings,
    placement: r.placement,
    disabled: !r.enabled,
    markdownOnly: r.markdownOnly,
    promptOnly: r.promptOnly,
    runOnEdit: true,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  }));
  return JSON.stringify(payload, null, 2);
}

// ============================================================================
// Kính Giới V2.1 Studio — 6 Skins & Live Regex Synchronization
// ============================================================================

export type KinhGioiSkinId =
  | 'kinh_uyen'
  | 'giay_tuyen'
  | 'lang_kinh'
  | 'mac_ngoc'
  | 'thanh_tu'
  | 'suong_hong';

export interface KinhGioiSkinDef {
  id: KinhGioiSkinId;
  name: string;
  shortName: string;
  subtitle: string;
  isLight: boolean;
  swatchBg: string;
  swatchAccent: string;
  regexNamePattern: RegExp | null;
}

export const KINH_GIOI_SKIN_STORAGE_KEY = 'ark_lite_kg_studio_skin_v1';

export const KINH_GIOI_SKINS: readonly KinhGioiSkinDef[] = [
  {
    id: 'kinh_uyen',
    name: 'Kính Uyên',
    shortName: 'Kính Uyên',
    subtitle: 'Tự thích ứng nền tối',
    isLight: false,
    swatchBg: '#0f1b2e',
    swatchAccent: '#38bdf8',
    regexNamePattern: null,
  },
  {
    id: 'giay_tuyen',
    name: 'Giấy Tuyên Thư Quyển',
    shortName: 'Giấy Tuyên',
    subtitle: 'Giấy cổ · Chu sa',
    isLight: true,
    swatchBg: '#f4ebdb',
    swatchAccent: '#a13827',
    regexNamePattern: /giấy\s*tuyên|tuyên\s*chỉ|thư\s*quyển|xuan\s*paper|tuyên\s*thư/i,
  },
  {
    id: 'lang_kinh',
    name: 'Lăng Kính Tinh Khung',
    shortName: 'Tinh Khung',
    subtitle: 'Đêm sao · Lăng kính',
    isLight: false,
    swatchBg: '#121530',
    swatchAccent: '#818cf8',
    regexNamePattern: /lăng\s*kính|tinh\s*khung|starfield|prism\s*sky|tinh\s*hà/i,
  },
  {
    id: 'mac_ngoc',
    name: 'Mặc Ngọc Đọc Đêm',
    shortName: 'Mặc Ngọc',
    subtitle: 'Ngọc trầm · Êm mắt',
    isLight: false,
    swatchBg: '#0c1c19',
    swatchAccent: '#34d399',
    regexNamePattern: /mặc\s*ngọc|đọc\s*đêm|dark\s*jade|mặc\s*bích/i,
  },
  {
    id: 'thanh_tu',
    name: 'Thanh Từ Thủy Mặc',
    shortName: 'Thanh Từ',
    subtitle: 'Men ngọc · Thủy mặc',
    isLight: true,
    swatchBg: '#e8f0ec',
    swatchAccent: '#1f6f66',
    regexNamePattern: /thanh\s*từ|thủy\s*mặc|celadon|porcelain/i,
  },
  {
    id: 'suong_hong',
    name: 'Sương Hồng Ngà Say',
    shortName: 'Sương Hồng',
    subtitle: 'Hồng ngà · Son trầm',
    isLight: true,
    swatchBg: '#f9eceb',
    swatchAccent: '#b3455d',
    regexNamePattern: /sương\s*hồng|ngà\s*say|blush|yên\s*hà|hồng\s*ngà/i,
  },
];

function matchRuleToKinhGioiSkin(rule: SillyTavernRegexRule): KinhGioiSkinId | null {
  const name = (rule.scriptName || '').trim();
  if (!name) return null;
  for (const skin of KINH_GIOI_SKINS) {
    if (skin.regexNamePattern && skin.regexNamePattern.test(name)) {
      return skin.id;
    }
  }
  return null;
}

export function readStoredKinhGioiSkin(): KinhGioiSkinId {
  try {
    if (typeof localStorage === 'undefined') return 'kinh_uyen';
    const raw = localStorage.getItem(KINH_GIOI_SKIN_STORAGE_KEY);
    if (KINH_GIOI_SKINS.some((s) => s.id === raw)) {
      return raw as KinhGioiSkinId;
    }
  } catch {
    // Ignore storage errors
  }
  return 'kinh_uyen';
}

export function writeStoredKinhGioiSkin(skinId: KinhGioiSkinId): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(KINH_GIOI_SKIN_STORAGE_KEY, skinId);
    }
  } catch {
    // Ignore storage errors
  }
}

export function detectActiveKinhGioiSkin(
  customRules?: SillyTavernRegexRule[],
): KinhGioiSkinId {
  const rules = customRules ?? readStoredSillyTavernRegexRules();
  let hasAnySkinRegexRule = false;
  for (const rule of rules) {
    const matchedSkin = matchRuleToKinhGioiSkin(rule);
    if (!matchedSkin) continue;
    hasAnySkinRegexRule = true;
    if (rule.enabled) {
      return matchedSkin;
    }
  }
  if (hasAnySkinRegexRule) {
    return 'kinh_uyen';
  }
  return readStoredKinhGioiSkin();
}

export function applyKinhGioiSkinToRegexRules(skinId: KinhGioiSkinId): {
  nextRules: SillyTavernRegexRule[];
  matchedRuleName?: string;
  changed: boolean;
} {
  writeStoredKinhGioiSkin(skinId);
  const current = readStoredSillyTavernRegexRules();
  let matchedRuleName: string | undefined;
  let changed = false;

  const nextRules = current.map((rule) => {
    const ruleSkin = matchRuleToKinhGioiSkin(rule);
    if (!ruleSkin) return rule;
    const shouldEnable = skinId !== 'kinh_uyen' && ruleSkin === skinId;
    if (shouldEnable && !matchedRuleName) {
      matchedRuleName = rule.scriptName;
    }
    if (rule.enabled !== shouldEnable) {
      changed = true;
      return { ...rule, enabled: shouldEnable };
    }
    return rule;
  });

  if (changed) {
    writeStoredSillyTavernRegexRules(nextRules);
  }

  return { nextRules, matchedRuleName, changed };
}

// ============================================================================
// Ark P&P Auto-Clean / Backup / Restore & ST Choices Detection
// ============================================================================

const ARK_PNP_BACKUP_BEFORE_ST_KEY = 'ark_lite_pnp_backup_before_st_v1';

/**
 * Keeps only #47 `03. Chat History` (`m3`) and #48 `04. Đóng thẻ </chathistory>` (`m4`)
 * active so SillyTavern presets don't collide with legacy Ark Lite P&P modules.
 */
export function isChatHistoryEssentialArkModule(mod: PresetModule): boolean {
  const id = (mod.id || '').trim().toLowerCase();
  if (id === 'm3' || id === 'm4') return true;
  const trimmedContent = (mod.content || '').trim();
  if (trimmedContent === 'Chat History' || trimmedContent === '</chathistory>') {
    return true;
  }
  const name = (mod.name || '').trim();
  if (
    /03\.\s*chat\s*history/i.test(name) ||
    /04\.\s*đóng\s*thẻ\s*<\/chathistory>/i.test(name)
  ) {
    return true;
  }
  return false;
}

export function readArkPnpBackupBeforeSt(): Record<string, boolean> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ARK_PNP_BACKUP_BEFORE_ST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'boolean') {
        out[k] = v;
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export function saveArkPnpBackupBeforeSt(modules: PresetModule[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const snapshot: Record<string, boolean> = {};
    for (const mod of modules) {
      if (mod.id) {
        snapshot[mod.id] = Boolean(mod.enabled);
      }
    }
    localStorage.setItem(
      ARK_PNP_BACKUP_BEFORE_ST_KEY,
      JSON.stringify(snapshot),
    );
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearArkPnpBackupBeforeSt(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ARK_PNP_BACKUP_BEFORE_ST_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function disableNonEssentialArkModules(modules: PresetModule[]): {
  nextModules: PresetModule[];
  disabledCount: number;
} {
  let disabledCount = 0;
  const nextModules = modules.map((mod) => {
    const keep = isChatHistoryEssentialArkModule(mod);
    if (keep) {
      return mod.enabled ? mod : { ...mod, enabled: true };
    }
    if (mod.enabled) {
      disabledCount += 1;
      return { ...mod, enabled: false };
    }
    return mod;
  });
  return { nextModules, disabledCount };
}

export function restoreArkModulesFromBackup(modules: PresetModule[]): {
  nextModules: PresetModule[];
  restoredCount: number;
  hadBackup: boolean;
} {
  const backup = readArkPnpBackupBeforeSt();
  if (!backup) {
    return { nextModules: modules, restoredCount: 0, hadBackup: false };
  }
  let restoredCount = 0;
  const nextModules = modules.map((mod) => {
    if (!mod.id || typeof backup[mod.id] !== 'boolean') return mod;
    const targetEnabled = backup[mod.id];
    if (mod.enabled !== targetEnabled) {
      if (targetEnabled) restoredCount += 1;
      return { ...mod, enabled: targetEnabled };
    }
    return mod;
  });
  return { nextModules, restoredCount, hadBackup: true };
}

/**
 * Returns true when an active SillyTavern preset has interactive choice cards
 * (`ui_choices_enabled` / `<lk_choices>`) turned on, so the reading room can
 * auto-hide Ark Lite's redundant bottom `AI gợi ý` drawer by default.
 */
export function hasSillyTavernChoicesEnabled(
  pack: SillyTavernPresetPack | null | undefined,
): boolean {
  if (!pack || !Array.isArray(pack.prompts)) return false;

  let explicitVarState: boolean | null = null;
  let hasChoicesPromptOn = false;

  const setvarRe =
    /\{\{\s*setvar\s*::\s*ui_choices_enabled\s*::\s*([^}]*)\}\}/gi;

  for (const item of pack.prompts) {
    if (!item || !item.enabled || item.isMarker) continue;

    const id = (item.identifier || '').trim();
    const rawContent = item.content || '';
    const cleanedContent = rawContent.replace(/\{\{\/\/[\s\S]*?\}\}/g, '');

    // Check explicit {{setvar::ui_choices_enabled::...}} assignments in order
    let match: RegExpExecArray | null;
    setvarRe.lastIndex = 0;
    while ((match = setvarRe.exec(cleanedContent)) !== null) {
      const val = (match[1] || '').trim().toLowerCase();
      if (
        val === '' ||
        val === '0' ||
        val === 'false' ||
        val === 'off' ||
        val === 'no' ||
        val === 'none'
      ) {
        explicitVarState = false;
      } else {
        explicitVarState = true;
      }
    }

    if (
      /^(?:ui_choices(?:_enabled)?|lk_choices|action_choices|choice_cards)$/i.test(
        id,
      ) ||
      /ui_choices_enabled/i.test(id)
    ) {
      hasChoicesPromptOn = true;
    } else if (/<lk_choices[\s>]/i.test(cleanedContent)) {
      hasChoicesPromptOn = true;
    }
  }

  if (explicitVarState !== null) {
    return explicitVarState;
  }
  return hasChoicesPromptOn;
}

export const ST_NO_LEGACY_PARALLEL_DIRECTIVE =
  '[ĐỊNH DẠNG BẮT BUỘC: Tuyệt đối KHÔNG viết mục "[Thế giới song song]" dạng văn bản gạch đầu dòng cũ ở cuối truyện; chỉ sử dụng đúng cấu trúc thẻ của Preset SillyTavern hiện hành.]';

const LEGACY_PARALLEL_HEADER_RE =
  /^\s*(?:#{1,6}\s*)?(?:[*_~`>\s]*)(?:[\p{Extended_Pictographic}\uFE0F\s]*)?(?:(?:\*{1,2})?\[\s*(?:Thế\s*giới\s*song\s*song|Sổ\s*tuyến\s*ẩn)(?:\s*[^\]]{0,36})?\s*\](?:\*{1,2})?|(?:\*{1,2}|#{1,4}\s*)\s*(?:Thế\s*giới\s*song\s*song|Sổ\s*tuyến\s*ẩn)(?:\*{1,2})?)\s*[:：\-–—]?\s*(.*)$/iu;

const LEGACY_PARALLEL_BOUNDARY_RE =
  /^\s*(?:(?:🎮|⚽|📊|🏢|📋|🧭|🗓️|⛰️|✍️?|🌐|🌌|🔮|🧬|💼)\s*\[|\[\s*(?:EIDOLON|KAIRO|EA\s*SPORTS|THÁI\s*SƠ|KHỞI\s*ĐIỂM|REAL\s*WORLD|HOÀNG\s*THIÊN|MINH\s*KÍNH|TRÙNG\s*SÀO|TYCOON|KHÁC\s*BIỆT|BẢNG\s*TRẠNG\s*THÁI|HUD|Gợi\s*ý|Lựa\s*chọn)\b|<\/?(?:mvu_state|UpdateVariable|JSONPatch|lk_[a-z0-9_-]+|wave_mind|wave_parallel|parallel_world|inner_thought|visual_memory|story_image_prompts)\b|:::[a-z0-9_-]+)/iu;

const LEGACY_PARALLEL_DIVIDER_RE = /^\s*(?:[-*_]{3,}|═{3,}|─{3,}|━{3,})\s*$/;

/**
 * Strips legacy Ark Lite `[Thế giới song song]` / `<wave_parallel>` sections
 * and all their trailing bullet lines from past assistant messages when a
 * SillyTavern preset is active, breaking historical format inertia.
 */
export function stripLegacyParallelWorldBlock(rawText: string): string {
  if (!rawText) return rawText;
  if (
    !/(?:Thế\s*giới\s*song\s*song|Sổ\s*tuyến\s*ẩn|<wave_parallel|<parallel_world)/i.test(
      rawText,
    )
  ) {
    return rawText;
  }

  let working = rawText.replace(
    /<(?:wave_parallel|parallel_world)\b[^>]*>[\s\S]*?(?:<\/(?:wave_parallel|parallel_world)\s*>|(?=\n\s*(?:(?:🎮|⚽|📊|🏢|📋|🧭|🗓️|⛰️|✍️?|🌐|🌌|🔮|🧬|💼)\s*\[|<\/?(?:mvu_state|UpdateVariable|lk_[a-z0-9_-]+|wave_mind|visual_memory|story_image_prompts)\b))|$)/gi,
    '\n',
  );

  const lines = working.split(/\r?\n/);
  const keptLines: string[] = [];
  let inParallelSection = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (LEGACY_PARALLEL_HEADER_RE.test(line)) {
      inParallelSection = true;
      continue;
    }

    if (inParallelSection) {
      if (LEGACY_PARALLEL_BOUNDARY_RE.test(line)) {
        inParallelSection = false;
        keptLines.push(line);
        continue;
      }
      if (LEGACY_PARALLEL_DIVIDER_RE.test(line)) {
        let probe = i + 1;
        while (probe < lines.length && !lines[probe].trim()) probe += 1;
        const nextLine = probe < lines.length ? lines[probe] : '';
        if (!nextLine || LEGACY_PARALLEL_BOUNDARY_RE.test(nextLine)) {
          inParallelSection = false;
        }
        continue;
      }
      continue;
    }

    keptLines.push(line);
  }

  working = keptLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(?:\n\s*(?:[-*_]{3,}|═{3,}|─{3,}|━{3,})\s*)+$/g, '')
    .trim();

  return working;
}

/**
 * Auto-enables `ui_parallel_enabled` (Thẻ · Tuyến Ngầm Song Song Hậu Trường)
 * when activating a Kính Giới V2.1 (`extensions.lk_prism_meta`) preset pack
 * so it seamlessly replaces Ark Lite's legacy `[Thế giới song song]` block.
 */
export function enableUiParallelInLkPrismPack(
  pack: SillyTavernPresetPack,
): { pack: SillyTavernPresetPack; enabledNow: boolean } {
  if (!hasLkPrismMeta(pack) || !Array.isArray(pack.prompts)) {
    return { pack, enabledNow: false };
  }

  let enabledNow = false;
  const nextPrompts = pack.prompts.map((item) => {
    if (!item || item.isMarker) return item;
    const id = (item.identifier || '').trim().toLowerCase();
    const name = (item.name || '').trim().toLowerCase();
    const isParallelCardItem =
      id === 'ui_parallel_enabled' ||
      id === 'ui_parallel' ||
      /ui_parallel_enabled/i.test(id) ||
      /tuyến\s*ngầm\s*song\s*song/i.test(name);

    if (isParallelCardItem && !item.enabled) {
      enabledNow = true;
      return { ...item, enabled: true };
    }
    return item;
  });

  if (!enabledNow) {
    return { pack, enabledNow: false };
  }
  return {
    pack: { ...pack, prompts: nextPrompts },
    enabledNow: true,
  };
}



