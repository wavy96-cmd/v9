import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cpu,
  Download,
  Globe,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  MoreHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  STORY_IMAGE_POSITION_META,
  type StoryImageGenerationProgress,
  type StoryImageItem,
  type StoryImagePosition,
  type Turn,
} from '../types/ark';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import {
  parseStoryTurnStream,
  sanitizeFateUiSpeakerTokens,
  stripHiddenSceneAuditTags,
} from '../utils/saveParser';
import {
  applySillyTavernRegexRules,
  getSillyTavernRegexVersion,
  hasActiveLkpDisplayRegexRules,
  hasLkpHtmlMarkup,
  subscribeSillyTavernRegexRules,
} from '../utils/sillyTavernPreset';
import { StoryBeatImageCard } from './StoryBeatImageCard';
import {
  FateUiRenderer,
  hasFateUiMarkup,
  splitStoryIntoFateUiSegments,
  stripTechnicalAiTags,
  type StoryFateUiSegment,
} from './FateUiRenderer';

type ParsedTurnStream = ReturnType<typeof parseStoryTurnStream>;

interface ExtractedSidePanels {
  proseText: string;
  parallelWorldText: string;
}

const MAX_SIDE_PANEL_CACHE = 48;
const sidePanelExtractCache = new Map<string, ExtractedSidePanels>();

const INNER_THOUGHT_HEADER_RE =
  /^\s*(?:#{1,6}\s*)?(?:[*_~`>\s]*)(?:[\p{Extended_Pictographic}\uFE0F\s]*)?(?:\*{1,2})?\[\s*Tiếng\s*lòng(?:\s*[^\]]{0,32})?\s*\](?:\*{1,2})?\s*[:：\-–—]?\s*(.*)$/iu;
const PARALLEL_WORLD_HEADER_RE =
  /^\s*(?:#{1,6}\s*)?(?:[*_~`>\s]*)(?:[\p{Extended_Pictographic}\uFE0F\s]*)?(?:(?:\*{1,2})?\[\s*(?:Thế\s*giới\s*song\s*song|Sổ\s*tuyến\s*ẩn)(?:\s*[^\]]{0,36})?\s*\](?:\*{1,2})?|(?:\*{1,2}|#{1,4}\s*)\s*(?:Thế\s*giới\s*song\s*song|Sổ\s*tuyến\s*ẩn)(?:\*{1,2})?)\s*[:：\-–—]?\s*(.*)$/iu;
const HUD_OR_BLOCK_BOUNDARY_RE =
  /^\s*(?:[-*_]{3,}\s*$|═{3,}|─{3,}|━{3,}|(?:🎮|⚽|📊|🏢|📋|🧭|🗓️|⛰️|✍️?|🌐|🌌|🔮|🧬|💼)\s*\[|\[\s*(?:EIDOLON|KAIRO|EA\s*SPORTS|THÁI\s*SƠ|KHỞI\s*ĐIỂM|REAL\s*WORLD|HOÀNG\s*THIÊN|MINH\s*KÍNH|TRÙNG\s*SÀO|TYCOON|KHÁC\s*BIỆT|BẢNG\s*TRẠNG\s*THÁI|HUD|Gợi\s*ý|Lựa\s*chọn)\b|<\/?(?:mvu_state|UpdateVariable|JSONPatch|lk_choices|wave_mind|wave_parallel|parallel_world|inner_thought|lk_mind|lk_review|visual_memory|story_image_prompts)\b)/iu;
const STRICT_NON_DIVIDER_BOUNDARY_RE =
  /^\s*(?:(?:🎮|⚽|📊|🏢|📋|🧭|🗓️|⛰️|✍️?|🌐|🌌|🔮|🧬|💼)\s*\[|\[\s*(?:EIDOLON|KAIRO|EA\s*SPORTS|THÁI\s*SƠ|KHỞI\s*ĐIỂM|REAL\s*WORLD|HOÀNG\s*THIÊN|MINH\s*KÍNH|TRÙNG\s*SÀO|TYCOON|KHÁC\s*BIỆT|BẢNG\s*TRẠNG\s*THÁI|HUD|Gợi\s*ý|Lựa\s*chọn)\b|<\/?(?:mvu_state|UpdateVariable|JSONPatch|lk_choices|wave_mind|wave_parallel|parallel_world|inner_thought|lk_mind|lk_review|visual_memory|story_image_prompts)\b)/iu;
const DIVIDER_ONLY_LINE_RE = /^\s*(?:[-*_]{3,}|═{3,}|─{3,}|━{3,})\s*$/;

function cleanExtractedParallelBody(rawBody: string): string {
  const lines = String(rawBody || '').split(/\r?\n/);
  const cleaned: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (cleaned.length === 0) {
      if (!trimmed || DIVIDER_ONLY_LINE_RE.test(trimmed)) continue;
      const redundantHeader = PARALLEL_WORLD_HEADER_RE.exec(lines[i]);
      if (redundantHeader) {
        const inlineRest = (redundantHeader[1] || '').trim();
        if (inlineRest) cleaned.push(inlineRest);
        continue;
      }
    }
    cleaned.push(lines[i]);
  }
  while (cleaned.length > 0 && (!cleaned[cleaned.length - 1].trim() || DIVIDER_ONLY_LINE_RE.test(cleaned[cleaned.length - 1].trim()))) {
    cleaned.pop();
  }
  return cleaned.join('\n').trim();
}

function extractCollapsibleSidePanels(
  rawMainText: string,
  disabled: boolean,
): ExtractedSidePanels {
  if (disabled || !rawMainText) {
    return {
      proseText: rawMainText || '',
      parallelWorldText: '',
    };
  }

  const cached = sidePanelExtractCache.get(rawMainText);
  if (cached) {
    sidePanelExtractCache.delete(rawMainText);
    sidePanelExtractCache.set(rawMainText, cached);
    return cached;
  }

  // Only extract [Thế giới song song] / <wave_parallel> into the bottom panel.
  // Keep Tiếng lòng (<wave_mind>, <inner_thought>, [Tiếng lòng]) INLINE right inside proseText!
  if (
    !/(?:Thế\s*giới\s*song\s*song|Sổ\s*tuyến\s*ẩn|<wave_parallel|<parallel_world)/i.test(
      rawMainText,
    )
  ) {
    const plainResult: ExtractedSidePanels = {
      proseText: rawMainText,
      parallelWorldText: '',
    };
    if (sidePanelExtractCache.size >= MAX_SIDE_PANEL_CACHE) {
      const oldestKey = sidePanelExtractCache.keys().next().value;
      if (oldestKey !== undefined) sidePanelExtractCache.delete(oldestKey);
    }
    sidePanelExtractCache.set(rawMainText, plainResult);
    return plainResult;
  }

  const parallelParts: string[] = [];
  let working = rawMainText;

  // 1. Extract explicit XML tags (<wave_parallel>, <parallel_world>) including unclosed streaming tails
  working = working.replace(
    /<(?:wave_parallel|parallel_world)\b[^>]*>([\s\S]*?)(?:<\/(?:wave_parallel|parallel_world)\s*>|(?=\n\s*(?:(?:🎮|⚽|📊|🏢|📋|🧭|🗓️|⛰️|✍️?|🌐|🌌|🔮|🧬|💼)\s*\[|<\/?(?:mvu_state|UpdateVariable|lk_choices|wave_mind)\b))|$)/gi,
    (_m, body: string) => {
      const cleaned = cleanExtractedParallelBody(String(body || ''));
      if (cleaned) parallelParts.push(cleaned);
      return '\n';
    },
  );

  // 2. Extract bracketed / markdown-headed sections ([Thế giới song song] / [Sổ tuyến ẩn])
  const lines = working.split(/\r?\n/);
  const keptLines: string[] = [];
  let inParallelPanel = false;
  let activeBuffer: string[] = [];

  const flushParallelPanel = () => {
    if (!inParallelPanel) return;
    const joined = cleanExtractedParallelBody(activeBuffer.join('\n'));
    if (joined) {
      parallelParts.push(joined);
    }
    inParallelPanel = false;
    activeBuffer = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const parallelMatch = PARALLEL_WORLD_HEADER_RE.exec(line);
    if (parallelMatch) {
      flushParallelPanel();
      inParallelPanel = true;
      const inlineRest = (parallelMatch[1] || '').trim();
      if (inlineRest) activeBuffer.push(inlineRest);
      continue;
    }

    if (inParallelPanel) {
      if (STRICT_NON_DIVIDER_BOUNDARY_RE.test(line)) {
        flushParallelPanel();
        keptLines.push(line);
        continue;
      }
      if (DIVIDER_ONLY_LINE_RE.test(line)) {
        let probe = i + 1;
        while (probe < lines.length && !lines[probe].trim()) probe += 1;
        const nextLine = probe < lines.length ? lines[probe] : '';
        if (!nextLine || STRICT_NON_DIVIDER_BOUNDARY_RE.test(nextLine)) {
          flushParallelPanel();
        }
        continue;
      }
      activeBuffer.push(line);
      continue;
    }

    keptLines.push(line);
  }
  flushParallelPanel();

  const cleanedProse = keptLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(?:\n\s*[-*_]{3,}\s*)+$/g, '')
    .trim();

  const result: ExtractedSidePanels = {
    proseText: cleanedProse,
    parallelWorldText: parallelParts.join('\n\n').trim(),
  };
  if (sidePanelExtractCache.size >= MAX_SIDE_PANEL_CACHE) {
    const oldestKey = sidePanelExtractCache.keys().next().value;
    if (oldestKey !== undefined) sidePanelExtractCache.delete(oldestKey);
  }
  sidePanelExtractCache.set(rawMainText, result);
  return result;
}

const IS_COMPACT_MOBILE_VIEWPORT =
  typeof window !== 'undefined' && window.innerWidth < 640;

const STORY_PROSE_CONTAINER_CLASS =
  'min-w-0 max-w-full break-words [overflow-wrap:anywhere] text-[15.5px] sm:text-[16px] leading-[1.82] text-slate-200/95 selection:bg-sky-400/25';

const SKIP_CODE_TAGS: ReadonlySet<string> = new Set(['code', 'rt', 'rp']);
const SKIP_CODE_AND_BUTTON_TAGS: ReadonlySet<string> = new Set([
  'code',
  'button',
  'rt',
  'rp',
]);

// ============================================================================
// Kính Giới V2.1 (lkp-*) Safe HTML/CSS Renderer, SmartTheme :root Vars & Actions
// ============================================================================

const SMART_THEME_STYLE_ID = 'ark-st-smarttheme-vars';
const LKP_CHOICE_MODE_STORAGE_KEY = 'ark_lite_lkp_choice_mode_v1';
type LkpChoiceMode = 'send' | 'fill';

function ensureSmartThemeRootVars(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(SMART_THEME_STYLE_ID)) return;
  const styleEl = document.createElement('style');
  styleEl.id = SMART_THEME_STYLE_ID;
  styleEl.textContent = `:root {
  --SmartThemeBodyColor: #e2e8f0;
  --SmartThemeEmColor: #cbd5e1;
  --SmartThemeUnderlineColor: #7dd3fc;
  --SmartThemeQuoteColor: #93c5fd;
  --SmartThemeBlurTintColor: rgba(15, 23, 42, 0.88);
  --SmartThemeChatTintColor: rgba(15, 23, 42, 0.78);
  --SmartThemeUserMesBlurTintColor: rgba(30, 41, 59, 0.72);
  --SmartThemeBotMesBlurTintColor: rgba(15, 23, 42, 0.85);
  --SmartThemeBorderColor: rgba(148, 163, 184, 0.22);
  --SmartThemeShadowColor: rgba(2, 6, 23, 0.55);
}
:where(.lkp-render-root) {
  max-width: 100%;
  overflow-wrap: anywhere;
}
:where(.lkp-render-root .lkp-w) {
  max-width: 100%;
  box-sizing: border-box;
}
:where(.lkp-render-root button[data-lkp-send]),
:where(.lkp-render-root button[data-lkp-cmode]) {
  cursor: pointer;
  touch-action: manipulation;
}
:where(.lkp-render-root button[data-lkp-send][data-lkp-done="1"]) {
  opacity: 0.72;
  outline: 1px solid rgba(56, 189, 248, 0.48);
}
:where(.lkp-render-root .ark-ui-island),
:where(.lkp-render-root .ark-ui-island p),
:where(.lkp-render-root .ark-ui-island div),
:where(.lkp-render-root .ark-ui-island summary),
:where(.lkp-render-root .ark-ui-island li) {
  text-indent: 0;
}`;
  document.head.appendChild(styleEl);
}

const LKP_FORBIDDEN_SUBTREE_TAGS: ReadonlySet<string> = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'audio',
  'video',
  'source',
  'track',
  'portal',
  'noscript',
  'template',
  'foreignobject',
]);

const LKP_ALLOWED_TAGS: ReadonlySet<string> = new Set([
  'div',
  'span',
  'p',
  'br',
  'hr',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'nav',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'figure',
  'figcaption',
  'details',
  'summary',
  'button',
  'label',
  'progress',
  'meter',
  'mark',
  'small',
  'sub',
  'sup',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'q',
  'cite',
  'abbr',
  'time',
  'kbd',
  'var',
  'ruby',
  'rt',
  'rp',
  'rb',
  'rtc',
  'wbr',
  'a',
  'img',
  'style',
  'svg',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'use',
  'symbol',
  'title',
]);

const LKP_ALLOWED_ATTRS: ReadonlySet<string> = new Set([
  'class',
  'id',
  'style',
  'title',
  'dir',
  'lang',
  'role',
  'tabindex',
  'open',
  'disabled',
  'type',
  'value',
  'name',
  'colspan',
  'rowspan',
  'scope',
  'headers',
  'alt',
  'width',
  'height',
  'loading',
  'decoding',
  'href',
  'src',
  'target',
  'rel',
  'viewbox',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'points',
  'transform',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'xmlns',
  'preserveaspectratio',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'min',
  'max',
]);

const LKP_SKIP_PROSE_TEXT_TAGS: ReadonlySet<string> = new Set([
  'style',
  'pre',
  'code',
  'button',
  'summary',
  'rt',
  'rp',
  'svg',
  'title',
]);

const LKP_BLOCK_BOUNDARY_TAGS: ReadonlySet<string> = new Set([
  'style',
  'div',
  'details',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'nav',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'ul',
  'ol',
  'dl',
  'table',
  'figure',
  'hr',
]);

const LKP_PROSE_SHELL_CLASS_RE =
  /\b(?:lkp-w|lkp-paper|lkp-folio|lkp-prose|lkp-story|lkp-body|lkp-content|lkp-main|lkp-text|lkp-chapter|lkp-scene|lkp-narrative|lkp-stage|lkp-wrap|lkp-inner|lkp-page|lkp-frame)\b/i;
const LKP_WIDGET_CLASS_RE =
  /\b(?:lkp-status|lkp-ccard|lkp-ch-wrap|lkp-mind|lkp-cot-box|lkp-hud|lkp-card|lkp-bar|lkp-grid|lkp-hdr|lkp-hd|lkp-ft|lkp-nav|lkp-parallel|lkp-panel|lkp-badge|lkp-tag|lkp-chip|lkp-row|lkp-col|lkp-stat|lkp-meter|lkp-btn|lkp-choice)\b/i;
const LKP_WIDGET_TAGS: ReadonlySet<string> = new Set([
  'details',
  'summary',
  'button',
  'table',
  'pre',
  'code',
  'style',
  'svg',
  'header',
  'footer',
  'nav',
  'aside',
]);
const LKP_PROSE_SHELL_TAGS: ReadonlySet<string> = new Set([
  'div',
  'section',
  'article',
  'main',
]);

type LkpFateBlockList = Extract<StoryFateUiSegment, { kind: 'fate_ui' }>['blocks'];

interface LkpCompiledDisplayResult {
  html: string;
  hasCotBox: boolean;
  fateBlocks: LkpFateBlockList[];
}

const LKP_HTML_CACHE_MAX = 36;
const lkpHtmlCache = new Map<string, LkpCompiledDisplayResult>();

const FATE_SLOT_TOKEN_RE = /ARKFATESLOT_(\d+)_END/g;
const LKP_INLINE_TOKEN_OPEN = '\uE001LKPINL';
const LKP_INLINE_TOKEN_CLOSE = '\uE002';
const LKP_INLINE_TOKEN_RE = /\uE001LKPINL(\d+)\uE002/g;
const MASK_NON_STORY_TAGS_RE =
  /<(style|lk_cot|tawa_cot|thinking|thought|cot|reasoning|lk_choices|lk_review)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

function extractFateUiPlaceholdersForLkp(
  rawText: string,
  startIndex = 0,
): {
  textWithTokens: string;
  fateBlocks: LkpFateBlockList[];
} {
  if (!rawText) {
    return { textWithTokens: rawText, fateBlocks: [] };
  }

  // Temporarily mask <style>, CoT, and control tags so :::news / :::wechat examples inside CoT aren't extracted as UI cards
  const maskedBlocks: string[] = [];
  const maskedRaw = rawText.replace(MASK_NON_STORY_TAGS_RE, (full) => {
    const idx = maskedBlocks.length;
    maskedBlocks.push(full);
    return `ARKMASKEDBLOCK_${idx}_END`;
  });

  // Normalize :::type and <fate_ui> line boundaries so inline WeChat / Bank / News / Dashboard blocks are always caught
  const maskedText = normalizeFateUiLineBoundaries(maskedRaw);

  if (!hasFateUiMarkup(maskedText)) {
    return { textWithTokens: rawText, fateBlocks: [] };
  }

  const segments = splitStoryIntoFateUiSegments(maskedText);
  const fateBlocks: LkpFateBlockList[] = [];
  const parts: string[] = [];

  for (const seg of segments) {
    if (seg.kind === 'fate_ui') {
      const slotIndex = startIndex + fateBlocks.length;
      fateBlocks.push(seg.blocks);
      parts.push(`\n\nARKFATESLOT_${slotIndex}_END\n\n`);
    } else {
      parts.push(seg.text);
    }
  }

  if (fateBlocks.length === 0) {
    return { textWithTokens: rawText, fateBlocks: [] };
  }

  let restored = parts.join('');
  if (maskedBlocks.length > 0) {
    restored = restored.replace(
      /ARKMASKEDBLOCK_(\d+)_END/g,
      (_m, idxStr: string) => maskedBlocks[Number(idxStr)] ?? '',
    );
  }

  return { textWithTokens: restored, fateBlocks };
}

function sanitizeLkpCssText(rawCss: string): string {
  if (!rawCss) return '';
  return rawCss
    .replace(/@import\b[^;]*(?:;|$)/gi, '')
    .replace(/expression\s*\(/gi, 'invalid-expr(')
    .replace(/-moz-binding\s*:[^;]*(?:;|$)/gi, '')
    .replace(/behavior\s*:[^;]*(?:;|$)/gi, '')
    .replace(
      /url\(\s*(['"]?)\s*(?:javascript:|vbscript:|data:(?!image\/))[^)]*\)/gi,
      'none',
    )
    .replace(/<\/style/gi, '<\\/style');
}

function sanitizeLkpInlineStyle(rawStyle: string): string {
  if (!rawStyle) return '';
  return rawStyle
    .replace(/@import\b[^;]*(?:;|$)/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/-moz-binding\s*:[^;]*(?:;|$)/gi, '')
    .replace(/behavior\s*:[^;]*(?:;|$)/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, '')
    .trim();
}

function isSafeLkpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    /^data:image\/(?:png|jpeg|jpg|gif|webp|avif);base64,/i.test(lower)
  ) {
    return true;
  }
  // Allow relative URLs with no scheme colon before first slash/query/hash
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx < 0) return true;
  const slashIdx = trimmed.search(/[/?#]/);
  return slashIdx >= 0 && slashIdx < colonIdx;
}

function stripArkInternalTagsForLkp(rawAssistant: string): string {
  if (!rawAssistant) return '';
  return stripHiddenSceneAuditTags(rawAssistant)
    .replace(
      /<(mvu_state|UpdateVariable|JSONPatch|story_image_prompts|visual_memory|world_event)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      '',
    )
    .replace(
      /<(mvu_state|UpdateVariable|JSONPatch|story_image_prompts|visual_memory|world_event)\b[^>]*>[\s\S]*$/gi,
      '',
    )
    .trim();
}

function formatLkpInlineMarkdown(
  rawText: string,
  searchRegex: RegExp | null,
): string {
  let html = escapeHtml(rawText);

  // Fallback <lk_ruby> if any remained raw
  if (html.includes('&lt;lk_ruby')) {
    html = html
      .replace(
        /&lt;lk_ruby\b(?:(?!&gt;).)*?\brt=(?:&quot;((?:(?!&quot;).)*?)&quot;|&#39;((?:(?!&#39;).)*?)&#39;|([^\s&]+))(?:(?!&gt;).)*?&gt;([\s\S]*?)&lt;\/lk_ruby\s*&gt;/gi,
        (
          _m,
          rtDq: string | undefined,
          rtSq: string | undefined,
          rtBare: string | undefined,
          baseText: string,
        ) => {
          const rt = (rtDq ?? rtSq ?? rtBare ?? '').trim();
          const base = (baseText || '').trim();
          if (!base) return '';
          if (!rt) return base;
          return `<ruby class="mx-[1px] align-baseline">${base}<rp class="sr-only"> (</rp><rt class="px-0.5 text-[10px] font-normal leading-none opacity-80 select-none">${rt}</rt><rp class="sr-only">)</rp></ruby>`;
        },
      )
      .replace(/&lt;\/?lk_ruby\b(?:(?!&gt;).)*?&gt;/gi, '');
  }

  // Lightweight inline Markdown emphasis for raw prose inside/outside .lkp-w
  if (html.includes('*') || html.includes('~')) {
    html = transformTextNodes(
      html,
      (txt) =>
        txt
          .replace(
            /\*\*\*([^*\n]+?)\*\*\*/g,
            '<strong><em>$1</em></strong>',
          )
          .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
          .replace(/~~([^~\n]+?)~~/g, '<s>$1</s>')
          .replace(
            /(^|[\s(\[—–\-:"“「…&;])\*([^*\n]+?)\*(?=$|[\s)\].,;:!?"”」—–\-…])/g,
            '$1<em>$2</em>',
          ),
      SKIP_CODE_TAGS,
    );
  }

  if (searchRegex) {
    html = transformTextNodes(
      html,
      (txt) => {
        searchRegex.lastIndex = 0;
        return txt.replace(
          searchRegex,
          '<mark class="rounded bg-amber-400/30 px-0.5 text-amber-100">$1</mark>',
        );
      },
      SKIP_CODE_TAGS,
    );
  }

  return html;
}

function formatLkpProseTextSegment(
  rawText: string,
  searchRegex: RegExp | null,
): string {
  let html = formatLkpInlineMarkdown(rawText, searchRegex);

  // Convert paragraph breaks & line breaks inside non-paragraph-wrapped elements
  if (html.includes('\n')) {
    html = html
      .replace(/\r\n/g, '\n')
      .replace(/\n{2,}/g, '<span class="block h-3" aria-hidden="true"></span>')
      .replace(/\n/g, '<br>');
  }

  return html;
}

function isLkpBlockSibling(node: ChildNode | null): boolean {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = (node as Element).tagName.toLowerCase();
  return LKP_BLOCK_BOUNDARY_TAGS.has(tag);
}

function isLkpWidgetElement(el: Element): boolean {
  if (el.hasAttribute('data-ark-fate-slot')) return true;
  const tag = el.tagName.toLowerCase();
  if (LKP_WIDGET_TAGS.has(tag)) return true;
  const cls = el.getAttribute('class') || '';
  return Boolean(cls && LKP_WIDGET_CLASS_RE.test(cls));
}

function isLkpOuterProseShellDiv(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (!LKP_PROSE_SHELL_TAGS.has(tag)) return false;
  if (isLkpWidgetElement(el)) return false;
  const cls = el.getAttribute('class') || '';
  const hasProseShellClass = Boolean(cls && LKP_PROSE_SHELL_CLASS_RE.test(cls));

  let hasDirectNonEmptyProse = false;
  let hasRichArkBlockSyntax = false;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const val = child.nodeValue || '';
      if (val.trim()) {
        hasDirectNonEmptyProse = true;
        if (
          val.includes('\n') ||
          HUD_BLOCK_HEADER_RE.test(val) ||
          SYSTEM_NOTICE_LINE_RE.test(val.trim()) ||
          BOX_DRAWING_LINE_RE.test(val.trim()) ||
          INNER_THOUGHT_HEADER_RE.test(val) ||
          val.includes(':::') ||
          /<(?:wave_mind|inner_thought|fate_ui)\b/i.test(val)
        ) {
          hasRichArkBlockSyntax = true;
        }
      }
    } else if (
      child.nodeType === Node.ELEMENT_NODE &&
      !LKP_BLOCK_BOUNDARY_TAGS.has((child as Element).tagName.toLowerCase()) &&
      (child as Element).tagName.toLowerCase() !== 'br'
    ) {
      hasDirectNonEmptyProse = true;
    }
  }

  if (!hasDirectNonEmptyProse) return false;
  return hasProseShellClass || hasRichArkBlockSyntax;
}

function restoreInlineNodesInSubtree(
  doc: Document,
  root: Node,
  inlineNodes: Node[],
): void {
  if (inlineNodes.length === 0) return;
  const walk = (parent: Node) => {
    const children = Array.from(parent.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.nodeValue || '';
        if (!text.includes(LKP_INLINE_TOKEN_OPEN)) continue;
        const frag = doc.createDocumentFragment();
        let lastIdx = 0;
        LKP_INLINE_TOKEN_RE.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = LKP_INLINE_TOKEN_RE.exec(text)) !== null) {
          if (match.index > lastIdx) {
            frag.appendChild(doc.createTextNode(text.slice(lastIdx, match.index)));
          }
          const nodeIdx = Number(match[1]);
          const orig = inlineNodes[nodeIdx];
          if (orig) {
            frag.appendChild(orig.cloneNode(true));
          }
          lastIdx = match.index + match[0].length;
        }
        if (lastIdx < text.length) {
          frag.appendChild(doc.createTextNode(text.slice(lastIdx)));
        }
        parent.replaceChild(frag, child);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child);
      }
    }
  };
  walk(root);
}

/**
 * Runs Ark Lite's full block & inline story compiler (`compileStoryTextToHtml`) on every
 * prose + inline-element run inside a Kính Giới (`lkp-*`) prose shell, preserving all live
 * Kính Giới inline elements (such as `<span class="lkp-dlg">`, `<ruby>`, `<em>`, `<strong>`)
 * while rendering 100% of Ark Lite UI blocks (World HUDs, System Notices, Box-Drawing HUDs,
 * Markdown Tables, Inline Mind Cards, fallback `:::type` cards, stat/rarity highlights, and
 * clickable character names) seamlessly alongside Kính Giới widgets.
 */
function wrapLkpDirectProseIntoParagraphs(
  doc: Document,
  container: Element,
  highlightQuery: string,
  charMatcher: CharacterMatcher,
): void {
  const children = Array.from(container.childNodes);
  const outNodes: Node[] = [];
  let runChunks: string[] = [];
  let runInlineNodes: Node[] = [];

  const flushProseRun = () => {
    if (runChunks.length === 0) return;
    const combinedText = runChunks.join('');
    const savedInlineNodes = runInlineNodes;
    runChunks = [];
    runInlineNodes = [];

    if (!combinedText.trim() && savedInlineNodes.length === 0) {
      return;
    }

    const compiledHtml = compileStoryTextToHtml(combinedText, {
      showRawTags: false,
      highlightQuery,
      charMatcher,
      useCache: false,
    });

    if (!compiledHtml) return;

    const tpl = doc.createElement('div');
    tpl.innerHTML = compiledHtml;
    restoreInlineNodesInSubtree(doc, tpl, savedInlineNodes);

    while (tpl.firstChild) {
      const node = tpl.firstChild;
      tpl.removeChild(node);
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        const tag = el.tagName.toLowerCase();
        if (tag === 'p') {
          el.className = 'my-3 leading-relaxed';
        } else if (
          tag === 'details' ||
          tag === 'div' ||
          tag === 'blockquote' ||
          tag === 'pre' ||
          tag === 'table'
        ) {
          el.classList.add('ark-ui-island');
        }
      }
      outNodes.push(node);
    }
  };

  for (const child of children) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'br') {
        runChunks.push('\n');
        continue;
      }
      if (LKP_BLOCK_BOUNDARY_TAGS.has(tag)) {
        flushProseRun();
        outNodes.push(el);
        continue;
      }
      // Inline Kính Giới element (e.g. <span class="lkp-dlg">, <em>, <strong>, <ruby>)
      const idx = runInlineNodes.length;
      runInlineNodes.push(el);
      runChunks.push(`${LKP_INLINE_TOKEN_OPEN}${idx}${LKP_INLINE_TOKEN_CLOSE}`);
      continue;
    }

    if (child.nodeType === Node.TEXT_NODE) {
      const raw = (child.nodeValue || '').replace(/\r\n/g, '\n');
      if (raw) {
        runChunks.push(raw);
      }
    }
  }

  flushProseRun();

  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
  for (const node of outNodes) {
    container.appendChild(node);
  }
}

function compileLkpDisplayHtml(
  rawHtml: string,
  highlightQuery: string,
  useCache: boolean,
  preExtractedFateBlocks: LkpFateBlockList[] = [],
  charMatcher: CharacterMatcher = EMPTY_CHAR_MATCHER,
): LkpCompiledDisplayResult {
  const query = highlightQuery.trim();
  const canUseCache = useCache && preExtractedFateBlocks.length === 0;
  const cacheKey = canUseCache
    ? `${query}\u0001${charMatcher.signature}\u0001${rawHtml}`
    : '';
  if (canUseCache) {
    const cached = lkpHtmlCache.get(cacheKey);
    if (cached) {
      lkpHtmlCache.delete(cacheKey);
      lkpHtmlCache.set(cacheKey, cached);
      return cached;
    }
  }

  // Clean any Ark Lite internal tags & un-transformed raw Kính Giới control tags
  let preCleaned = stripArkInternalTagsForLkp(rawHtml)
    .replace(/<!--\s*lk_[\s\S]*?-->/gi, '')
    .replace(/<(lk_cot|lk_review|lk_choices)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(lk_cot|lk_review|lk_choices)\b[^>]*>[\s\S]*$/gi, '');

  // Fallback extraction if any WeChat / Bank / News / Dashboard / FateUI blocks remain in preCleaned
  const fateBlocks: LkpFateBlockList[] = [...preExtractedFateBlocks];
  const extra = extractFateUiPlaceholdersForLkp(preCleaned, fateBlocks.length);
  if (extra.fateBlocks.length > 0) {
    preCleaned = extra.textWithTokens;
    fateBlocks.push(...extra.fateBlocks);
  }

  // Replace FateUI slot placeholder tokens with dedicated block slot divs (protected by ark-ui-island)
  if (fateBlocks.length > 0) {
    preCleaned = preCleaned
      .replace(
        /<p\b[^>]*>\s*ARKFATESLOT_(\d+)_END\s*<\/p>/gi,
        '<div data-ark-fate-slot="$1" class="ark-ui-island my-3.5"></div>',
      )
      .replace(
        FATE_SLOT_TOKEN_RE,
        '<div data-ark-fate-slot="$1" class="ark-ui-island my-3.5"></div>',
      );
  }

  const searchRegex =
    query.length >= 2 ? new RegExp(`(${escapeRegExp(query)})`, 'giu') : null;

  if (typeof DOMParser === 'undefined') {
    const fallback: LkpCompiledDisplayResult = {
      html: preCleaned.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ''),
      hasCotBox: /\blkp-cot-box\b/i.test(preCleaned),
      fateBlocks,
    };
    return fallback;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(
    `<div id="__lkp_root__">${preCleaned}</div>`,
    'text/html',
  );

  // Collect any <style> blocks hoisted into <head> by HTML5 parser and prepend into root
  const root = doc.getElementById('__lkp_root__') || doc.body;
  const headStyles = Array.from(doc.head.querySelectorAll('style'));
  for (let idx = headStyles.length - 1; idx >= 0; idx -= 1) {
    const st = headStyles[idx];
    const cloned = doc.createElement('style');
    cloned.textContent = sanitizeLkpCssText(st.textContent || '');
    if (cloned.textContent.trim()) {
      root.insertBefore(cloned, root.firstChild);
    }
  }

  const sanitizeNodeTree = (
    parent: Node,
    skipProseFormat: boolean,
    deferDirectTextForParagraphWrap: boolean,
    insideLkpWidget: boolean,
  ): void => {
    const children = Array.from(parent.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.COMMENT_NODE) {
        parent.removeChild(child);
        continue;
      }

      if (child.nodeType === Node.TEXT_NODE) {
        if (skipProseFormat || deferDirectTextForParagraphWrap) continue;
        const val = child.nodeValue || '';
        if (!val.trim()) continue;
        // Only trim structural newlines adjacent to BLOCK siblings (never inline spans like .lkp-dlg)
        let normalized = val;
        if (isLkpBlockSibling(child.previousSibling)) {
          normalized = normalized.replace(/^[ \t]*\r?\n[ \t]*/, '');
        }
        if (isLkpBlockSibling(child.nextSibling)) {
          normalized = normalized.replace(/[ \t]*\r?\n[ \t]*$/, '');
        }
        const needsFormat =
          normalized.includes('\n') ||
          normalized.includes('**') ||
          normalized.includes('~~') ||
          normalized.includes('*') ||
          normalized.includes('<lk_ruby') ||
          Boolean(searchRegex);
        if (!needsFormat) {
          if (normalized !== val) child.nodeValue = normalized;
          continue;
        }
        const formatted = formatLkpProseTextSegment(normalized, searchRegex);
        const tpl = doc.createElement('span');
        tpl.innerHTML = formatted;
        const frag = doc.createDocumentFragment();
        while (tpl.firstChild) {
          frag.appendChild(tpl.firstChild);
        }
        parent.replaceChild(frag, child);
        continue;
      }

      if (child.nodeType !== Node.ELEMENT_NODE) {
        parent.removeChild(child);
        continue;
      }

      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (LKP_FORBIDDEN_SUBTREE_TAGS.has(tag)) {
        parent.removeChild(el);
        continue;
      }

      if (tag === 'style') {
        const cleanedCss = sanitizeLkpCssText(el.textContent || '');
        if (!cleanedCss.trim()) {
          parent.removeChild(el);
        } else {
          el.textContent = cleanedCss;
        }
        continue;
      }

      if (!LKP_ALLOWED_TAGS.has(tag)) {
        // Unwrap unknown tag while preserving its sanitized children
        sanitizeNodeTree(
          el,
          skipProseFormat,
          deferDirectTextForParagraphWrap,
          insideLkpWidget,
        );
        const frag = doc.createDocumentFragment();
        while (el.firstChild) {
          frag.appendChild(el.firstChild);
        }
        parent.replaceChild(frag, el);
        continue;
      }

      // Sanitize attributes strictly
      for (const attr of Array.from(el.attributes)) {
        const attrName = attr.name.toLowerCase();
        const attrVal = attr.value;

        if (
          attrName.startsWith('on') ||
          attrName === 'srcdoc' ||
          attrName === 'formaction' ||
          attrName === 'xlink:href'
        ) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (attrName.startsWith('data-') || attrName.startsWith('aria-')) {
          continue;
        }

        if (!LKP_ALLOWED_ATTRS.has(attrName)) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (attrName === 'style') {
          const safeStyle = sanitizeLkpInlineStyle(attrVal);
          if (safeStyle) {
            el.setAttribute('style', safeStyle);
          } else {
            el.removeAttribute('style');
          }
          continue;
        }

        if (attrName === 'href' || attrName === 'src') {
          if (tag === 'use' && !attrVal.trim().startsWith('#')) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (!isSafeLkpUrl(attrVal)) {
            el.removeAttribute(attr.name);
          }
          continue;
        }
      }

      if (tag === 'a') {
        const href = (el.getAttribute('href') || '').trim().toLowerCase();
        if (href.startsWith('http://') || href.startsWith('https://')) {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      }

      if (tag === 'button') {
        el.setAttribute('type', 'button');
      }

      const nextInsideWidget = insideLkpWidget || isLkpWidgetElement(el);
      const isOuterProseShell =
        !skipProseFormat && !insideLkpWidget && isLkpOuterProseShellDiv(el);
      sanitizeNodeTree(
        el,
        skipProseFormat || LKP_SKIP_PROSE_TEXT_TAGS.has(tag),
        isOuterProseShell,
        nextInsideWidget,
      );
      if (isOuterProseShell) {
        wrapLkpDirectProseIntoParagraphs(doc, el, query, charMatcher);
      }
    }
  };

  // Sanitize root (deferring root direct prose text nodes so we run the full Ark Lite compiler on them)
  sanitizeNodeTree(root, false, true, false);
  wrapLkpDirectProseIntoParagraphs(doc, root, query, charMatcher);

  const result: LkpCompiledDisplayResult = {
    html: root.innerHTML,
    hasCotBox: Boolean(root.querySelector('.lkp-cot-box')),
    fateBlocks,
  };

  if (canUseCache) {
    if (lkpHtmlCache.size >= LKP_HTML_CACHE_MAX) {
      const oldestKey = lkpHtmlCache.keys().next().value;
      if (oldestKey !== undefined) lkpHtmlCache.delete(oldestKey);
    }
    lkpHtmlCache.set(cacheKey, result);
  }

  return result;
}

function isLkpFillModeString(raw: string): boolean {
  return /fill|input|edit|draft|điền|nhập|sửa/i.test(raw || '');
}

function readStoredLkpChoiceMode(): LkpChoiceMode {
  try {
    if (typeof localStorage === 'undefined') return 'send';
    const raw = localStorage.getItem(LKP_CHOICE_MODE_STORAGE_KEY);
    return raw === 'fill' ? 'fill' : 'send';
  } catch {
    return 'send';
  }
}

function writeStoredLkpChoiceMode(mode: LkpChoiceMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LKP_CHOICE_MODE_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore storage errors
  }
}

function applyLkpChoiceModeToWrap(
  wrap: HTMLElement,
  mode: LkpChoiceMode,
  updateSingleButtonLabel: boolean,
): void {
  wrap.dataset.lkpMode = mode;
  const modeBtns = Array.from(
    wrap.querySelectorAll<HTMLButtonElement>('button[data-lkp-cmode]'),
  );
  if (modeBtns.length >= 2) {
    for (const btn of modeBtns) {
      const btnMode: LkpChoiceMode = isLkpFillModeString(
        `${btn.dataset.lkpCmode || ''} ${btn.textContent || ''}`,
      )
        ? 'fill'
        : 'send';
      const active = btnMode === mode;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.setAttribute('data-active', active ? '1' : '0');
      btn.classList.toggle('active', active);
      btn.classList.toggle('is-active', active);
    }
  } else if (modeBtns.length === 1) {
    const btn = modeBtns[0];
    btn.dataset.lkpCmode = mode;
    btn.setAttribute('data-lkp-mode', mode);
    btn.setAttribute('aria-pressed', mode === 'send' ? 'true' : 'false');
    if (updateSingleButtonLabel) {
      btn.textContent = mode === 'send' ? 'Gửi thẳng' : 'Điền ô';
    }
    btn.title =
      mode === 'send'
        ? 'Chế độ: Gửi thẳng (bấm để đổi sang Điền ô)'
        : 'Chế độ: Điền ô (bấm để đổi sang Gửi thẳng)';
  }
}

function resolveLkpChoiceModeFromWrap(wrap: HTMLElement | null): LkpChoiceMode {
  if (!wrap) return readStoredLkpChoiceMode();
  if (wrap.dataset.lkpMode === 'fill' || wrap.dataset.lkpMode === 'send') {
    return wrap.dataset.lkpMode;
  }
  const modeBtns = Array.from(
    wrap.querySelectorAll<HTMLButtonElement>('button[data-lkp-cmode]'),
  );
  if (modeBtns.length >= 2) {
    const activeBtn = modeBtns.find(
      (b) =>
        b.getAttribute('data-active') === '1' ||
        b.getAttribute('aria-pressed') === 'true' ||
        b.classList.contains('active') ||
        b.classList.contains('is-active'),
    );
    if (activeBtn) {
      return isLkpFillModeString(
        `${activeBtn.dataset.lkpCmode || ''} ${activeBtn.textContent || ''}`,
      )
        ? 'fill'
        : 'send';
    }
  } else if (modeBtns.length === 1) {
    const btn = modeBtns[0];
    const hint = `${btn.dataset.lkpCmode || ''} ${btn.textContent || ''}`;
    if (hint.trim()) {
      return isLkpFillModeString(hint) ? 'fill' : 'send';
    }
  }
  return readStoredLkpChoiceMode();
}

function findChatComposerTextarea(): HTMLTextAreaElement | null {
  if (typeof document === 'undefined') return null;
  const all = Array.from(document.querySelectorAll<HTMLTextAreaElement>('textarea'));
  const candidates = all.filter((el) => {
    if (el.disabled || el.readOnly) return false;
    if (el.closest('article') || el.closest('[role="dialog"]')) return false;
    const rects = el.getClientRects();
    return rects.length > 0;
  });
  return candidates.length > 0 ? candidates[candidates.length - 1] : null;
}

function findComposerSendButton(
  textarea: HTMLTextAreaElement,
): HTMLButtonElement | null {
  let container: HTMLElement | null = textarea.closest('form') || textarea.parentElement;
  for (let hop = 0; hop < 4 && container; hop += 1) {
    if (
      container.tagName === 'BODY' ||
      container.tagName === 'MAIN' ||
      container.querySelector('article')
    ) {
      break;
    }
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button'),
    ).filter((b) => !b.disabled && b.getClientRects().length > 0);

    const submitBtn = buttons.find((b) => b.type === 'submit');
    if (submitBtn) return submitBtn;

    const labeledSend = buttons.find((b) => {
      const label = `${b.getAttribute('aria-label') || ''} ${b.title || ''} ${b.textContent || ''}`.trim();
      if (
        /hủy|dừng|stop|cancel|ảnh|image|đính\s*kèm|attach|mic|ghi\s*âm|xóa|thao\s*tác/i.test(
          label,
        )
      ) {
        return false;
      }
      return /^(?:gửi|send)(?:\s|$)|gửi\s*(?:lượt|tin|ngay|đi|hành\s*động)/i.test(
        label,
      );
    });
    if (labeledSend) return labeledSend;

    const iconSend = buttons.find((b) =>
      Boolean(
        b.querySelector(
          'svg.lucide-send, svg.lucide-send-horizontal, svg.lucide-arrow-up',
        ),
      ),
    );
    if (iconSend) return iconSend;

    container = container.parentElement;
  }
  return null;
}

function dispatchLkpChoiceAction(text: string, mode: LkpChoiceMode): void {
  const cleanText = text.trim();
  if (!cleanText || typeof window === 'undefined') return;

  window.dispatchEvent(
    new CustomEvent('ark:lkp-choice', {
      detail: { text: cleanText, mode },
    }),
  );

  const textarea = findChatComposerTextarea();
  if (!textarea) return;

  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    'value',
  )?.set;
  if (nativeSetter) {
    nativeSetter.call(textarea, cleanText);
  } else {
    textarea.value = cleanText;
  }
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new Event('change', { bubbles: true }));

  if (mode === 'fill') {
    textarea.focus();
    try {
      textarea.setSelectionRange(cleanText.length, cleanText.length);
    } catch {
      // Ignore selection range errors on unsupported inputs
    }
    textarea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  // mode === 'send': wait for React state commit so Send button is enabled with the new draft
  window.requestAnimationFrame(() => {
    window.setTimeout(() => {
      const sendBtn = findComposerSendButton(textarea);
      if (sendBtn && !sendBtn.disabled) {
        sendBtn.click();
        return;
      }
      const form = textarea.closest('form');
      if (form) {
        form.requestSubmit();
        return;
      }
      textarea.focus();
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, 45);
  });
}

interface CharacterMatcher {
  signature: string;
  regex: RegExp | null;
  mcKey: string;
}

const EMPTY_CHAR_MATCHER: CharacterMatcher = Object.freeze({
  signature: '',
  regex: null,
  mcKey: '',
});

const MAX_STORY_HTML_CACHE = 48;
const storyHtmlCache = new Map<string, string>();

const SYSTEM_NOTICE_LINE_RE =
  /^(?:\*{1,2}|_{1,2})?(?:[\p{Extended_Pictographic}\uFE0F\s]*)?\[\s*(?:Thông\s*Báo(?:\s*Hệ\s*Thống)?|Hệ\s*Thống|SYSTEM|Cảnh\s*Báo|Nguy\s*Hiểm|Nhiệm\s*Vụ|Phần\s*Thưởng|Thành\s*Tựu|Thăng\s*Cấp|Kỹ\s*Năng|Trang\s*Bị|Vật\s*Phẩm|Thu\s*Hoạch|EIDOLON|KAIRO|EA\s*SPORTS|BẢNG\s*TRẠNG\s*THÁI|CHIẾN\s*ĐẤU|SỰ\s*KIỆN)\b/iu;

const HUD_BLOCK_HEADER_RE =
  /^\s*(?:#{1,4}\s*)?(?:\*{1,2}|_{1,2})?(?:(?:[\p{Extended_Pictographic}\uFE0F\u200D]+\s*)*)\[(?:THÁI\s*SƠ\s*LINH\s*GIỚI[^\]]*|EA\s*(?:SPORTS\s*)?FC\s*26[^\]]*|EIDOLON[^\]]*|KAIRO[^\]]*|KHỞI\s*ĐIỂM[^\]]*|CỬU\s*ÂM[^\]]*|SHOWBIZ[^\]]*|GIẢI\s*TRÍ[^\]]*|TU\s*TIÊN[^\]]*|REAL\s*WORLD[^\]]*|HOÀNG\s*THIÊN[^\]]*|MINH\s*KÍNH[^\]]*|TRÙNG\s*SÀO[^\]]*|TYCOON[^\]]*|KHÁC\s*BIỆT[^\]]*|VÕ\s*LÂM[^\]]*|GIANG\s*HỒ[^\]]*|[^\]]*(?:VRMMO\s*HUD|PLAYER\s+CAREER\s+HUD|HỒ\s+SƠ\s+(?:TÁC\s+GIẢ|NGHỆ\s+SĨ|NHÂN\s+VẬT|TU\s+SĨ|HIỆP\s+KHÁCH)|STATUS\s+HUD|BẢNG\s+(?:TRẠNG\s+THÁI|THÔNG\s+TIN|CHỈ\s+SỐ)(?:\s+&\s+HUD)?|THÔNG\s+TIN\s+NHÂN\s+VẬT|HUD))\s*\](?:\*{1,2}|_{1,2})?\s*$/iu;
const HUD_BODY_LINE_RE =
  /^\s*(?:[━─═]{3,}|(?:⛰️|🌐|⏳|💎|🏛️|🧘|💠|📍|📊|❤️|📜|⚔️|🥋|🎒|👥|🏟️|📅|⭐|⚡|🔥|👔|💰|🏠|🤝|🕒|🏆|🎯|📈|📉|💵|🎮|🛡️|📌|📋|🧬|💫|✨|✍️?|💬|👤|🏢|📝|📖|🏅|🎖️|🏷️?|🎭|🎬|🎤|🎵|🎶|📺|📷|📱|🏦|💳|🧧|📰|🗞️|🗡️|🩸|🧪|⚗️|🏮|🎐|🐉|👑|💍|🧾|💼|🎓|🧭|🗺️|🏯|⛩️|💡|🔮|🌌|⚽|🌿|🌟|🎲|🔒|⏰))/u;
const HUD_PLAIN_FIELD_RE =
  /^\s*(?:[-•▪▸]\s*)?(?:Cảnh\s*giới|Trạng\s*thái|Tứ\s*Căn\s*Cơ|Linh\s*căn|Đạo\s*thai|Thể\s*chất|Căn\s*cốt|Địa\s*vực|Khí\s*huyết|Linh\s*lực|Chỉ\s*số|Nhiệm\s*vụ|Công\s*pháp|Pháp\s*bảo|Túi\s*trữ\s*vật|Đồng\s*đạo|Đấu\s*Giá\s*Hội|Bế\s*quan|Linh\s*thạch|Bút\s*danh|Tác\s*phẩm|Thể\s*loại|Thu\s*nhập|Lượt\s*đọc|Đề\s*cử|Nguyệt\s*phiếu|Đặt\s*mua|Danh\s*tiếng|Độ\s*hot|Hâm\s*mộ|Lịch\s*trình|Dự\s*án|Công\s*ty|Nội\s*công|Kinh\s*mạch|Võ\s*học|Chiêu\s*thức|Môn\s*phái|Binh\s*khí|Tâm\s*pháp|Danh\s*vọng|Tài\s*sản|Số\s*dư|Cấp\s*bậc|Nghề\s*nghiệp|Thân\s*phận|Kỹ\s*năng|Trang\s*bị|Vị\s*trí|Thời\s*gian|Sức\s*khỏe|Tinh\s*thần|Thể\s*lực)\s*[:：]/i;
const HUD_DIVIDER_LINE_RE = /^\s*[━─═]{3,}\s*$/;

function isHudClusterLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (
    INNER_THOUGHT_HEADER_RE.test(line) ||
    PARALLEL_WORLD_HEADER_RE.test(line) ||
    /^\s*(?:\[\s*(?:Gợi\s*ý|Lựa\s*chọn)\b|<\/?(?:lk_choices|wave_mind|wave_parallel|parallel_world|inner_thought|lk_mind|lk_review|mvu_state|UpdateVariable)\b)/i.test(
      line,
    )
  ) {
    return false;
  }
  return (
    HUD_BLOCK_HEADER_RE.test(trimmed) ||
    HUD_BODY_LINE_RE.test(trimmed) ||
    HUD_PLAIN_FIELD_RE.test(trimmed)
  );
}

function buildCollapsedHudMeta(hudLines: string[]): {
  title: string;
  summary: string;
} {
  const nonDivider = hudLines
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0 && !HUD_DIVIDER_LINE_RE.test(ln));
  const joined = nonDivider.join('\n');
  const isXianxiaHud =
    /THÁI\s*SƠ\s*LINH\s*GIỚI|TU\s*TIÊN\s*VRMMO/i.test(joined) ||
    (/Cảnh\s*giới\s*[:：]/i.test(joined) &&
      /Linh\s*lực|Linh\s*thạch|Tứ\s*Căn\s*Cơ/i.test(joined));

  if (isXianxiaHud) {
    const realmMatch = /Cảnh\s*giới\s*[:：]\s*([^|\n]+)/i.exec(joined);
    const manaMatch = /Linh\s*lực\s*[:：]?\s*(\d+\s*\/\s*\d+)/i.exec(joined);
    const stonesMatch = /Linh\s*thạch\s*[:：]\s*([^|\n]+)/i.exec(joined);
    const summaryParts = [
      realmMatch ? realmMatch[1].trim() : '',
      manaMatch ? `Linh lực ${manaMatch[1].replace(/\s+/g, '')}` : '',
      stonesMatch ? stonesMatch[1].trim() : '',
    ].filter(Boolean);
    return {
      title: '⛰️ Bảng Trạng Thái & HUD Tu Tiên',
      summary: summaryParts.join(' · '),
    };
  }

  const headerLine = nonDivider.find((ln) => HUD_BLOCK_HEADER_RE.test(ln));
  const cleanHeader = headerLine
    ? headerLine
        .replace(/[*_]/g, '')
        .replace(/[\[\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '📊 Bảng Trạng Thái & HUD';

  const detailSnippets: string[] = [];
  for (const ln of nonDivider) {
    if (ln === headerLine) continue;
    const cleaned = ln
      .replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, '')
      .split('|')[0]
      .trim();
    if (!cleaned || cleaned.length < 3) continue;
    detailSnippets.push(cleaned);
    if (detailSnippets.length >= 2) break;
  }

  return {
    title: cleanHeader,
    summary: detailSnippets.join(' · '),
  };
}

const BOX_DRAWING_LINE_RE = /^\s*[╔╠╚║┌├└│═─]{2,}/;
const HORIZONTAL_RULE_RE = /^\s*(?:[-*_]{3,}|═{3,}|─{3,})\s*$/;
const UNORDERED_LIST_RE = /^\s*(?:[-*•▪▸])\s+(.+)$/;
const ORDERED_LIST_RE = /^\s*(\d{1,3})[.)]\s+(.+)$/;
const HEADING_RE = /^\s*(#{1,4})\s+(.+)$/;

const STAT_BRACKET_SKIP_RE =
  /^[+-]?\s*\d[\d.,]*%?\s*(?:HP|MP|SP|EXP|XP|DMG|Máu|Mana|sát\s*thương|Vàng|Bạc|Đồng|Xu)\b/i;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildCharacterMatcher(
  knownCharacterKeys: Set<string> | undefined,
  mcNameKey: string | undefined,
): CharacterMatcher {
  if (!knownCharacterKeys || knownCharacterKeys.size === 0) {
    return EMPTY_CHAR_MATCHER;
  }
  const normalizedNames: string[] = [];
  knownCharacterKeys.forEach((raw) => {
    const cleaned = String(raw || '').trim();
    if (cleaned.length >= 2) {
      normalizedNames.push(cleaned);
    }
  });
  if (normalizedNames.length === 0) {
    return EMPTY_CHAR_MATCHER;
  }
  normalizedNames.sort((a, b) => b.length - a.length);
  const capped = normalizedNames.slice(0, 72);
  const mcKey = (mcNameKey || '').trim().toLocaleLowerCase();
  const signature = `${mcKey}|${capped.join('\u0002')}`;
  try {
    const pattern = capped.map(escapeRegExp).join('|');
    const regex = new RegExp(
      `(^|[^\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`,
      'giu',
    );
    return { signature, regex, mcKey };
  } catch {
    return EMPTY_CHAR_MATCHER;
  }
}

function transformTextNodes(
  html: string,
  fn: (text: string) => string,
  skipTags?: ReadonlySet<string>,
): string {
  const parts = html.split(/(<[^>]+>)/g);
  let skipDepth = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (part.charCodeAt(0) === 60 && part.charCodeAt(part.length - 1) === 62) {
      if (skipTags) {
        const isClosing = part.charCodeAt(1) === 47;
        const tagMatch = /^<\/?([a-z0-9]+)/i.exec(part);
        if (tagMatch && skipTags.has(tagMatch[1].toLowerCase())) {
          if (isClosing) {
            skipDepth = Math.max(0, skipDepth - 1);
          } else if (!part.endsWith('/>')) {
            skipDepth += 1;
          }
        }
      }
      continue;
    }
    if (skipDepth === 0) {
      parts[i] = fn(part);
    }
  }
  return parts.join('');
}

function getBracketAccentClass(innerText: string): string {
  if (
    /(?:Thông\s*Báo|Hệ\s*Thống|SYSTEM|EIDOLON|KAIRO|EA\s*SPORTS|BẢNG\s*TRẠNG\s*THÁI)/i.test(
      innerText,
    )
  ) {
    return 'font-semibold text-sky-300';
  }
  if (/(?:Cảnh\s*Báo|Nguy\s*Hiểm|Trừng\s*Phạt|Tử\s*Vong|Trúng\s*Độc)/i.test(innerText)) {
    return 'font-semibold text-rose-300';
  }
  if (
    /(?:Thần\s*Thoại|Bất\s*Hủ|Thần\s*Khí|Cổ\s*Thần|Chí\s*Tôn|Tuyệt\s*Thế|Mythic|Divine)/i.test(
      innerText,
    )
  ) {
    return 'font-semibold text-rose-300';
  }
  if (/(?:Huyền\s*Thoại|Truyền\s*Thuyết|Legendary|SSR|UR)/i.test(innerText)) {
    return 'font-semibold text-amber-300';
  }
  if (/(?:Sử\s*Thi|Cổ\s*Đại|Epic|\bSR\b)/i.test(innerText)) {
    return 'font-semibold text-violet-300';
  }
  if (/(?:Quý\s*Hiếm|Hiếm|Rare)/i.test(innerText)) {
    return 'font-semibold text-sky-300';
  }
  if (/(?:Tinh\s*Xảo|Cao\s*Cấp|Uncommon)/i.test(innerText)) {
    return 'font-semibold text-emerald-300';
  }
  if (/(?:Phổ\s*Thông|Thường|Common)/i.test(innerText)) {
    return 'font-medium text-slate-300';
  }
  if (/(?:Nhiệm\s*Vụ|Phần\s*Thưởng|Thành\s*Tựu|Thăng\s*Cấp)/i.test(innerText)) {
    return 'font-semibold text-amber-300';
  }
  return 'font-medium text-amber-200/95';
}

function getSystemBoxTone(firstLine: string): {
  boxClass: string;
  headerClass: string;
} {
  if (/(?:Cảnh\s*Báo|Nguy\s*Hiểm|Chiến\s*Đấu|Trừng\s*Phạt|Sát\s*Thương)/i.test(firstLine)) {
    return {
      boxClass:
        'my-3.5 rounded-xl border border-rose-400/35 bg-rose-950/35 px-3.5 py-2.5 text-[14px] leading-relaxed text-rose-100',
      headerClass: 'font-semibold text-rose-300',
    };
  }
  if (
    /(?:Phần\s*Thưởng|Nhiệm\s*Vụ|Thành\s*Tựu|Thăng\s*Cấp|Trang\s*Bị|Vật\s*Phẩm|Thu\s*Hoạch)/i.test(
      firstLine,
    )
  ) {
    return {
      boxClass:
        'my-3.5 rounded-xl border border-amber-400/35 bg-amber-950/30 px-3.5 py-2.5 text-[14px] leading-relaxed text-amber-100',
      headerClass: 'font-semibold text-amber-300',
    };
  }
  if (/(?:Kỹ\s*Năng|Hiệu\s*Ứng|Chúc\s*Phúc)/i.test(firstLine)) {
    return {
      boxClass:
        'my-3.5 rounded-xl border border-emerald-400/30 bg-emerald-950/30 px-3.5 py-2.5 text-[14px] leading-relaxed text-emerald-100',
      headerClass: 'font-semibold text-emerald-300',
    };
  }
  return {
    boxClass:
      'my-3.5 rounded-xl border border-sky-400/30 bg-[#0d1c33]/90 px-3.5 py-2.5 text-[14px] leading-relaxed text-sky-100',
    headerClass: 'font-semibold text-sky-300',
  };
}

function formatInlineHtml(
  rawLine: string,
  charMatcher: CharacterMatcher,
  searchRegex: RegExp | null,
): string {
  // 1. Escape all raw HTML first so untrusted text can never inject tags or attributes
  let html = escapeHtml(rawLine);

  // 1b. Render safe Kính Giới inline ruby annotations (<lk_ruby rt="chú âm">chữ gốc</lk_ruby>)
  if (html.includes('&lt;lk_ruby')) {
    html = html
      .replace(
        /&lt;lk_ruby\b(?:(?!&gt;).)*?\brt=(?:&quot;((?:(?!&quot;).)*?)&quot;|&#39;((?:(?!&#39;).)*?)&#39;|([^\s&]+))(?:(?!&gt;).)*?&gt;([\s\S]*?)&lt;\/lk_ruby\s*&gt;/gi,
        (
          _m,
          rtDq: string | undefined,
          rtSq: string | undefined,
          rtBare: string | undefined,
          baseText: string,
        ) => {
          const rt = (rtDq ?? rtSq ?? rtBare ?? '').trim();
          const base = (baseText || '').trim();
          if (!base) return '';
          if (!rt) return base;
          return `<ruby class="mx-[1px] align-baseline text-slate-100">${base}<rp class="sr-only"> (</rp><rt class="px-0.5 text-[10px] font-normal leading-none tracking-tight text-sky-300/90 select-none">${rt}</rt><rp class="sr-only">)</rp></ruby>`;
        },
      )
      .replace(/&lt;\/?lk_ruby\b(?:(?!&gt;).)*?&gt;/gi, '');
  }

  // 2. Inline code (`...`)
  if (html.includes('`')) {
    html = html.replace(
      /`([^`\n]{1,180})`/g,
      '<code class="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[0.88em] text-sky-200">$1</code>',
    );
  }

  // 3. Markdown emphasis (bold+italic, bold, strikethrough, italic)
  if (html.includes('*') || html.includes('~') || html.includes('_')) {
    html = transformTextNodes(
      html,
      (txt) => {
        let out = txt;
        out = out.replace(
          /\*\*\*([^*\n]+?)\*\*\*/g,
          '<strong class="font-semibold text-slate-50"><em class="italic">$1</em></strong>',
        );
        out = out.replace(
          /\*\*([^*\n]+?)\*\*/g,
          '<strong class="font-semibold text-slate-50">$1</strong>',
        );
        out = out.replace(
          /~~([^~\n]+?)~~/g,
          '<s class="text-slate-400 line-through">$1</s>',
        );
        out = out.replace(
          /(^|[\s(\[—–\-:"“「&;])\*([^*\n]+?)\*(?=$|[\s)\].,;:!?"”」—–\-])/g,
          '$1<em class="italic text-slate-300/95">$2</em>',
        );
        out = out.replace(
          /(^|[\s(\[])_([^_\n]+?)_(?=$|[\s)\].,;:!?])/g,
          '$1<em class="italic text-slate-300/95">$2</em>',
        );
        return out;
      },
      SKIP_CODE_TAGS,
    );
  }

  // 4. RPG item/system/rarity brackets (【...】 and [...])
  if (html.includes('[') || html.includes('【')) {
    html = transformTextNodes(
      html,
      (txt) => {
        let out = txt.replace(/【([^】\n]{1,64})】/g, (_m, inner: string) => {
          const cls = getBracketAccentClass(inner);
          return `<span class="${cls}">【${inner}】</span>`;
        });
        out = out.replace(/\[([^\]\n]{2,64})\]/g, (full, inner: string) => {
          if (/^\d+$/.test(inner.trim()) || STAT_BRACKET_SKIP_RE.test(inner.trim())) {
            return full;
          }
          const cls = getBracketAccentClass(inner);
          return `<span class="${cls}">[${inner}]</span>`;
        });
        return out;
      },
      SKIP_CODE_TAGS,
    );
  }

  // 5. Damage, HP/MP, Buff/Stat deltas, EXP, Currency & OVR highlights
  html = transformTextNodes(
    html,
    (txt) => {
      let out = txt;
      // Negative HP / Armor / Reputation loss -> rose
      out = out.replace(
        /(^|[\s(\[|·,:])(-\s*\d[\d.,]*%?\s*(?:HP|Máu|Sinh\s*lực|Thể\s*lực|Giáp|Phòng\s*thủ|Độ\s*bền|Uy\s*tín|Hảo\s*cảm))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-rose-300">$2</span>',
      );
      // Damage numbers -> rose
      out = out.replace(
        /(^|[\s(\[|·,:])(\d[\d.,]*\s*(?:sát\s*thương(?:\s*(?:vật\s*lý|phép|chuẩn|chí\s*mạng|nguyên\s*tố|độc|lửa|băng|sét))?|DMG|damage))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-rose-300">$2</span>',
      );
      // Critical hit keywords -> rose bold
      out = out.replace(
        /(^|[^\p{L}\p{N}_])(CHÍ\s*MẠNG!?|CRIT(?:ICAL)?!?|ĐÒN\s*CHÍ\s*MẠNG)(?![\p{L}\p{N}_])/giu,
        '$1<span class="font-bold text-rose-400">$2</span>',
      );
      // MP / Mana / Energy -> sky
      out = out.replace(
        /(^|[\s(\[|·,:])([+-]?\s*\d[\d.,]*%?\s*(?:MP|Mana|Nội\s*lực|Linh\s*lực|Năng\s*lượng|SP))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-sky-300">$2</span>',
      );
      // Positive HP / Stats / Buffs -> emerald
      out = out.replace(
        /(^|[\s(\[|·,:])(\+\s*\d[\d.,]*%?\s*(?:HP|Máu|Sinh\s*lực|Thể\s*lực|Sát\s*thương(?:\s*(?:vật\s*lý|phép))?|Công\s*kích|Tấn\s*công|Phòng\s*thủ|Giáp|Tốc\s*đánh|Tốc\s*độ|Chí\s*mạng|Né\s*tránh|Chính\s*xác|Kháng\s*phép|Kháng\s*tất\s*cả|STR|AGI|INT|VIT|DEX|LUK|WIS|CON|OVR|Hảo\s*cảm|Thiện\s*cảm))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-emerald-300">$2</span>',
      );
      // EXP / Level up -> amber
      out = out.replace(
        /(^|[\s(\[|·,:])(\+?\s*\d[\d.,]*\s*(?:EXP|XP|Kinh\s*nghiệm))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-amber-200">$2</span>',
      );
      out = out.replace(
        /(^|[^\p{L}\p{N}_])(THĂNG\s*CẤP!?|LEVEL\s*UP!?)(?![\p{L}\p{N}_])/giu,
        '$1<span class="font-bold text-amber-300">$2</span>',
      );
      // Currency (Vàng / Bạc / Đồng)
      out = out.replace(
        /(^|[\s(\[|·,:])([+-]?\s*\d[\d.,]*\s*(?:Đồng\s*Vàng|Vàng|Gold|Kim\s*tệ))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-amber-300">$2</span>',
      );
      out = out.replace(
        /(^|[\s(\[|·,:])([+-]?\s*\d[\d.,]*\s*(?:Đồng\s*Bạc|Bạc|Silver|Ngân\s*tệ))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-slate-100">$2</span>',
      );
      out = out.replace(
        /(^|[\s(\[|·,:])([+-]?\s*\d[\d.,]*\s*(?:Đồng\s*lẻ|Xu|Copper|Coin))(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-orange-300">$2</span>',
      );
      // Football OVR indicator
      out = out.replace(
        /(^|[\s(\[|·,:])(OVR\s*[:：]?\s*\d{2,3}(?:\s*\([+-]\d+\))?)(?=$|[\s)\]|·,.;:!?])/giu,
        '$1<span class="font-semibold tabular-nums text-emerald-300">$2</span>',
      );
      return out;
    },
    SKIP_CODE_TAGS,
  );

  // 6. Dialogue quotes subtle clarity highlight
  if (html.includes('&quot;') || html.includes('“') || html.includes('「')) {
    html = transformTextNodes(
      html,
      (txt) =>
        txt
          .replace(
            /&quot;((?:(?!&quot;).){2,320})&quot;/g,
            '<span class="text-slate-50">&quot;$1&quot;</span>',
          )
          .replace(/“([^”]{2,320})”/g, '<span class="text-slate-50">“$1”</span>')
          .replace(/「([^」]{2,320})」/g, '<span class="text-slate-50">「$1」</span>'),
      SKIP_CODE_TAGS,
    );
  }

  // 7. Known clickable character names (handled via single delegated click listener)
  if (charMatcher.regex) {
    html = transformTextNodes(
      html,
      (txt) =>
        txt.replace(charMatcher.regex!, (_m, prefix: string, name: string) => {
          const isMc =
            Boolean(charMatcher.mcKey) &&
            name.toLocaleLowerCase() === charMatcher.mcKey;
          const cls = isMc
            ? 'inline cursor-pointer rounded px-0.5 font-medium text-amber-200 underline decoration-amber-400/35 decoration-dotted underline-offset-4 hover:bg-amber-400/15'
            : 'inline cursor-pointer rounded px-0.5 font-medium text-sky-200 underline decoration-sky-400/35 decoration-dotted underline-offset-4 hover:bg-sky-400/15';
          return `${prefix}<button type="button" data-ark-char="${name}" class="${cls}">${name}</button>`;
        }),
      SKIP_CODE_AND_BUTTON_TAGS,
    );
  }

  // 8. Search query highlight
  if (searchRegex) {
    html = transformTextNodes(
      html,
      (txt) =>
        txt.replace(
          searchRegex,
          '<mark class="rounded bg-amber-400/30 px-0.5 text-amber-100">$1</mark>',
        ),
      SKIP_CODE_TAGS,
    );
  }

  return html;
}

const FATE_UI_OPEN_LINE_RE = /^<fate_ui\b[^>]*>$/i;
const FATE_UI_CLOSE_LINE_RE = /^<\/fate_ui\s*>$/i;
const TRIPLE_COLON_OPEN_LINE_RE = /^:::([a-zA-Z0-9_-]+)$/;
const TRIPLE_COLON_CLOSE_LINE_RE = /^:::\s*$/;
const FATE_UI_META_BRACKET_RE =
  /^\[([^\]|\r\n]{1,32})\|([^\]\r\n]{1,180})\]$/;

function getFateUiCardTheme(
  rawType: string,
  bodyLines: string[],
): {
  icon: string;
  label: string;
  cardClass: string;
  headerClass: string;
} {
  let t = (rawType || 'fate_ui').trim().toLowerCase();
  if (t === 'fate_ui' || t === 'card') {
    const sample = bodyLines.slice(0, 4).join('\n');
    if (/\*\*Bánh Rán:\*\*/i.test(sample)) t = 'zhagao';
    else if (/\*\*Thang Viên:\*\*/i.test(sample)) t = 'thangyuan';
  }

  switch (t) {
    case 'zhagao':
    case 'cao':
    case 'banh_ran':
      return {
        icon: '🥐',
        label: 'Trợ lý Bánh Rán',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-amber-400/22 border-l-4 border-l-amber-400 bg-[#151726]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/15 bg-amber-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-amber-300',
      };
    case 'thangyuan':
    case 'tangyuan':
    case 'thang':
    case 'thang_vien':
      return {
        icon: '🍡',
        label: 'Trợ lý Thang Viên',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-violet-400/22 border-l-4 border-l-violet-400 bg-[#141528]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-violet-400/15 bg-violet-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-violet-300',
      };
    case 'dashboard':
    case 'stats':
    case 'analytics':
    case 'backend':
    case 'hau_dai':
      return {
        icon: '📊',
        label: 'Hậu Đài & Thông Số',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-teal-400/22 border-l-4 border-l-teal-400 bg-[#0d1927]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-teal-400/15 bg-teal-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-teal-300',
      };
    case 'wechat':
    case 'bank':
      return {
        icon: t === 'bank' ? '🏦' : '💬',
        label: t === 'bank' ? 'Biến Động Tài Khoản' : 'WeChat',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-emerald-400/22 border-l-4 border-l-emerald-400 bg-[#0c1b20]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-emerald-400/15 bg-emerald-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-emerald-300',
      };
    case 'notification':
    case 'system':
    case 'alert':
    case 'notice':
    case 'contract':
    case 'document':
      return {
        icon: t === 'contract' || t === 'document' ? '📜' : '🔔',
        label:
          t === 'contract'
            ? 'Hợp Đồng & Cam Kết'
            : t === 'document'
              ? 'Văn Bản Hệ Thống'
              : 'Thông Báo Hệ Thống',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-amber-400/22 border-l-4 border-l-amber-400 bg-[#161724]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/15 bg-amber-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-amber-300',
      };
    case 'weibo':
    case 'trending':
    case 'breaking':
      return {
        icon: t === 'breaking' ? '🚨' : '🔥',
        label:
          t === 'breaking'
            ? 'TIN KHẨN'
            : t === 'trending'
              ? 'Bảng Hot Search'
              : 'Weibo · Tin Nóng',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-orange-400/24 border-l-4 border-l-orange-400 bg-[#191522]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-orange-400/15 bg-orange-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-orange-300',
      };
    case 'forum':
    case 'lkn':
    case 'long_khong':
      return {
        icon: '🗣️',
        label: 'Diễn Đàn Độc Giả',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-cyan-400/22 border-l-4 border-l-cyan-400 bg-[#0d1927]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-cyan-400/15 bg-cyan-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-cyan-300',
      };
    case 'qq':
    case 'sms':
    case 'call':
    case 'email':
      return {
        icon: '📱',
        label: 'Tin Nhắn & Liên Lạc',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-sky-400/22 border-l-4 border-l-sky-400 bg-[#0d1728]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 bg-sky-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-sky-300',
      };
    default:
      return {
        icon: '✨',
        label:
          t && t !== 'fate_ui' && t !== 'card'
            ? t.toUpperCase()
            : 'Khung Giao Diện',
        cardClass:
          'my-3.5 overflow-hidden rounded-xl border border-teal-400/22 border-l-4 border-l-teal-400 bg-[#0e1828]/92 shadow-sm',
        headerClass:
          'flex flex-wrap items-center justify-between gap-2 border-b border-teal-400/15 bg-teal-500/[0.07] px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-teal-300',
      };
  }
}

function normalizeFateUiLineBoundaries(input: string): string {
  let out = input;
  if (/<\/?fate_ui\b/i.test(out)) {
    out = out
      .replace(/(<fate_ui\b[^>]*>)/gi, '\n$1\n')
      .replace(/(<\/fate_ui\s*>)/gi, '\n$1\n');
  }
  if (out.includes(':::')) {
    out = out
      .replace(/([^\n])[ \t]*(:::[a-zA-Z0-9_-]+)/g, '$1\n$2')
      .replace(/^([ \t]*:::[a-zA-Z0-9_-]+)[ \t]+(.+)$/gm, '$1\n$2')
      .replace(/^(.+?)[ \t]*:::[ \t]*$/gm, (_m, before: string) =>
        before.trim() ? `${before}\n:::` : ':::',
      );
  }
  return out;
}

export function compileStoryTextToHtml(
  rawText: string,
  options: {
    showRawTags?: boolean;
    highlightQuery?: string;
    charMatcher?: CharacterMatcher;
    emptyPlaceholder?: string;
    useCache?: boolean;
  } = {},
): string {
  const showRawTags = Boolean(options.showRawTags);
  const rawAuditStripped = stripHiddenSceneAuditTags(rawText || '');
  const useCache = options.useCache !== false;
  const text = showRawTags
    ? rawAuditStripped
    : sanitizeFateUiSpeakerTokens(stripTechnicalAiTags(rawAuditStripped), {
        isStreaming: !useCache,
      });
  const query = (options.highlightQuery || '').trim();
  const charMatcher = options.charMatcher || EMPTY_CHAR_MATCHER;
  const emptyPlaceholder = options.emptyPlaceholder || '';

  if (!text.trim()) {
    return emptyPlaceholder
      ? `<p class="text-sm text-slate-400">${escapeHtml(emptyPlaceholder)}</p>`
      : '';
  }

  const cacheKey = useCache
    ? `${showRawTags ? 'R' : 'P'}\u0001${query}\u0001${charMatcher.signature}\u0001${text}`
    : '';
  if (useCache) {
    const cached = storyHtmlCache.get(cacheKey);
    if (cached !== undefined) {
      storyHtmlCache.delete(cacheKey);
      storyHtmlCache.set(cacheKey, cached);
      return cached;
    }
  }

  const searchRegex =
    query.length >= 2 ? new RegExp(`(${escapeRegExp(query)})`, 'giu') : null;

  let compiled = '';
  if (showRawTags) {
    let escaped = escapeHtml(text);
    if (searchRegex) {
      escaped = escaped.replace(
        searchRegex,
        '<mark class="rounded bg-amber-400/30 px-0.5 text-amber-100">$1</mark>',
      );
    }
    compiled = `<pre class="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-[12.5px] leading-relaxed text-slate-300">${escaped}</pre>`;
  } else {
    // Strip hidden Kính Giới HTML comments (<!--lk_beat:...-->, <!--lk_wc:...-->) & <lk_review> blocks
    const cleanedKinhGioiText =
      text.includes('<!--') || /<lk_review\b/i.test(text)
        ? text
            .replace(/<!--\s*lk_[\s\S]*?-->/gi, '')
            .replace(/<lk_review\b[^>]*>[\s\S]*?<\/lk_review\s*>/gi, '')
            .replace(/<lk_review\b[^>]*>[\s\S]*$/gi, '')
        : text;

    const normalizedForBlocks = normalizeFateUiLineBoundaries(
      /<(?:\/?(?:wave_mind|inner_thought|lk_mind))\b/i.test(cleanedKinhGioiText)
        ? cleanedKinhGioiText
            .replace(/(<(?:wave_mind|inner_thought|lk_mind)\b[^>]*>)/gi, '\n$1\n')
            .replace(/(<\/(?:wave_mind|inner_thought|lk_mind)\s*>)/gi, '\n$1\n')
        : cleanedKinhGioiText,
    );
    const renderInlineMindHtml = (
      bodyLines: string[],
      characterName?: string,
    ): string => {
      const cleanedLines = bodyLines.map((l) => l.trim()).filter(Boolean);
      if (cleanedLines.length === 0) return '';
      const hasSearchMatch = Boolean(
        searchRegex &&
          cleanedLines.some((ml) => {
            searchRegex.lastIndex = 0;
            return searchRegex.test(ml);
          }),
      );
      const innerBody = cleanedLines
        .map(
          (ml) =>
            `<p class="mb-2 last:mb-0">${formatInlineHtml(ml, charMatcher, searchRegex)}</p>`,
        )
        .join('');
      const cleanChar = (characterName || '').trim();
      const titleHtml = cleanChar
        ? `<span class="min-w-0 truncate">💗 Tiếng lòng · <span class="text-rose-100">${escapeHtml(cleanChar)}</span></span>`
        : '<span>💗 Tiếng lòng</span>';
      return `<details class="my-3.5 overflow-hidden rounded-xl border border-rose-400/25 bg-[#14172a]/90"${hasSearchMatch ? ' open' : ''}><summary class="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-rose-200 select-none hover:bg-white/[0.04] [&::-webkit-details-marker]:hidden">${titleHtml}<span class="shrink-0 text-[11px] font-normal text-slate-400">Chạm để mở / thu gọn</span></summary><div class="border-t border-white/[0.07] px-3.5 py-2.5 text-[14.5px] leading-relaxed text-slate-200/95">${innerBody}</div></details>`;
    };

    const renderCollapsibleHudHtml = (rawHudLines: string[]): string => {
      const cleanedLines = rawHudLines
        .map((ln) => ln.trimEnd())
        .filter((ln) => ln.trim().length > 0);
      if (cleanedLines.length === 0) return '';
      const { title, summary } = buildCollapsedHudMeta(cleanedLines);
      const hasSearchMatch = Boolean(
        searchRegex &&
          cleanedLines.some((ln) => {
            searchRegex.lastIndex = 0;
            return searchRegex.test(ln);
          }),
      );
      const bodyHtml = cleanedLines
        .filter((ln) => !HUD_DIVIDER_LINE_RE.test(ln.trim()))
        .map((ln) => {
          const isHeader = HUD_BLOCK_HEADER_RE.test(ln.trim());
          const formatted = formatInlineHtml(ln.trim(), charMatcher, searchRegex);
          if (isHeader) {
            return `<div class="mb-1 border-b border-emerald-400/15 pb-1 text-[12px] font-bold tracking-wide text-emerald-300 sm:text-[13px]">${formatted}</div>`;
          }
          return `<div class="leading-[1.65] text-slate-200/95">${formatted}</div>`;
        })
        .join('');
      const summaryHtml = summary
        ? `<span class="text-[11px] font-normal text-slate-300/85 tabular-nums"> · ${escapeHtml(summary)}</span>`
        : '';
      return `<details class="my-3.5 overflow-hidden rounded-xl border border-emerald-400/20 bg-[#0d1626]/85 shadow-sm"${hasSearchMatch ? ' open' : ''}><summary class="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs select-none hover:bg-white/[0.04] [&::-webkit-details-marker]:hidden"><div class="min-w-0 flex-1 truncate"><span class="font-semibold text-emerald-300">${escapeHtml(title)}</span>${summaryHtml}</div><span class="shrink-0 text-[10.5px] font-normal text-slate-400">[Chạm để mở / thu gọn]</span></summary><div class="space-y-1 border-t border-emerald-400/15 bg-[#0a111f]/75 px-3 py-2.5 text-[12.5px] leading-[1.65] text-slate-200 tabular-nums sm:px-3.5 sm:text-[13.5px]">${bodyHtml}</div></details>`;
    };

    const renderFateUiCardHtml = (
      containerType: string,
      rawCardLines: string[],
    ): string => {
      const theme = getFateUiCardTheme(containerType, rawCardLines);
      let headerSubtitle = '';
      const extraMetaPairs: Array<{ k: string; v: string }> = [];
      const contentLines: string[] = [];

      for (const ln of rawCardLines) {
        const lt = ln.trim();
        if (
          FATE_UI_OPEN_LINE_RE.test(lt) ||
          FATE_UI_CLOSE_LINE_RE.test(lt) ||
          TRIPLE_COLON_CLOSE_LINE_RE.test(lt) ||
          TRIPLE_COLON_OPEN_LINE_RE.test(lt)
        ) {
          continue;
        }
        const metaMatch = FATE_UI_META_BRACKET_RE.exec(lt);
        if (metaMatch) {
          const mk = metaMatch[1].trim();
          const mv = metaMatch[2].trim();
          if (
            !headerSubtitle &&
            /^(?:tiêu\s*đề|title|tên|name|thời\s*gian|time|ngày|date|người\s*gửi|sender|nhóm|group)$/i.test(
              mk,
            )
          ) {
            headerSubtitle = mv;
          } else {
            extraMetaPairs.push({ k: mk, v: mv });
          }
          continue;
        }
        contentLines.push(ln);
      }

      const bodyHtml = compileLinesToHtml(contentLines, false);
      const metaStripHtml =
        extraMetaPairs.length > 0
          ? `<div class="flex flex-wrap gap-x-3.5 gap-y-1 border-b border-white/[0.06] bg-white/[0.02] px-3.5 py-1.5 text-[11.5px] text-slate-300">${extraMetaPairs
              .map(
                ({ k, v }) =>
                  `<span><span class="text-slate-400">${escapeHtml(k)}: </span><span class="font-medium text-slate-100">${formatInlineHtml(v, charMatcher, searchRegex)}</span></span>`,
              )
              .join('')}</div>`
          : '';
      const subtitleHtml = headerSubtitle
        ? `<span class="truncate text-[11.5px] font-medium text-slate-200/90">${formatInlineHtml(headerSubtitle, charMatcher, searchRegex)}</span>`
        : '';

      const effectiveBodyHtml =
        bodyHtml ||
        (extraMetaPairs.length > 0
          ? ''
          : '<p class="text-xs italic text-slate-400">Đang nhận nội dung...</p>');

      return `<div class="${theme.cardClass}"><div class="${theme.headerClass}"><div class="flex min-w-0 items-center gap-1.5"><span>${theme.icon}</span><span>${escapeHtml(theme.label)}</span></div>${subtitleHtml}</div>${metaStripHtml}${effectiveBodyHtml ? `<div class="space-y-1.5 px-3.5 py-2.5 text-[14px] leading-[1.7] text-slate-200/95">${effectiveBodyHtml}</div>` : ''}</div>`;
    };

    const renderFateUiWrapperLines = (fateLines: string[]): string => {
      const subChunks: string[] = [];
      let orphanLines: string[] = [];
      let idx = 0;

      const flushOrphan = () => {
        const meaningful = orphanLines.some((l) => l.trim().length > 0);
        if (meaningful) {
          subChunks.push(renderFateUiCardHtml('fate_ui', orphanLines));
        }
        orphanLines = [];
      };

      while (idx < fateLines.length) {
        const lt = fateLines[idx].trim();
        const openSubMatch = TRIPLE_COLON_OPEN_LINE_RE.exec(lt);
        if (openSubMatch) {
          flushOrphan();
          const subType = openSubMatch[1];
          const subLines: string[] = [];
          idx += 1;
          while (idx < fateLines.length) {
            const subTrimmed = fateLines[idx].trim();
            if (TRIPLE_COLON_CLOSE_LINE_RE.test(subTrimmed)) {
              idx += 1;
              break;
            }
            if (TRIPLE_COLON_OPEN_LINE_RE.test(subTrimmed)) {
              break;
            }
            subLines.push(fateLines[idx]);
            idx += 1;
          }
          subChunks.push(renderFateUiCardHtml(subType, subLines));
          continue;
        }
        if (TRIPLE_COLON_CLOSE_LINE_RE.test(lt)) {
          idx += 1;
          continue;
        }
        orphanLines.push(fateLines[idx]);
        idx += 1;
      }
      flushOrphan();
      if (subChunks.length === 0) {
        return renderFateUiCardHtml('fate_ui', fateLines);
      }
      return subChunks.join('');
    };

    const compileLinesToHtml = (
      lines: string[],
      allowFateUiCards: boolean,
    ): string => {
      const chunks: string[] = [];
      let i = 0;

      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed) {
          i += 1;
          continue;
        }

        // <fate_ui>...</fate_ui> block (including unclosed while streaming)
        if (allowFateUiCards && FATE_UI_OPEN_LINE_RE.test(trimmed)) {
          const fateLines: string[] = [];
          i += 1;
          while (
            i < lines.length &&
            !FATE_UI_CLOSE_LINE_RE.test(lines[i].trim())
          ) {
            if (STRICT_NON_DIVIDER_BOUNDARY_RE.test(lines[i])) {
              break;
            }
            fateLines.push(lines[i]);
            i += 1;
          }
          if (i < lines.length && FATE_UI_CLOSE_LINE_RE.test(lines[i].trim())) {
            i += 1;
          }
          chunks.push(renderFateUiWrapperLines(fateLines));
          continue;
        }

        // Standalone :::type ... ::: container block (e.g. :::dashboard, :::zhagao, :::thangyuan)
        const containerMatch = allowFateUiCards
          ? TRIPLE_COLON_OPEN_LINE_RE.exec(trimmed)
          : null;
        if (containerMatch) {
          const containerType = containerMatch[1];
          const cardLines: string[] = [];
          i += 1;
          while (i < lines.length) {
            const nextTrimmed = lines[i].trim();
            if (TRIPLE_COLON_CLOSE_LINE_RE.test(nextTrimmed)) {
              i += 1;
              break;
            }
            if (
              FATE_UI_CLOSE_LINE_RE.test(nextTrimmed) ||
              FATE_UI_OPEN_LINE_RE.test(nextTrimmed) ||
              TRIPLE_COLON_OPEN_LINE_RE.test(nextTrimmed) ||
              STRICT_NON_DIVIDER_BOUNDARY_RE.test(lines[i])
            ) {
              break;
            }
            cardLines.push(lines[i]);
            i += 1;
          }
          chunks.push(renderFateUiCardHtml(containerType, cardLines));
          continue;
        }

        // Stray closing </fate_ui> or ::: markers
        if (
          FATE_UI_CLOSE_LINE_RE.test(trimmed) ||
          TRIPLE_COLON_CLOSE_LINE_RE.test(trimmed)
        ) {
          i += 1;
          continue;
        }

        // Inline Tiếng lòng XML block (<wave_mind>, <inner_thought>, or Kính Giới <lk_mind character="...">)
        const openMindMatch = /^<(?:wave_mind|inner_thought|lk_mind)\b([^>]*)>$/i.exec(
          trimmed,
        );
        if (openMindMatch) {
          const attrs = openMindMatch[1] || '';
          const charAttrMatch =
            /\b(?:character|char|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/i.exec(
              attrs,
            );
          const characterName = (
            charAttrMatch?.[1] ||
            charAttrMatch?.[2] ||
            charAttrMatch?.[3] ||
            ''
          ).trim();
          const mindLines: string[] = [];
          i += 1;
          while (
            i < lines.length &&
            !/^<\/(?:wave_mind|inner_thought|lk_mind)\s*>$/i.test(lines[i].trim())
          ) {
            mindLines.push(lines[i]);
            i += 1;
          }
          if (i < lines.length) i += 1;
          const mindHtml = renderInlineMindHtml(mindLines, characterName);
          if (mindHtml) chunks.push(mindHtml);
          continue;
        }
        if (/^<\/(?:wave_mind|inner_thought|lk_mind)\s*>$/i.test(trimmed)) {
          i += 1;
          continue;
        }

        // Inline bracketed [Tiếng lòng] block placed right inside the narrative
        const inlineMindHeaderMatch = INNER_THOUGHT_HEADER_RE.exec(line);
        if (inlineMindHeaderMatch) {
          const mindLines: string[] = [];
          const restOnHeader = (inlineMindHeaderMatch[1] || '').trim();
          if (restOnHeader) mindLines.push(restOnHeader);
          i += 1;
          // Skip at most one blank line right below header if body starts on next line
          if (mindLines.length === 0 && i < lines.length && !lines[i].trim()) {
            i += 1;
          }
          while (i < lines.length) {
            const nextTrimmed = lines[i].trim();
            if (!nextTrimmed) {
              if (mindLines.length > 0) break;
              i += 1;
              continue;
            }
            if (
              HUD_OR_BLOCK_BOUNDARY_RE.test(lines[i]) ||
              INNER_THOUGHT_HEADER_RE.test(lines[i]) ||
              PARALLEL_WORLD_HEADER_RE.test(lines[i]) ||
              HEADING_RE.test(lines[i]) ||
              HORIZONTAL_RULE_RE.test(nextTrimmed)
            ) {
              break;
            }
            mindLines.push(lines[i]);
            i += 1;
          }
          const mindHtml = renderInlineMindHtml(mindLines);
          if (mindHtml) chunks.push(mindHtml);
          continue;
        }

        // Fenced code / RPG stat block
        if (trimmed.startsWith('```')) {
          const codeLines: string[] = [];
          i += 1;
          while (i < lines.length && !lines[i].trim().startsWith('```')) {
            codeLines.push(lines[i]);
            i += 1;
          }
          if (i < lines.length) i += 1;
          const nonEmptyCodeLines = codeLines.filter((cl) => cl.trim().length > 0);
          const hudRatio =
            nonEmptyCodeLines.length > 0
              ? nonEmptyCodeLines.filter((cl) => isHudClusterLine(cl)).length /
                nonEmptyCodeLines.length
              : 0;
          if (
            nonEmptyCodeLines.length >= 3 &&
            (HUD_BLOCK_HEADER_RE.test(nonEmptyCodeLines[0].trim()) || hudRatio >= 0.65)
          ) {
            chunks.push(renderCollapsibleHudHtml(codeLines));
          } else {
            chunks.push(
              `<pre class="my-3 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0b1220] p-3 font-mono text-[12.5px] leading-relaxed text-slate-200 whitespace-pre-wrap break-words">${escapeHtml(codeLines.join('\n'))}</pre>`,
            );
          }
          continue;
        }

        // Horizontal rule
        if (HORIZONTAL_RULE_RE.test(trimmed)) {
          chunks.push('<hr class="my-4 border-0 border-t border-white/[0.10]" />');
          i += 1;
          continue;
        }

        // Blockquote / System notification box (> ...)
        if (/^\s*>/.test(line)) {
          const quoteLines: string[] = [];
          while (i < lines.length && /^\s*>/.test(lines[i])) {
            quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
            i += 1;
          }
          const firstNonEmpty = quoteLines.find((l) => l.trim().length > 0) || '';
          if (SYSTEM_NOTICE_LINE_RE.test(firstNonEmpty.trim())) {
            const { boxClass, headerClass } = getSystemBoxTone(firstNonEmpty);
            let headerStyled = false;
            const bodyHtml = quoteLines
              .map((ql) => {
                const qt = ql.trim();
                if (!qt) return '<div class="h-1.5"></div>';
                const formatted = formatInlineHtml(ql, charMatcher, searchRegex);
                if (!headerStyled) {
                  headerStyled = true;
                  return `<div class="${headerClass} mb-1">${formatted}</div>`;
                }
                return `<div class="leading-relaxed">${formatted}</div>`;
              })
              .join('');
            chunks.push(`<div class="${boxClass}">${bodyHtml}</div>`);
          } else {
            const bodyHtml = quoteLines
              .map((ql) => {
                if (!ql.trim()) return '<div class="h-1.5"></div>';
                return `<div>${formatInlineHtml(ql, charMatcher, searchRegex)}</div>`;
              })
              .join('');
            chunks.push(
              `<blockquote class="my-3 rounded-r-xl border-l-2 border-sky-400/45 bg-white/[0.03] py-2 pr-3 pl-3.5 text-slate-300 italic">${bodyHtml}</blockquote>`,
            );
          }
          continue;
        }

        // Multi-line HUD status block (e.g. ⛰️ [THÁI SƠ LINH GIỚI · TU TIÊN VRMMO HUD]) -> collapsible closed by default
        const looksLikeHudHeader = HUD_BLOCK_HEADER_RE.test(trimmed);
        let looksLikeUnheadedHud = false;
        if (!looksLikeHudHeader && HUD_BODY_LINE_RE.test(trimmed) && !HUD_DIVIDER_LINE_RE.test(trimmed)) {
          let nonDividerBodyHits = 1;
          let lookahead = i + 1;
          while (lookahead < lines.length && lookahead <= i + 6) {
            const lt = lines[lookahead].trim();
            if (!lt || HUD_DIVIDER_LINE_RE.test(lt)) {
              lookahead += 1;
              continue;
            }
            if (isHudClusterLine(lines[lookahead])) {
              nonDividerBodyHits += 1;
              lookahead += 1;
              if (nonDividerBodyHits >= 3) {
                looksLikeUnheadedHud = true;
                break;
              }
            } else {
              break;
            }
          }
        }

        if (looksLikeHudHeader || looksLikeUnheadedHud) {
          const hudLines: string[] = [lines[i]];
          let j = i + 1;
          while (j < lines.length) {
            const nextLine = lines[j];
            const nextTrimmed = nextLine.trim();
            if (!nextTrimmed) {
              let probe = j + 1;
              while (probe < lines.length && !lines[probe].trim()) probe += 1;
              if (probe < lines.length && isHudClusterLine(lines[probe])) {
                j += 1;
                continue;
              }
              break;
            }
            if (isHudClusterLine(nextLine)) {
              hudLines.push(nextLine);
              j += 1;
              continue;
            }
            break;
          }
          const meaningfulHudLines = hudLines.filter(
            (ln) => ln.trim().length > 0 && !HUD_DIVIDER_LINE_RE.test(ln.trim()),
          );
          if (meaningfulHudLines.length >= 2) {
            chunks.push(renderCollapsibleHudHtml(hudLines));
            i = j;
            continue;
          }
        }

        // Standalone System Notification line without `>` prefix
        if (SYSTEM_NOTICE_LINE_RE.test(trimmed)) {
          const { boxClass, headerClass } = getSystemBoxTone(trimmed);
          const formatted = formatInlineHtml(trimmed, charMatcher, searchRegex);
          chunks.push(
            `<div class="${boxClass}"><div class="${headerClass}">${formatted}</div></div>`,
          );
          i += 1;
          continue;
        }

        // Markdown table (| a | b |)
        if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 2) {
          const tableLines: string[] = [];
          while (
            i < lines.length &&
            lines[i].trim().startsWith('|') &&
            lines[i].trim().endsWith('|')
          ) {
            tableLines.push(lines[i].trim());
            i += 1;
          }
          if (tableLines.length >= 2) {
            const rowsHtml: string[] = [];
            let isFirstRow = true;
            for (const rowLine of tableLines) {
              if (/^\|[\s:|\-]+\|$/.test(rowLine)) continue;
              const cells = rowLine
                .slice(1, -1)
                .split('|')
                .map((c) => c.trim());
              const cellTag = isFirstRow ? 'th' : 'td';
              const cellCls = isFirstRow
                ? 'border-b border-white/[0.10] bg-white/[0.04] px-3 py-2 font-semibold text-sky-200'
                : 'border-b border-white/[0.05] px-3 py-1.5 text-slate-200';
              rowsHtml.push(
                `<tr>${cells
                  .map(
                    (cell) =>
                      `<${cellTag} class="${cellCls}">${formatInlineHtml(cell, charMatcher, searchRegex)}</${cellTag}>`,
                  )
                  .join('')}</tr>`,
              );
              isFirstRow = false;
            }
            chunks.push(
              `<div class="my-3 overflow-x-auto rounded-xl border border-white/[0.09] bg-[#0d1526]/90"><table class="w-full border-collapse text-left text-[13px]"><tbody>${rowsHtml.join('')}</tbody></table></div>`,
            );
            continue;
          }
          // Single pipe line fallback
          chunks.push(
            `<p class="mb-3 last:mb-0">${formatInlineHtml(trimmed, charMatcher, searchRegex)}</p>`,
          );
          continue;
        }

        // Box-drawing HUD frame lines (╔═══╗ / ┌───┐ / ║ ... ║)
        if (BOX_DRAWING_LINE_RE.test(trimmed)) {
          const boxLines: string[] = [];
          while (
            i < lines.length &&
            (BOX_DRAWING_LINE_RE.test(lines[i].trim()) ||
              /^\s*[║│]/.test(lines[i]))
          ) {
            const stripped = lines[i].replace(/^\s*[║│]\s?/, '').replace(/\s?[║│]\s*$/, '');
            if (!/^[╔╠╚┌├└═─╗╣╝┐┤┘\s]+$/.test(stripped)) {
              boxLines.push(stripped);
            }
            i += 1;
          }
          if (boxLines.length > 0) {
            const innerHtml = boxLines
              .map(
                (bl) =>
                  `<div class="leading-relaxed">${formatInlineHtml(bl, charMatcher, searchRegex)}</div>`,
              )
              .join('');
            chunks.push(
              `<div class="my-3 rounded-xl border border-sky-400/24 bg-[#0d1628]/90 px-3.5 py-2.5 text-[13.5px] text-slate-200">${innerHtml}</div>`,
            );
          }
          continue;
        }

        // Headings (# .. ####)
        const headingMatch = HEADING_RE.exec(line);
        if (headingMatch) {
          const level = headingMatch[1].length;
          const content = formatInlineHtml(headingMatch[2].trim(), charMatcher, searchRegex);
          if (level <= 2) {
            chunks.push(
              `<h3 class="mt-4 mb-2 text-[17px] font-bold tracking-tight text-sky-200">${content}</h3>`,
            );
          } else {
            chunks.push(
              `<h4 class="mt-3.5 mb-1.5 text-[15.5px] font-bold text-slate-100">${content}</h4>`,
            );
          }
          i += 1;
          continue;
        }

        // Unordered list
        if (UNORDERED_LIST_RE.test(line)) {
          const items: string[] = [];
          while (i < lines.length) {
            const m = UNORDERED_LIST_RE.exec(lines[i]);
            if (!m) break;
            items.push(
              `<li class="pl-0.5">${formatInlineHtml(m[1], charMatcher, searchRegex)}</li>`,
            );
            i += 1;
          }
          chunks.push(
            `<ul class="my-2.5 list-disc space-y-1.5 pl-5 marker:text-sky-400/75">${items.join('')}</ul>`,
          );
          continue;
        }

        // Ordered list
        if (ORDERED_LIST_RE.test(line)) {
          const items: string[] = [];
          while (i < lines.length) {
            const m = ORDERED_LIST_RE.exec(lines[i]);
            if (!m) break;
            items.push(
              `<li class="pl-0.5">${formatInlineHtml(m[2], charMatcher, searchRegex)}</li>`,
            );
            i += 1;
          }
          chunks.push(
            `<ol class="my-2.5 list-decimal space-y-1.5 pl-5 marker:text-sky-400/75">${items.join('')}</ol>`,
          );
          continue;
        }

        // Standard story paragraph line
        chunks.push(
          `<p class="mb-3 last:mb-0">${formatInlineHtml(line, charMatcher, searchRegex)}</p>`,
        );
        i += 1;
      }

      return chunks.join('');
    };

    compiled = compileLinesToHtml(normalizedForBlocks.split(/\r?\n/), true);
  }

  if (useCache) {
    if (storyHtmlCache.size >= MAX_STORY_HTML_CACHE) {
      const oldestKey = storyHtmlCache.keys().next().value;
      if (oldestKey !== undefined) storyHtmlCache.delete(oldestKey);
    }
    storyHtmlCache.set(cacheKey, compiled);
  }

  return compiled;
}

function splitStoryTextForMiddleSlot(text: string): [string, string] {
  const lines = text.split(/\r?\n/);
  if (lines.length < 4) return [text, ''];
  const targetChars = Math.floor(text.length * 0.5);
  let acc = 0;
  let inFence = false;
  let inMindBlock = false;
  let inFateUiBlock = false;
  let inTripleColonBlock = false;
  let bestSplitIdx = -1;
  let bestDist = Infinity;

  for (let i = 0; i < lines.length - 1; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
    }
    if (/<(?:wave_mind|inner_thought)\b[^>]*>/i.test(trimmed)) {
      inMindBlock = true;
    }
    if (/<\/(?:wave_mind|inner_thought)\s*>/i.test(trimmed)) {
      inMindBlock = false;
    }
    if (/<fate_ui\b[^>]*>/i.test(trimmed)) {
      inFateUiBlock = true;
    }
    if (/<\/fate_ui\s*>/i.test(trimmed)) {
      inFateUiBlock = false;
    }
    if (/^:::[a-zA-Z0-9_-]+/.test(trimmed)) {
      inTripleColonBlock = true;
    }
    if (/^:::\s*$/.test(trimmed)) {
      inTripleColonBlock = false;
    }
    acc += lines[i].length + 1;
    if (inFence || inMindBlock || inFateUiBlock || inTripleColonBlock) continue;
    // Do not split inside consecutive blockquote lines
    if (/^\s*>/.test(lines[i]) && /^\s*>/.test(lines[i + 1])) continue;
    const dist = Math.abs(acc - targetChars);
    if (dist < bestDist) {
      bestDist = dist;
      bestSplitIdx = i + 1;
    }
  }

  if (bestSplitIdx <= 0 || bestSplitIdx >= lines.length) {
    return [text, ''];
  }
  return [
    lines.slice(0, bestSplitIdx).join('\n'),
    lines.slice(bestSplitIdx).join('\n'),
  ];
}

export function prewarmRestoredTurnParseCache(
  turn: Turn | null | undefined,
): void {
  if (!turn || typeof turn.assistant !== 'string' || !turn.assistant) return;
  try {
    const parsed = parseStoryTurnStream(turn.assistant, false);
    if (parsed.mainText) {
      const panels = extractCollapsibleSidePanels(parsed.mainText, false);
      if (panels.proseText) {
        compileStoryTextToHtml(panels.proseText, { useCache: true });
      }
    }
    if (turn.user) {
      compileStoryTextToHtml(turn.user, { useCache: true });
    }
  } catch {
    // Ignore parse prewarm errors on legacy turns
  }
}

export const TurnAttachedImageItem = memo(function TurnAttachedImageItem({
  source,
  index,
  total,
  pageNumber,
  keyHint,
  caption,
  onDownload,
  onRemoveOne,
  onClearAttached,
  onOpenLightbox,
}: {
  source: string;
  index: number;
  total: number;
  pageNumber: number;
  keyHint: string;
  caption?: string;
  onDownload: (src: string, filename: string) => void;
  onRemoveOne?: () => void;
  onClearAttached?: () => void;
  onOpenLightbox: (url: string, label: string) => void;
}) {
  const { resolvedUrl, isLoading } = useResolvedMediaUrl(source, {
    keyHint,
    pageIndex: pageNumber - 1,
    kind: 'attach',
    enabled: Boolean(source),
  });
  const isSingle = total === 1;
  const label =
    total > 1
      ? `${caption || `Ảnh đính kèm Trang ${pageNumber}`} (${index + 1}/${total})`
      : caption || `Ảnh đính kèm Trang ${pageNumber}`;
  const filename =
    total > 1
      ? `luot_${pageNumber}_anh_${index + 1}.png`
      : `luot_${pageNumber}.png`;

  if (isSingle) {
    return (
      <div className="space-y-2">
        <div className="relative inline-block max-w-full">
          {resolvedUrl ? (
            <button
              type="button"
              onClick={() => onOpenLightbox(resolvedUrl, label)}
              className="group relative block max-w-full overflow-hidden rounded-xl text-left focus:outline-none focus:ring-2 focus:ring-sky-400/50"
            >
              <img
                src={resolvedUrl}
                alt={label}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="max-h-64 w-auto max-w-full rounded-xl ring-1 ring-white/[0.10] object-contain transition-transform duration-200 group-hover:scale-[1.01]"
              />
            </button>
          ) : (
            <div className="flex h-36 w-full max-w-xs items-center justify-center gap-2 rounded-xl bg-[#0e1625]/80 px-4 text-xs text-slate-400 ring-1 ring-white/[0.08]">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>
                {isLoading
                  ? 'Đang tải lại ảnh đính kèm...'
                  : 'Đang khôi phục ảnh...'}
              </span>
            </div>
          )}
          {onRemoveOne && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveOne();
              }}
              aria-label="Gỡ ảnh đính kèm này"
              title="Gỡ ảnh đính kèm này (giữ nguyên trang truyện)"
              className="absolute top-2 right-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/90 text-rose-200 shadow-md ring-1 ring-rose-400/55 transition-colors hover:bg-rose-600 hover:text-white active:scale-95"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onDownload(source, filename)}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-white/[0.055] px-2.5 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.10]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tải ảnh về máy</span>
          </button>
          {onClearAttached && (
            <button
              type="button"
              onClick={onClearAttached}
              title="Xóa dữ liệu ảnh tạm của lượt này để giảm RAM/lưu trữ (giữ nguyên chữ & chú thích)"
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-rose-500/12 px-2.5 text-xs font-semibold text-rose-200 ring-1 ring-inset ring-rose-400/24 transition-colors hover:bg-rose-500/22"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Xóa ảnh tạm (nhẹ máy)</span>
            </button>
          )}
          {caption && (
            <span className="text-xs text-slate-400">Chú thích: {caption}</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="group relative overflow-hidden rounded-xl bg-[#0e1625]/85 ring-1 ring-white/[0.10]">
      {resolvedUrl ? (
        <button
          type="button"
          onClick={() => onOpenLightbox(resolvedUrl, label)}
          className="block aspect-[4/3] w-full overflow-hidden bg-[#0a111f] focus:outline-none focus:ring-2 focus:ring-sky-400/50"
          title="Bấm để phóng to ảnh"
        >
          <img
            src={resolvedUrl}
            alt={label}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-[50%_18%] transition-transform duration-200 group-hover:scale-[1.03]"
          />
        </button>
      ) : (
        <div className="flex aspect-[4/3] w-full items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
          <span>{isLoading ? 'Đang tải...' : 'Khôi phục...'}</span>
        </div>
      )}
      <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-md bg-slate-950/90 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-100 ring-1 ring-white/15">
        {index + 1}/{total}
      </span>
      {onRemoveOne && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemoveOne();
          }}
          aria-label={`Gỡ ảnh đính kèm #${index + 1}`}
          title={`Gỡ ảnh #${index + 1} (giữ nguyên trang truyện)`}
          className="absolute top-1.5 right-1.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/90 text-rose-200 shadow-md ring-1 ring-rose-400/55 transition-colors hover:bg-rose-600 hover:text-white active:scale-95"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onDownload(source, filename)}
        aria-label={`Tải ảnh ${index + 1} về máy`}
        title="Tải ảnh về máy"
        className="absolute right-1.5 bottom-1.5 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-950/90 text-slate-200 ring-1 ring-white/15 transition-colors hover:bg-sky-500/30 hover:text-white"
      >
        <Download className="h-3.5 w-3.5" />
      </button>
    </div>
  );
});

export interface ChatMessageProps {
  turn: Turn;
  safePage: number;
  totalTurns: number;
  storyCardSurfaceClass: string;
  zenMode: boolean;
  isEditingUser: boolean;
  isEditingAi: boolean;
  onStartEditUser: () => void;
  onCancelEditUser: () => void;
  onSaveEditUser: (draft: string) => void;
  onStartEditAi: () => void;
  onCancelEditAi: () => void;
  onSaveEditAi: (draft: string) => void;
  onDeleteTurn: (pageIndex: number) => void;
  currentTurnAttachedImages: string[];
  currentAttachKey: string;
  isGenerating: boolean;
  genPhase: 'idle' | 'connecting' | 'receiving';
  isStreamingCurrentPage: boolean;
  parsedAi: ParsedTurnStream;
  showRawTags: boolean;
  showPostMeta: boolean;
  trimmedQuery: string;
  knownCharacterKeys: Set<string>;
  mcNameKey: string;
  prevTurnFootballOvr?: number;
  onCharacterClick: (characterName: string) => void;
  isAutoStoryImageOn: boolean;
  onToggleQuickAutoStoryImage: () => void;
  storyImageEnabled: boolean;
  hasSeedreamConfigured: boolean;
  isGeneratingImage: boolean;
  isGeneratingCurrentPageImage: boolean;
  generatingImageProgress?: StoryImageGenerationProgress | null;
  hasAnyCurrentTurnStoryImage: boolean;
  configuredBeatCount: number;
  activeTargetSummary: string;
  verifyingStoryBeatKey: string | null;
  currentTurnBeatMap: Partial<Record<StoryImagePosition, StoryImageItem>>;
  onTriggerGenerateStoryImageCurrentPage: () => void;
  onGenerateStoryImage: (pageIndex: number, position?: StoryImagePosition) => void;
  onVerifyStoryBeatImage?: (pageIndex: number, position: StoryImagePosition) => void;
  onToggleStoryBeatApplyComparison?: (
    pageIndex: number,
    position: StoryImagePosition,
    enabled: boolean,
  ) => void;
  onClearTurnStoryImage: (pageIndex: number, position?: StoryImagePosition) => void;
  onCancelStoryImage: () => void;
  onDownloadImage: (src: string, filename: string) => void;
  onRemoveTurnAttachedImage?: (pageIndex: number, imgIdx: number) => void;
  onClearTurnAttachedImages?: (pageIndex: number) => void;
  onOpenLightbox: (src: string, label: string) => void;
  isDraftExpanded: boolean;
  onToggleDraftExpanded: () => void;
  aiArticleRef: React.RefObject<HTMLElement | null>;
  draftPreviewRef: React.RefObject<HTMLDivElement | null>;
  onContinueCurrent?: () => void;
}

function areBeatMapsEqual(
  a: Partial<Record<StoryImagePosition, StoryImageItem>>,
  b: Partial<Record<StoryImagePosition, StoryImageItem>>,
): boolean {
  return (
    a.opening === b.opening &&
    a.middle === b.middle &&
    a.ending === b.ending
  );
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areChatMessagePropsEqual(
  prev: ChatMessageProps,
  next: ChatMessageProps,
): boolean {
  return (
    prev.turn === next.turn &&
    prev.safePage === next.safePage &&
    prev.totalTurns === next.totalTurns &&
    prev.storyCardSurfaceClass === next.storyCardSurfaceClass &&
    prev.zenMode === next.zenMode &&
    prev.isEditingUser === next.isEditingUser &&
    prev.isEditingAi === next.isEditingAi &&
    prev.isGenerating === next.isGenerating &&
    prev.genPhase === next.genPhase &&
    prev.isStreamingCurrentPage === next.isStreamingCurrentPage &&
    prev.parsedAi === next.parsedAi &&
    prev.showRawTags === next.showRawTags &&
    prev.showPostMeta === next.showPostMeta &&
    prev.trimmedQuery === next.trimmedQuery &&
    prev.knownCharacterKeys === next.knownCharacterKeys &&
    prev.mcNameKey === next.mcNameKey &&
    prev.prevTurnFootballOvr === next.prevTurnFootballOvr &&
    prev.isAutoStoryImageOn === next.isAutoStoryImageOn &&
    prev.storyImageEnabled === next.storyImageEnabled &&
    prev.hasSeedreamConfigured === next.hasSeedreamConfigured &&
    prev.isGeneratingImage === next.isGeneratingImage &&
    prev.isGeneratingCurrentPageImage === next.isGeneratingCurrentPageImage &&
    prev.generatingImageProgress === next.generatingImageProgress &&
    prev.hasAnyCurrentTurnStoryImage === next.hasAnyCurrentTurnStoryImage &&
    prev.configuredBeatCount === next.configuredBeatCount &&
    prev.activeTargetSummary === next.activeTargetSummary &&
    prev.verifyingStoryBeatKey === next.verifyingStoryBeatKey &&
    (!next.isStreamingCurrentPage || prev.isDraftExpanded === next.isDraftExpanded) &&
    prev.currentAttachKey === next.currentAttachKey &&
    areStringArraysEqual(
      prev.currentTurnAttachedImages,
      next.currentTurnAttachedImages,
    ) &&
    areBeatMapsEqual(prev.currentTurnBeatMap, next.currentTurnBeatMap)
  );
}

export const ChatMessage = memo(function ChatMessage({
  turn,
  safePage,
  totalTurns,
  storyCardSurfaceClass,
  zenMode,
  isEditingUser,
  isEditingAi,
  onStartEditUser,
  onCancelEditUser,
  onSaveEditUser,
  onStartEditAi,
  onCancelEditAi,
  onSaveEditAi,
  onDeleteTurn,
  currentTurnAttachedImages,
  currentAttachKey,
  isGenerating,
  genPhase,
  isStreamingCurrentPage,
  parsedAi,
  showRawTags,
  showPostMeta,
  trimmedQuery,
  knownCharacterKeys,
  mcNameKey,
  prevTurnFootballOvr,
  onCharacterClick,
  isAutoStoryImageOn,
  onToggleQuickAutoStoryImage,
  storyImageEnabled,
  hasSeedreamConfigured,
  isGeneratingImage,
  isGeneratingCurrentPageImage,
  generatingImageProgress,
  hasAnyCurrentTurnStoryImage,
  configuredBeatCount,
  activeTargetSummary,
  verifyingStoryBeatKey,
  currentTurnBeatMap,
  onTriggerGenerateStoryImageCurrentPage,
  onGenerateStoryImage,
  onVerifyStoryBeatImage,
  onToggleStoryBeatApplyComparison,
  onClearTurnStoryImage,
  onCancelStoryImage,
  onDownloadImage,
  onRemoveTurnAttachedImage,
  onClearTurnAttachedImages,
  onOpenLightbox,
  isDraftExpanded,
  onToggleDraftExpanded,
  aiArticleRef,
  draftPreviewRef,
  onContinueCurrent,
}: ChatMessageProps) {
  // Keep turn-editing drafts & collapsible panel states strictly local inside ChatMessage
  // so tapping [Thế giới song song], [Xem nháp], or mobile actions never re-renders ChatView or App
  const [editingUserDraft, setEditingUserDraft] = useState(turn.user || '');
  const [editingAiDraft, setEditingAiDraft] = useState(turn.assistant || '');
  const [parallelWorldOpen, setParallelWorldOpen] = useState(false);
  const [userActionsOpen, setUserActionsOpen] = useState(false);
  const [aiActionsOpen, setAiActionsOpen] = useState(false);
  const [localDraftExpanded, setLocalDraftExpanded] = useState(
    isStreamingCurrentPage ? isDraftExpanded : false,
  );

  useEffect(() => {
    if (isStreamingCurrentPage) {
      setLocalDraftExpanded(isDraftExpanded);
    }
  }, [isDraftExpanded, isStreamingCurrentPage]);

  useEffect(() => {
    setParallelWorldOpen(false);
    setUserActionsOpen(false);
    setAiActionsOpen(false);
    if (!isStreamingCurrentPage) {
      setLocalDraftExpanded(false);
    }
  }, [turn.id, isStreamingCurrentPage]);

  useEffect(() => {
    if (isEditingUser) {
      setEditingUserDraft(turn.user || '');
      setUserActionsOpen(false);
    }
  }, [isEditingUser, turn.id, turn.user]);

  useEffect(() => {
    if (isEditingAi) {
      setEditingAiDraft(turn.assistant || '');
      setAiActionsOpen(false);
    }
  }, [isEditingAi, turn.id, turn.assistant]);

  useEffect(() => {
    ensureSmartThemeRootVars();
  }, []);

  const stRegexVersion = useSyncExternalStore(
    subscribeSillyTavernRegexRules,
    getSillyTavernRegexVersion,
    getSillyTavernRegexVersion,
  );

  const regexFilteredMainText = useMemo(
    () =>
      showRawTags
        ? parsedAi.mainText
        : applySillyTavernRegexRules(parsedAi.mainText, 'display'),
    [parsedAi.mainText, showRawTags, stRegexVersion],
  );

  const charMatcher = useMemo(
    () => buildCharacterMatcher(knownCharacterKeys, mcNameKey),
    [knownCharacterKeys, mcNameKey],
  );

  // Detect Kính Giới V2.1 (lkp-*) HTML/CSS produced by SillyTavern Regex
  // Extract legacy [Thế giới song song] & ALL Ark Lite FateUI cards (WeChat, Bank, News, Dashboard, etc.)
  // BEFORE running ST Regex so quotes inside cards are never altered, while compiling prose through
  // Ark Lite's full block renderer (World HUDs, System Notices, Tables, Mind Cards, Clickable Characters)
  const lkpRendered = useMemo<
    (LkpCompiledDisplayResult & { legacyParallelWorldText: string }) | null
  >(() => {
    if (showRawTags || isEditingAi) return null;
    let candidate = '';
    let preExtractedFateBlocks: LkpFateBlockList[] = [];
    let legacyParallelWorldText = '';
    if (turn.assistant && hasActiveLkpDisplayRegexRules()) {
      const fullClean = stripArkInternalTagsForLkp(turn.assistant);
      const legacyExtracted = extractCollapsibleSidePanels(fullClean, false);
      const extracted = extractFateUiPlaceholdersForLkp(
        legacyExtracted.proseText,
        0,
      );
      const fromFull = applySillyTavernRegexRules(
        extracted.textWithTokens,
        'display',
      );
      if (hasLkpHtmlMarkup(fromFull)) {
        candidate = fromFull;
        preExtractedFateBlocks = extracted.fateBlocks;
        legacyParallelWorldText = legacyExtracted.parallelWorldText;
      }
    }
    if (!candidate && hasLkpHtmlMarkup(regexFilteredMainText)) {
      const legacyFromParsed = extractCollapsibleSidePanels(
        parsedAi.mainText || '',
        false,
      );
      const extractedFromParsed = extractFateUiPlaceholdersForLkp(
        legacyFromParsed.proseText,
        0,
      );
      if (extractedFromParsed.fateBlocks.length > 0) {
        const reFiltered = applySillyTavernRegexRules(
          extractedFromParsed.textWithTokens,
          'display',
        );
        if (hasLkpHtmlMarkup(reFiltered)) {
          candidate = reFiltered;
          preExtractedFateBlocks = extractedFromParsed.fateBlocks;
          legacyParallelWorldText = legacyFromParsed.parallelWorldText;
        }
      }
      if (!candidate) {
        const legacyFromFiltered = extractCollapsibleSidePanels(
          regexFilteredMainText,
          false,
        );
        candidate = legacyFromFiltered.proseText;
        legacyParallelWorldText = legacyFromFiltered.parallelWorldText;
      }
    }
    if (!candidate) return null;
    const compiled = compileLkpDisplayHtml(
      candidate,
      trimmedQuery,
      !isStreamingCurrentPage,
      preExtractedFateBlocks,
      charMatcher,
    );
    return {
      ...compiled,
      legacyParallelWorldText,
    };
  }, [
    showRawTags,
    isEditingAi,
    regexFilteredMainText,
    parsedAi.mainText,
    turn.assistant,
    stRegexVersion,
    trimmedQuery,
    charMatcher,
    isStreamingCurrentPage,
  ]);

  const lkpRootRef = useRef<HTMLDivElement | null>(null);
  const [lkpFatePortals, setLkpFatePortals] = useState<{
    html: string;
    slots: Array<{ index: number; el: HTMLElement }>;
  }>({ html: '', slots: [] });

  useLayoutEffect(() => {
    if (
      !lkpRendered ||
      lkpRendered.fateBlocks.length === 0 ||
      !lkpRootRef.current
    ) {
      setLkpFatePortals((prev) =>
        prev.slots.length === 0 && prev.html === ''
          ? prev
          : { html: '', slots: [] },
      );
      return;
    }
    const slotEls = Array.from(
      lkpRootRef.current.querySelectorAll<HTMLElement>('[data-ark-fate-slot]'),
    );
    const slots: Array<{ index: number; el: HTMLElement }> = [];
    for (const el of slotEls) {
      const idx = Number(el.getAttribute('data-ark-fate-slot'));
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < lkpRendered.fateBlocks.length
      ) {
        slots.push({ index: idx, el });
      }
    }
    setLkpFatePortals({ html: lkpRendered.html, slots });
  }, [lkpRendered]);

  useEffect(() => {
    if (!lkpRendered || !aiArticleRef.current) return;
    const storedMode = readStoredLkpChoiceMode();
    const wraps = aiArticleRef.current.querySelectorAll<HTMLElement>('.lkp-ch-wrap');
    wraps.forEach((wrap) => {
      const modeBtns = wrap.querySelectorAll<HTMLButtonElement>('button[data-lkp-cmode]');
      const shouldUpdateLabel = modeBtns.length === 1 && storedMode === 'fill';
      applyLkpChoiceModeToWrap(wrap, storedMode, shouldUpdateLabel);
    });
  }, [lkpRendered, aiArticleRef]);

  const regexFilteredMetaText = useMemo(
    () =>
      showRawTags
        ? parsedAi.metaText
        : applySillyTavernRegexRules(parsedAi.metaText, 'display'),
    [parsedAi.metaText, showRawTags, stRegexVersion],
  );

  const sidePanels = useMemo(
    () =>
      lkpRendered
        ? {
            proseText: '',
            parallelWorldText: lkpRendered.legacyParallelWorldText,
          }
        : extractCollapsibleSidePanels(regexFilteredMainText, showRawTags),
    [lkpRendered, regexFilteredMainText, showRawTags],
  );

  const handleDelegatedProseClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // 1. Kính Giới V2.1 mode toggle button (button[data-lkp-cmode]: Gửi thẳng <-> Điền ô)
      const cmodeBtn = target.closest?.('button[data-lkp-cmode]') as
        | HTMLButtonElement
        | null;
      if (cmodeBtn) {
        e.preventDefault();
        e.stopPropagation();
        const wrap = cmodeBtn.closest('.lkp-ch-wrap') as HTMLElement | null;
        const modeBtns = wrap
          ? Array.from(
              wrap.querySelectorAll<HTMLButtonElement>('button[data-lkp-cmode]'),
            )
          : [cmodeBtn];
        let nextMode: LkpChoiceMode;
        if (modeBtns.length >= 2) {
          nextMode = isLkpFillModeString(
            `${cmodeBtn.dataset.lkpCmode || ''} ${cmodeBtn.textContent || ''}`,
          )
            ? 'fill'
            : 'send';
        } else {
          const current = resolveLkpChoiceModeFromWrap(wrap);
          nextMode = current === 'send' ? 'fill' : 'send';
        }
        writeStoredLkpChoiceMode(nextMode);
        if (wrap) {
          applyLkpChoiceModeToWrap(wrap, nextMode, true);
        } else {
          cmodeBtn.dataset.lkpCmode = nextMode;
          cmodeBtn.setAttribute('data-lkp-mode', nextMode);
          cmodeBtn.setAttribute('aria-pressed', nextMode === 'send' ? 'true' : 'false');
          cmodeBtn.textContent = nextMode === 'send' ? 'Gửi thẳng' : 'Điền ô';
        }
        return;
      }

      // 2. Kính Giới V2.1 action choice button (button[data-lkp-send])
      const sendBtn = target.closest?.('button[data-lkp-send]') as
        | HTMLButtonElement
        | null;
      if (sendBtn) {
        e.preventDefault();
        e.stopPropagation();
        const rawAttr = (sendBtn.getAttribute('data-lkp-send') || '').trim();
        const fallbackText = (
          sendBtn.querySelector('.lkp-ch-txt, .lkp-ch-t, .lkp-ch-body')
            ?.textContent ||
          sendBtn.textContent ||
          ''
        ).trim();
        const choiceText =
          rawAttr && rawAttr !== '1' && rawAttr.toLowerCase() !== 'true'
            ? rawAttr
            : fallbackText;
        if (!choiceText) return;

        const wrap = sendBtn.closest('.lkp-ch-wrap') as HTMLElement | null;
        const mode = resolveLkpChoiceModeFromWrap(wrap);

        sendBtn.setAttribute('data-lkp-done', '1');
        sendBtn.setAttribute('aria-pressed', 'true');

        dispatchLkpChoiceAction(choiceText, isGenerating ? 'fill' : mode);
        return;
      }

      // 3. Ark Lite clickable character highlight button
      const charBtn = target.closest?.('button[data-ark-char]') as
        | HTMLElement
        | null;
      const charName = charBtn?.dataset?.arkChar;
      if (charName) {
        e.stopPropagation();
        onCharacterClick(charName);
      }
    },
    [onCharacterClick, isGenerating],
  );

  // Memoize story beat slots so beat image cards never re-create unnecessarily
  const beatSlots = useMemo(() => {
    const renderBeatSlot = (pos: StoryImagePosition) => {
      const item = currentTurnBeatMap[pos];
      if (!item) return undefined;
      return (
        <StoryBeatImageCard
          key={`${turn.id}_${pos}`}
          item={item}
          turnId={turn.id}
          pageIndex={safePage}
          storyImageEnabled={storyImageEnabled}
          isAnyGenerating={isGeneratingImage}
          isVerifyingReference={verifyingStoryBeatKey === `${turn.id}_${pos}`}
          onRegenerate={(p) => onGenerateStoryImage(safePage, p)}
          onVerifyReference={
            onVerifyStoryBeatImage
              ? (p) => onVerifyStoryBeatImage(safePage, p)
              : undefined
          }
          onToggleApplyComparison={
            onToggleStoryBeatApplyComparison
              ? (p, enabled) =>
                  onToggleStoryBeatApplyComparison(safePage, p, enabled)
              : undefined
          }
          onClear={(p) => onClearTurnStoryImage(safePage, p)}
          onCancel={onCancelStoryImage}
          onDownload={onDownloadImage}
          onOpenLightbox={onOpenLightbox}
        />
      );
    };
    return {
      openingSlot: renderBeatSlot('opening'),
      middleSlot: renderBeatSlot('middle'),
      endingSlot: renderBeatSlot('ending'),
    };
  }, [
    currentTurnBeatMap,
    turn.id,
    safePage,
    storyImageEnabled,
    isGeneratingImage,
    verifyingStoryBeatKey,
    onGenerateStoryImage,
    onVerifyStoryBeatImage,
    onToggleStoryBeatApplyComparison,
    onClearTurnStoryImage,
    onCancelStoryImage,
    onDownloadImage,
    onOpenLightbox,
  ]);

  // Compile user turn into 1 single static HTML string (0 nested React text nodes)
  const userCachedHtml = useMemo(() => {
    if (isEditingUser) return '';
    return compileStoryTextToHtml(turn.user || '', {
      highlightQuery: trimmedQuery,
      charMatcher,
      useCache: true,
    });
  }, [turn.id, turn.user, isEditingUser, trimmedQuery, charMatcher]);

  const isStreamingMainStory =
    isStreamingCurrentPage && (showRawTags || parsedAi.hasMainStory);
  const hasMiddleBeatSlot = Boolean(beatSlots.middleSlot);

  const hasFateUiInStory = useMemo(
    () => !showRawTags && !isEditingAi && hasFateUiMarkup(sidePanels.proseText),
    [showRawTags, isEditingAi, sidePanels.proseText],
  );

  type CompiledStorySegment =
    | { kind: 'prose'; html: string }
    | { kind: 'fate_ui'; blocks: Extract<StoryFateUiSegment, { kind: 'fate_ui' }>['blocks'] };

  const mainStorySegments = useMemo<{
    top: CompiledStorySegment[];
    bottom: CompiledStorySegment[];
  } | null>(() => {
    if (!hasFateUiInStory) return null;
    const compileSegList = (rawChunk: string): CompiledStorySegment[] => {
      const segs = splitStoryIntoFateUiSegments(rawChunk);
      const out: CompiledStorySegment[] = [];
      for (const seg of segs) {
        if (seg.kind === 'fate_ui') {
          out.push({ kind: 'fate_ui', blocks: seg.blocks });
        } else {
          const html = compileStoryTextToHtml(seg.text, {
            showRawTags: false,
            highlightQuery: trimmedQuery,
            charMatcher,
            useCache: !isStreamingMainStory,
          });
          if (html) {
            out.push({ kind: 'prose', html });
          }
        }
      }
      return out;
    };

    if (!hasMiddleBeatSlot) {
      return {
        top: compileSegList(sidePanels.proseText),
        bottom: [],
      };
    }
    const [topText, bottomText] = splitStoryTextForMiddleSlot(
      sidePanels.proseText,
    );
    return {
      top: compileSegList(topText),
      bottom: bottomText ? compileSegList(bottomText) : [],
    };
  }, [
    hasFateUiInStory,
    sidePanels.proseText,
    hasMiddleBeatSlot,
    trimmedQuery,
    charMatcher,
    isStreamingMainStory,
  ]);

  // Compile main story into 1 single static HTML string (only split when a middle beat image exists)
  const mainStoryHtml = useMemo(() => {
    if (isEditingAi || hasFateUiInStory) {
      return { topHtml: '', bottomHtml: '' };
    }
    const emptyPlaceholder = isStreamingCurrentPage
      ? 'Đang nhận nội dung'
      : '(Chưa có nội dung)';
    if (!hasMiddleBeatSlot || showRawTags) {
      return {
        topHtml: compileStoryTextToHtml(sidePanels.proseText, {
          showRawTags,
          highlightQuery: trimmedQuery,
          charMatcher,
          emptyPlaceholder,
          useCache: !isStreamingMainStory,
        }),
        bottomHtml: '',
      };
    }
    const [topText, bottomText] = splitStoryTextForMiddleSlot(
      sidePanels.proseText,
    );
    return {
      topHtml: compileStoryTextToHtml(topText, {
        showRawTags: false,
        highlightQuery: trimmedQuery,
        charMatcher,
        emptyPlaceholder,
        useCache: !isStreamingMainStory,
      }),
      bottomHtml: bottomText
        ? compileStoryTextToHtml(bottomText, {
            showRawTags: false,
            highlightQuery: trimmedQuery,
            charMatcher,
            useCache: !isStreamingMainStory,
          })
        : '',
    };
  }, [
    turn.id,
    sidePanels.proseText,
    isEditingAi,
    hasFateUiInStory,
    showRawTags,
    trimmedQuery,
    charMatcher,
    hasMiddleBeatSlot,
    isStreamingCurrentPage,
    isStreamingMainStory,
  ]);

  // Compile collapsible [Thế giới song song] panel lazily ONLY when open (0 DOM & 0 work when closed)
  const parallelWorldHtml = useMemo(() => {
    if (!parallelWorldOpen || !sidePanels.parallelWorldText) return '';
    return compileStoryTextToHtml(sidePanels.parallelWorldText, {
      highlightQuery: trimmedQuery,
      charMatcher,
      useCache: true,
    });
  }, [
    turn.id,
    parallelWorldOpen,
    sidePanels.parallelWorldText,
    trimmedQuery,
    charMatcher,
  ]);

  const renderUserSecondaryButtons = () => (
    <>
      <button
        type="button"
        onClick={() => {
          setEditingUserDraft(turn.user || '');
          onStartEditUser();
        }}
        className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-white/[0.055] px-2.5 sm:px-3 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.10] hover:text-white active:scale-[0.98] whitespace-nowrap"
      >
        Sửa
      </button>
      <button
        type="button"
        onClick={() => onDeleteTurn(safePage)}
        title={`Xóa Trang ${safePage + 1} và các trang phía sau để viết lại nhánh mới`}
        aria-label={`Xóa từ Trang ${safePage + 1} trở về sau`}
        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg bg-rose-500/12 px-2.5 text-xs font-semibold text-rose-200 ring-1 ring-inset ring-rose-400/24 transition-colors hover:bg-rose-500/22 hover:text-rose-100 active:scale-[0.98] whitespace-nowrap"
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        <span>Xóa trang</span>
      </button>
    </>
  );

  const renderAiSecondaryButtons = () => (
    <>
      <button
        type="button"
        aria-pressed={isAutoStoryImageOn}
        onClick={onToggleQuickAutoStoryImage}
        title={
          isAutoStoryImageOn
            ? 'Đang bật tự động sinh ảnh theo lượt — bấm để đọc thuần chữ'
            : 'Đang đọc thuần chữ — bấm để bật lại tự động sinh ảnh'
        }
        className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold ring-1 ring-inset transition-colors active:scale-[0.98] whitespace-nowrap ${
          isAutoStoryImageOn
            ? 'bg-emerald-500/14 text-emerald-200 ring-emerald-400/28 hover:bg-emerald-500/22'
            : 'bg-white/[0.05] text-slate-300 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
        }`}
      >
        {isAutoStoryImageOn ? (
          <ImageIcon className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <ImageOff className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{isAutoStoryImageOn ? 'Tự vẽ' : 'Thuần chữ'}</span>
      </button>
      {(storyImageEnabled || hasSeedreamConfigured) && (
        <button
          type="button"
          disabled={isGeneratingImage || isStreamingCurrentPage}
          onClick={onTriggerGenerateStoryImageCurrentPage}
          className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg bg-sky-500/14 px-2.5 text-xs font-semibold text-sky-200 ring-1 ring-inset ring-sky-400/28 transition-colors hover:bg-sky-500/22 active:scale-[0.98] disabled:opacity-45 whitespace-nowrap"
        >
          {isGeneratingCurrentPageImage ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {isGeneratingCurrentPageImage
              ? generatingImageProgress && generatingImageProgress.total > 1
                ? `Đang vẽ (${generatingImageProgress.currentIndex}/${generatingImageProgress.total})...`
                : 'Đang vẽ...'
              : hasAnyCurrentTurnStoryImage
                ? 'Vẽ lại'
                : configuredBeatCount > 1
                  ? `Sinh ${configuredBeatCount} ảnh`
                  : 'Minh họa lượt truyện'}
          </span>
        </button>
      )}
      <button
        type="button"
        disabled={isStreamingCurrentPage}
        onClick={() => {
          setEditingAiDraft(turn.assistant || '');
          onStartEditAi();
        }}
        className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-white/[0.055] px-2.5 sm:px-3 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.10] hover:text-white active:scale-[0.98] disabled:opacity-45 whitespace-nowrap"
      >
        Sửa
      </button>
    </>
  );

  return (
    <div className="space-y-3.5 [overflow-anchor:none]">
      {/* User Turn Box */}
      <article
        className={`${storyCardSurfaceClass} [backdrop-filter:none] [-webkit-backdrop-filter:none] rounded-2xl p-4 sm:p-5`}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <span className="font-semibold text-slate-100">Lượt gọi</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Trang {safePage + 1}</span>
          </div>
          {!zenMode && (
            <div className="flex shrink-0 items-center gap-1.5">
              {isEditingUser ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onCancelEditUser();
                      setEditingUserDraft('');
                    }}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-white/[0.04] px-2.5 text-xs font-semibold text-slate-300 ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.09] hover:text-white active:scale-[0.98] whitespace-nowrap"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    title={
                      safePage < totalTurns - 1
                        ? `Lưu nội dung mới và xóa ${totalTurns - 1 - safePage} trang phía sau`
                        : undefined
                    }
                    onClick={() => onSaveEditUser(editingUserDraft)}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-sky-500/20 px-3 text-xs font-semibold text-sky-100 ring-1 ring-inset ring-sky-400/40 transition-colors hover:bg-sky-500/30 active:scale-[0.98] whitespace-nowrap"
                  >
                    Lưu
                  </button>
                </>
              ) : IS_COMPACT_MOBILE_VIEWPORT ? (
                <button
                  type="button"
                  aria-expanded={userActionsOpen}
                  aria-label="Mở thao tác lượt gọi"
                  onClick={() => setUserActionsOpen((v) => !v)}
                  className={`inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors active:scale-[0.98] ${
                    userActionsOpen
                      ? 'bg-sky-500/18 text-sky-200 ring-sky-400/35'
                      : 'bg-white/[0.05] text-slate-300 ring-white/[0.08]'
                  }`}
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                  <span>Thao tác</span>
                </button>
              ) : (
                renderUserSecondaryButtons()
              )}
            </div>
          )}
        </div>

        {/* Mobile secondary actions strip — 0 DOM mounted when closed */}
        {!zenMode &&
          !isEditingUser &&
          IS_COMPACT_MOBILE_VIEWPORT &&
          userActionsOpen && (
            <div className="mb-3 flex flex-wrap items-center justify-end gap-1.5 border-b border-white/[0.06] pb-2.5">
              {renderUserSecondaryButtons()}
            </div>
          )}

        {currentTurnAttachedImages.length > 0 ? (
          <div className="mb-3.5 space-y-2">
            {currentTurnAttachedImages.length === 1 ? (
              <TurnAttachedImageItem
                source={currentTurnAttachedImages[0]}
                index={0}
                total={1}
                pageNumber={safePage + 1}
                keyHint={currentAttachKey}
                caption={turn.imageCaption}
                onDownload={onDownloadImage}
                onRemoveOne={
                  onRemoveTurnAttachedImage && !isGenerating
                    ? () => onRemoveTurnAttachedImage(safePage, 0)
                    : undefined
                }
                onClearAttached={
                  onClearTurnAttachedImages && !isGenerating
                    ? () => onClearTurnAttachedImages(safePage)
                    : undefined
                }
                onOpenLightbox={onOpenLightbox}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-400">
                  <span>
                    Đã đính kèm {currentTurnAttachedImages.length} ảnh · Bấm ảnh để phóng to hoặc × để gỡ riêng từng ảnh
                  </span>
                  {onClearTurnAttachedImages && !isGenerating && (
                    <button
                      type="button"
                      onClick={() => onClearTurnAttachedImages(safePage)}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-lg bg-rose-500/12 px-2 text-[11px] font-semibold text-rose-200 ring-1 ring-inset ring-rose-400/24 transition-colors hover:bg-rose-500/22"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Xóa {currentTurnAttachedImages.length} ảnh tạm</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {currentTurnAttachedImages.map((src, imgIdx) => (
                    <TurnAttachedImageItem
                      key={`${turn.id}_att_${imgIdx}`}
                      source={src}
                      index={imgIdx}
                      total={currentTurnAttachedImages.length}
                      pageNumber={safePage + 1}
                      keyHint={
                        imgIdx === 0
                          ? currentAttachKey
                          : `${currentAttachKey}:${imgIdx}`
                      }
                      caption={turn.imageCaption}
                      onDownload={onDownloadImage}
                      onRemoveOne={
                        onRemoveTurnAttachedImage && !isGenerating
                          ? () => onRemoveTurnAttachedImage(safePage, imgIdx)
                          : undefined
                      }
                      onOpenLightbox={onOpenLightbox}
                    />
                  ))}
                </div>
                {turn.imageCaption && (
                  <div className="text-xs text-slate-400">
                    Chú thích: {turn.imageCaption}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (turn.attachedImageClearedCount || 0) > 0 ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-[11.5px] text-slate-400 ring-1 ring-inset ring-white/[0.07]">
            <ImageOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              Đã giải phóng {turn.attachedImageClearedCount} ảnh đính kèm (giữ nhẹ máy · trí nhớ truyện vẫn được lưu)
            </span>
            {turn.imageCaption && (
              <span className="text-slate-300">
                · Chú thích: {turn.imageCaption}
              </span>
            )}
          </div>
        ) : null}

        {isEditingUser ? (
          <textarea
            value={editingUserDraft}
            onChange={(e) => setEditingUserDraft(e.target.value)}
            rows={4}
            className="w-full rounded-xl border border-sky-400/50 bg-[#0e1625] p-3 text-sm leading-relaxed text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400/20"
          />
        ) : (
          <div
            className={STORY_PROSE_CONTAINER_CLASS}
            onClick={handleDelegatedProseClick}
            dangerouslySetInnerHTML={{ __html: userCachedHtml }}
          />
        )}
      </article>

      {/* AI Response Box */}
      <article
        ref={aiArticleRef}
        className={`${storyCardSurfaceClass} [backdrop-filter:none] [-webkit-backdrop-filter:none] rounded-2xl p-4 sm:p-6`}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-400">
            <span className="font-semibold text-sky-300">Lượt trả lời</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Trang {safePage + 1}</span>
          </div>
          {!zenMode && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {isEditingAi ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onCancelEditAi();
                      setEditingAiDraft('');
                    }}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-white/[0.04] px-2.5 text-xs font-semibold text-slate-300 ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.09] hover:text-white active:scale-[0.98] whitespace-nowrap"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={isStreamingCurrentPage}
                    title={
                      safePage < totalTurns - 1
                        ? `Lưu nội dung mới và xóa ${totalTurns - 1 - safePage} trang phía sau`
                        : undefined
                    }
                    onClick={() => onSaveEditAi(editingAiDraft)}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-sky-500/20 px-3 text-xs font-semibold text-sky-100 ring-1 ring-inset ring-sky-400/40 transition-colors hover:bg-sky-500/30 active:scale-[0.98] disabled:opacity-45 whitespace-nowrap"
                  >
                    Lưu
                  </button>
                </>
              ) : IS_COMPACT_MOBILE_VIEWPORT ? (
                <button
                  type="button"
                  aria-expanded={aiActionsOpen}
                  aria-label="Mở thao tác lượt trả lời"
                  onClick={() => setAiActionsOpen((v) => !v)}
                  className={`inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors active:scale-[0.98] ${
                    aiActionsOpen
                      ? 'bg-sky-500/18 text-sky-200 ring-sky-400/35'
                      : 'bg-white/[0.05] text-slate-300 ring-white/[0.08]'
                  }`}
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                  <span>Thao tác</span>
                </button>
              ) : (
                renderAiSecondaryButtons()
              )}
            </div>
          )}
        </div>

        {/* Mobile secondary actions strip — 0 DOM mounted when closed */}
        {!zenMode &&
          !isEditingAi &&
          IS_COMPACT_MOBILE_VIEWPORT &&
          aiActionsOpen && (
            <div className="mb-3.5 flex flex-wrap items-center justify-end gap-1.5 border-b border-white/[0.06] pb-3">
              {renderAiSecondaryButtons()}
            </div>
          )}

        {/* Non-blocking Sequential Beat Image Progress Strip */}
        {isGeneratingCurrentPageImage && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-500/10 px-3.5 py-2.5 ring-1 ring-inset ring-sky-400/25">
            <div className="flex min-w-0 items-center gap-2.5 text-xs text-sky-100">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-300" />
              <span className="truncate">
                {generatingImageProgress
                  ? `Đang vẽ tuần tự (${generatingImageProgress.currentIndex}/${generatingImageProgress.total}) · ${
                      STORY_IMAGE_POSITION_META[
                        generatingImageProgress.currentPosition
                      ].label
                    }...`
                  : `Đang sinh ảnh minh họa (${activeTargetSummary})...`}
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelStoryImage}
              className="min-h-[28px] shrink-0 rounded-lg bg-rose-500/16 px-2.5 text-[11px] font-semibold text-rose-200 ring-1 ring-inset ring-rose-400/30 hover:bg-rose-500/25"
            >
              Hủy
            </button>
          </div>
        )}

        {isEditingAi ? (
          <textarea
            value={editingAiDraft}
            onChange={(e) => setEditingAiDraft(e.target.value)}
            rows={9}
            className="w-full rounded-xl border border-sky-400/50 bg-[#0e1625] p-3 text-sm leading-relaxed text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400/20"
          />
        ) : (
          <>
            {/* Preset / Thinking / Draft Stage Panel — conditionally mounted (0 hidden DOM when closed) */}
            {!showRawTags && parsedAi.draftText && !lkpRendered?.hasCotBox && (
              <div
                className={`mb-4 overflow-hidden rounded-xl ring-1 ring-inset transition-colors ${
                  isStreamingCurrentPage && parsedAi.inDraftPhase
                    ? 'bg-sky-500/[0.08] ring-sky-400/28'
                    : 'bg-[#111a2b]/85 ring-white/[0.07]'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={localDraftExpanded}
                  onClick={() => {
                    setLocalDraftExpanded((v) => !v);
                    if (isStreamingCurrentPage) {
                      onToggleDraftExpanded();
                    }
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <Cpu
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isStreamingCurrentPage && parsedAi.inDraftPhase
                          ? 'text-sky-300'
                          : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate font-semibold text-slate-200">
                      {isStreamingCurrentPage && parsedAi.inDraftPhase
                        ? parsedAi.currentStepLabel ||
                          'Đang suy nghĩ & xử lý preset...'
                        : parsedAi.steps.length > 1
                          ? `Suy nghĩ của AI (${parsedAi.steps.length} bước đã thu gọn)`
                          : 'Suy nghĩ của AI (đã thu gọn)'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-400">
                    <span>
                      {localDraftExpanded ? 'Thu gọn' : 'Xem suy nghĩ'}
                    </span>
                    {localDraftExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </div>
                </button>

                {localDraftExpanded && (
                  <div className="space-y-2 border-t border-white/[0.07] px-3.5 py-3">
                    {parsedAi.steps.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {parsedAi.steps.map((step, sIdx) => {
                          const isActiveStep =
                            isStreamingCurrentPage &&
                            parsedAi.inDraftPhase &&
                            sIdx === parsedAi.steps.length - 1;
                          return (
                            <span
                              key={`${step.label}-${sIdx}`}
                              className={`inline-flex max-w-full items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] ring-1 ring-inset ${
                                isActiveStep
                                  ? 'bg-sky-500/16 font-semibold text-sky-200 ring-sky-400/32'
                                  : 'bg-white/[0.045] text-slate-300 ring-white/[0.07]'
                              }`}
                            >
                              {isActiveStep ? (
                                <ChevronRight className="h-2.5 w-2.5 shrink-0 text-sky-300" />
                              ) : (
                                <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
                              )}
                              <span className="truncate">{step.label}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                    <div
                      ref={draftPreviewRef}
                      className={`max-h-40 overflow-y-auto rounded-xl bg-[#0c1322] p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-slate-400 ring-1 ring-inset ring-white/[0.05] transition-opacity duration-700 ease-out ${
                        isStreamingCurrentPage && parsedAi.inDraftPhase
                          ? 'stream-text-breathing'
                          : 'opacity-100'
                      }`}
                    >
                      {parsedAi.draftText}
                      {isStreamingCurrentPage && parsedAi.inDraftPhase && (
                        <span
                          aria-hidden="true"
                          className="stream-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-sky-400 align-baseline"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Calm static status strip when Raw Tags are shown during streaming draft phase */}
            {showRawTags &&
              isStreamingCurrentPage &&
              parsedAi.inDraftPhase &&
              parsedAi.currentStepLabel && (
                <div className="mb-3 flex items-center gap-2 rounded-xl bg-sky-500/10 px-3 py-2 text-xs text-sky-200 ring-1 ring-inset ring-sky-400/25">
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                  <span className="truncate">
                    Đang xử lý: {parsedAi.currentStepLabel}
                  </span>
                </div>
              )}

            {/* Main Story Narrative — compiled into 1 single static sanitized HTML block (>90% fewer React nodes) */}
            {!showRawTags &&
            isStreamingCurrentPage &&
            !parsedAi.hasMainStory &&
            !lkpRendered ? (
              !parsedAi.draftText && (
                <p className="stream-text-breathing py-1 text-sm text-slate-400">
                  {genPhase === 'receiving'
                    ? 'Đang nhận dữ liệu...'
                    : 'Đang kết nối máy chủ...'}
                  <span
                    aria-hidden="true"
                    className="stream-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-sky-400 align-baseline"
                  />
                </p>
              )
            ) : (
              <div className="min-w-0 max-w-full">
                {beatSlots.openingSlot && (
                  <div className="mb-4">{beatSlots.openingSlot}</div>
                )}
                {lkpRendered ? (
                  <>
                    {lkpFatePortals.html === lkpRendered.html &&
                      lkpFatePortals.slots.map(({ index, el }) => {
                        const blocks = lkpRendered.fateBlocks[index];
                        if (!blocks) return null;
                        return createPortal(
                          <FateUiRenderer blocks={blocks} />,
                          el,
                          `lkp_fate_${turn.id}_${index}`,
                        );
                      })}
                    <div
                      ref={lkpRootRef}
                      className="lkp-render-root min-w-0 max-w-full break-words [overflow-wrap:anywhere] text-[15.5px] sm:text-[16px] leading-[1.8] text-slate-200/95 selection:bg-sky-400/25"
                      onClick={handleDelegatedProseClick}
                      dangerouslySetInnerHTML={{ __html: lkpRendered.html }}
                    />
                    {beatSlots.middleSlot && (
                      <div className="my-4">{beatSlots.middleSlot}</div>
                    )}
                  </>
                ) : mainStorySegments ? (
                  <>
                    <div className="min-w-0 max-w-full space-y-2">
                      {mainStorySegments.top.map((seg, sIdx) =>
                        seg.kind === 'fate_ui' ? (
                          <FateUiRenderer
                            key={`top_fate_${sIdx}`}
                            blocks={seg.blocks}
                          />
                        ) : (
                          <div
                            key={`top_prose_${sIdx}`}
                            className={STORY_PROSE_CONTAINER_CLASS}
                            onClick={handleDelegatedProseClick}
                            dangerouslySetInnerHTML={{ __html: seg.html }}
                          />
                        ),
                      )}
                    </div>
                    {beatSlots.middleSlot && (
                      <div className="my-4">{beatSlots.middleSlot}</div>
                    )}
                    {mainStorySegments.bottom.length > 0 && (
                      <div className="min-w-0 max-w-full space-y-2">
                        {mainStorySegments.bottom.map((seg, sIdx) =>
                          seg.kind === 'fate_ui' ? (
                            <FateUiRenderer
                              key={`bot_fate_${sIdx}`}
                              blocks={seg.blocks}
                            />
                          ) : (
                            <div
                              key={`bot_prose_${sIdx}`}
                              className={STORY_PROSE_CONTAINER_CLASS}
                              onClick={handleDelegatedProseClick}
                              dangerouslySetInnerHTML={{ __html: seg.html }}
                            />
                          ),
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div
                      className={STORY_PROSE_CONTAINER_CLASS}
                      onClick={handleDelegatedProseClick}
                      dangerouslySetInnerHTML={{ __html: mainStoryHtml.topHtml }}
                    />
                    {beatSlots.middleSlot && (
                      <div className="my-4">{beatSlots.middleSlot}</div>
                    )}
                    {mainStoryHtml.bottomHtml && (
                      <div
                        className={STORY_PROSE_CONTAINER_CLASS}
                        onClick={handleDelegatedProseClick}
                        dangerouslySetInnerHTML={{
                          __html: mainStoryHtml.bottomHtml,
                        }}
                      />
                    )}
                  </>
                )}
                {isStreamingMainStory && (
                  <span
                    aria-hidden="true"
                    className="stream-caret mt-1 inline-block h-[1em] w-[2px] bg-sky-400 align-baseline"
                  />
                )}
              </div>
            )}

            {/* Collapsible Panel: [Thế giới song song] — standalone right below the end-of-page HUD */}
            {!showRawTags && sidePanels.parallelWorldText && (
              <div className="mt-3.5 overflow-hidden rounded-xl border border-slate-800 bg-slate-950/90 md:border-cyan-400/22 md:bg-[#0e1a2b]">
                <button
                  type="button"
                  aria-expanded={parallelWorldOpen}
                  onClick={() => setParallelWorldOpen((v) => !v)}
                  className="flex w-full min-h-[42px] items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-cyan-200">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                    <span className="truncate">[Thế giới song song]</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-400">
                    <span>{parallelWorldOpen ? 'Thu gọn' : 'Mở xem'}</span>
                    {parallelWorldOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-cyan-300" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </div>
                </button>
                {parallelWorldOpen && (
                  <div className="border-t border-slate-800 px-3.5 py-3 md:border-white/[0.07]">
                    <div
                      className={STORY_PROSE_CONTAINER_CLASS}
                      onClick={handleDelegatedProseClick}
                      dangerouslySetInnerHTML={{ __html: parallelWorldHtml }}
                    />
                  </div>
                )}
              </div>
            )}

            {!(
              !showRawTags &&
              isStreamingCurrentPage &&
              !parsedAi.hasMainStory
            ) &&
              beatSlots.endingSlot && (
                <div className="mt-4">{beatSlots.endingSlot}</div>
              )}

            {/* Detailed MVU / Post-Meta Block — 0 DOM mounted when closed */}
            {showPostMeta && regexFilteredMetaText && (
              <div className="mt-4 min-w-0 max-w-full rounded-xl border border-dashed border-white/[0.12] bg-[#101828]/80 p-3 font-mono text-xs whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-slate-400">
                {regexFilteredMetaText}
              </div>
            )}

            {/* Stream Length-Limit / Interrupted Recovery Banner (keeps all streamed prose intact) */}
            {!isStreamingCurrentPage &&
              turn?.incompleteReason &&
              onContinueCurrent && (
                <div
                  role="status"
                  className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-xs ring-1 ring-inset ${
                    turn.incompleteReason === 'length'
                      ? 'bg-amber-500/12 text-amber-100 ring-amber-400/35'
                      : 'bg-sky-500/12 text-sky-100 ring-sky-400/35'
                  }`}
                >
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <div className="font-semibold">
                      {turn.incompleteReason === 'length'
                        ? 'Đã chạm giới hạn độ dài của lần gọi này — bấm Nối tiếp để viết phần còn lại'
                        : 'Luồng kết nối bị ngắt giữa chừng — toàn bộ nội dung đã stream được giữ nguyên'}
                    </div>
                    <div className="mt-0.5 text-[11px] opacity-85">
                      Hệ thống sẽ nối tiếp thẳng từ câu cuối đang dở với ngữ cảnh gọn để tiết kiệm lượt gọi thay vì làm lại từ đầu.
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={onContinueCurrent}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 shadow-sm transition-colors hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-45 whitespace-nowrap"
                    >
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                      <span>Nối tiếp đoạn dở</span>
                    </button>
                  </div>
                </div>
              )}
          </>
        )}
      </article>
    </div>
  );
}, areChatMessagePropsEqual);
