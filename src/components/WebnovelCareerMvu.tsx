import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Briefcase,
  Check,
  Coins,
  Copy,
  Feather,
  Flame,
  Gem,
  Heart,
  Landmark,
  Lightbulb,
  MessageSquareHeart,
  Sparkles,
  StickyNote,
  Tag,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { MvuSnapshot, MvuWebnovelMeta } from '../types/ark';
import {
  getWebnovelAssistantMeta,
  getWebnovelStylePackage,
} from '../data/webnovelBuiltInLorebook';
import { createDefaultWebnovelMeta } from '../utils/webnovelMvuHelper';

export interface WebnovelCareerMvuProps {
  snapshot: MvuSnapshot | null;
  mcName: string;
  mcAvatarData?: string;
  storyDateLabel?: string;
  currentPageIndex?: number;
  sourcePageIndex?: number | null;
  isLiveStream?: boolean;
  onClose: () => void;
  onInjectAction?: (text: string) => void;
}

type WebnovelTabId = 'overview' | 'novel' | 'relations';

function getAffinityTone(val: number): { bar: string; text: string } {
  if (val >= 75) {
    return {
      bar: 'bg-gradient-to-r from-emerald-500 to-teal-300',
      text: 'text-emerald-300',
    };
  }
  if (val >= 40) {
    return {
      bar: 'bg-gradient-to-r from-sky-500 to-amber-300',
      text: 'text-sky-300',
    };
  }
  if (val >= 0) {
    return {
      bar: 'bg-slate-400',
      text: 'text-slate-300',
    };
  }
  return {
    bar: 'bg-gradient-to-r from-rose-600 to-rose-400',
    text: 'text-rose-300',
  };
}

function buildPlainHudPreview(meta: MvuWebnovelMeta, assistantName: string): string {
  const mainCharsStr =
    Object.entries(meta.novel.mainCharacters || {})
      .map(([k, v]) => (v ? `${k} (${v})` : k))
      .join(' · ') || 'Đang thiết lập';
  const supportCharsStr =
    Object.entries(meta.novel.supportingCharacters || {})
      .map(([k, v]) => (v ? `${k} (${v})` : k))
      .join(' · ') || 'Chưa có';

  return [
    '✍️ [KHỞI ĐIỂM · HỒ SƠ TÁC GIẢ & SÁNG TÁC HUD]',
    `📅 Thời gian: ${meta.narrative.currentTime}`,
    `📌 Tiêu đề lượt: ${meta.narrative.title} | 💬 Lời dẫn: ${meta.narrative.lead}`,
    `👤 Tác giả: ${meta.protagonist.penName} (${meta.protagonist.fullName} · ${meta.protagonist.gender}, ${meta.protagonist.age} tuổi)`,
    `🏢 Nền tảng: ${meta.platform.contractPlatform} | 📝 Hợp đồng: ${meta.platform.contractType}`,
    `💰 Thu nhập tích lũy: ¥${meta.platform.totalIncome.toLocaleString('en-US')} tệ`,
    `🏦 Số dư khả dụng: ¥${(meta.cashBalance ?? 0).toLocaleString('en-US')} tệ | 💎 Tài sản: ${meta.assets || 'Phòng trọ thuê · Laptop làm việc'}`,
    `❤️ Quan hệ & Hẹn hò: ${meta.relationships || 'Độc thân · Chưa có mối quan hệ thân mật ngoài đời'}`,
    `📖 Tiểu thuyết: ${meta.novel.title} (${meta.novel.genre})`,
    `📊 Tiến độ: ${meta.novel.progress}`,
    `🏅 Đánh giá: ${meta.platform.workRating}`,
    `🔥 Sức hút độc giả: ${meta.platform.readerHype}`,
    `🏷️ Thẻ: ${(meta.novel.tags || []).join(' · ') || 'Đang cập nhật'}`,
    `🎭 Nhân vật chính truyện: ${mainCharsStr}`,
    `👥 Nhân vật phụ & Ghi chú: ${supportCharsStr}`,
    `💡 Gợi ý trợ lý (${assistantName}): ${meta.narrative.assistantHint}`,
  ].join('\n');
}

export const WebnovelCareerMvu: React.FC<WebnovelCareerMvuProps> = ({
  snapshot,
  mcName,
  mcAvatarData,
  storyDateLabel,
  currentPageIndex = 0,
  sourcePageIndex = null,
  isLiveStream = false,
  onClose,
  onInjectAction,
}) => {
  const [activeTab, setActiveTab] = useState<WebnovelTabId>('overview');
  const [copiedHud, setCopiedHud] = useState(false);

  const meta: MvuWebnovelMeta = useMemo(() => {
    if (snapshot?.webnovel) return snapshot.webnovel;
    return createDefaultWebnovelMeta(undefined, storyDateLabel);
  }, [snapshot, storyDateLabel]);

  const assistantMeta = useMemo(
    () => getWebnovelAssistantMeta(meta.assistantId),
    [meta.assistantId],
  );
  const stylePkg = useMemo(
    () => getWebnovelStylePackage(meta.styleId),
    [meta.styleId],
  );

  const portraitSrc = snapshot?.portraitImage || mcAvatarData || '';
  const displayPenName =
    meta.protagonist.penName?.trim() ||
    snapshot?.destiny?.name?.trim() ||
    mcName.trim() ||
    'Tác giả';

  const mainCharEntries = Object.entries(meta.novel.mainCharacters || {});
  const supportCharEntries = Object.entries(
    meta.novel.supportingCharacters || {},
  );
  const noteEntries = Object.entries(meta.novel.notes || {});
  const featuredWorkEntries = Object.entries(
    meta.platform.featuredWorks || {},
  );
  const relations = useMemo(
    () =>
      (snapshot?.relations || []).filter((r) => r?.name && !r.isDeceased),
    [snapshot?.relations],
  );

  const syncLabel = isLiveStream
    ? `Trang ${currentPageIndex + 1} · Trực tiếp`
    : sourcePageIndex !== null && sourcePageIndex >= 0
      ? sourcePageIndex === currentPageIndex
        ? `Đồng bộ Trang ${sourcePageIndex + 1}`
        : `Giữ từ Trang ${sourcePageIndex + 1}`
      : `Trang ${currentPageIndex + 1} · Khởi đầu`;

  const triggerAction = (promptText: string) => {
    if (!onInjectAction) return;
    onInjectAction(promptText);
    onClose();
  };

  const handleCopyHud = async () => {
    try {
      const text = buildPlainHudPreview(meta, assistantMeta.name);
      await navigator.clipboard.writeText(text);
      setCopiedHud(true);
      setTimeout(() => setCopiedHud(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <div
      className="fixed inset-0 z-[92] flex items-end justify-center bg-black/80 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Theo Đuổi Ước Mơ Tại Khởi Điểm — Hồ Sơ Tác Giả"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border-t border-amber-400/25 bg-[#0B1220] text-slate-100 shadow-[0_24px_72px_rgba(0,0,0,0.85)] sm:rounded-2xl sm:border"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center bg-[#090F1B] pt-2.5 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* Author Career Header */}
        <div className="border-b border-white/[0.08] bg-gradient-to-r from-[#111524] via-[#191b2e] to-[#111626] px-4 py-3.5 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-amber-400/35 bg-[#1b1f34]">
                {portraitSrc && !portraitSrc.startsWith('__cleared') ? (
                  <img
                    src={portraitSrc}
                    alt={displayPenName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Feather className="h-6 w-6 text-amber-300" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    KHỞI ĐIỂM 1.3 · TÁC GIẢ HUD
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate text-[11px] font-medium text-slate-400 tabular-nums">
                    {meta.narrative.currentTime}
                  </span>
                </div>
                <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-white sm:text-xl">
                  {displayPenName}
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300">
                  <span className="font-medium text-slate-200">
                    {meta.protagonist.fullName} ({meta.protagonist.gender},{' '}
                    {meta.protagonist.age} tuổi)
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    |
                  </span>
                  <span className="font-semibold text-sky-200">
                    {meta.platform.contractPlatform}
                  </span>
                </div>
              </div>
            </div>

            {/* Income & Cash Telemetry + Close */}
            <div className="flex shrink-0 items-start gap-2.5">
              <div className="rounded-xl border border-emerald-400/30 bg-[#102124] px-3 py-1.5 text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Số dư khả dụng
                </div>
                <div className="text-lg font-black leading-tight text-emerald-300 tabular-nums sm:text-xl">
                  ¥{(meta.cashBalance ?? 0).toLocaleString('en-US')}
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  Tích lũy: ¥{meta.platform.totalIncome.toLocaleString('en-US')}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng bảng hồ sơ tác giả"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:bg-white/[0.1] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Turn Highlight Strip */}
          <div className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-amber-200 [overflow-wrap:anywhere]">
                📌 {meta.narrative.title}
              </span>
              <span className="text-[11px] text-slate-400">
                Gói văn phong: {stylePkg.authorName}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300 [overflow-wrap:anywhere]">
              {meta.narrative.lead}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 border-b border-white/[0.08] bg-[#090F1B] text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`border-b-2 px-3 py-2.5 transition-colors ${
              activeTab === 'overview'
                ? 'border-amber-400 text-amber-200 bg-amber-500/8'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Nền tảng &amp; Thu nhập
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('novel')}
            className={`border-b-2 px-3 py-2.5 transition-colors ${
              activeTab === 'novel'
                ? 'border-sky-400 text-sky-200 bg-sky-500/8'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Tiểu thuyết &amp; Thiết lập
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('relations')}
            className={`border-b-2 px-3 py-2.5 transition-colors ${
              activeTab === 'relations'
                ? 'border-purple-400 text-purple-200 bg-purple-500/8'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Trợ lý &amp; Quan hệ
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          {activeTab === 'overview' && (
            <>
              {/* Platform & Contract Grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    <Briefcase className="h-3.5 w-3.5" />
                    <span>Hợp đồng &amp; Nền tảng</span>
                  </div>
                  <div className="mt-2 text-sm font-bold text-white [overflow-wrap:anywhere]">
                    {meta.platform.contractPlatform}
                  </div>
                  <div className="mt-1 text-xs leading-relaxed text-slate-300 [overflow-wrap:anywhere]">
                    {meta.platform.contractType}
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    <Award className="h-3.5 w-3.5" />
                    <span>Đánh giá tác phẩm</span>
                  </div>
                  <div className="mt-2 text-sm font-bold text-amber-200 [overflow-wrap:anywhere]">
                    {meta.platform.workRating}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-rose-200 [overflow-wrap:anywhere]">
                    <Flame className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>{meta.platform.readerHype}</span>
                  </div>
                </div>
              </div>

              {/* Cash Balance, Assets & Real-Life Relationships */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-emerald-400/25 bg-[#101c28] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      <Landmark className="h-3.5 w-3.5" />
                      <span>Tài chính &amp; Tài sản thực tế</span>
                    </span>
                    <span className="text-xs font-bold text-emerald-200 tabular-nums">
                      ¥{(meta.cashBalance ?? 0).toLocaleString('en-US')} tệ
                    </span>
                  </div>
                  <div className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                    <Gem className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-300" />
                    <span>
                      {meta.assets || 'Phòng trọ thuê · Laptop làm việc'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-rose-400/25 bg-[#191528] p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-300">
                    <Heart className="h-3.5 w-3.5" />
                    <span>Quan hệ &amp; Hẹn hò ngoài đời</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                    {meta.relationships ||
                      'Độc thân · Chưa có mối quan hệ thân mật ngoài đời'}
                  </p>
                </div>
              </div>

              {/* Assistant Hint */}
              <div className="rounded-xl border border-purple-400/25 bg-[#15182d] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-200">
                    <Lightbulb className="h-4 w-4 text-purple-300" />
                    Gợi ý từ {assistantMeta.codeName}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyHud}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.1]"
                  >
                    {copiedHud ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                        <span className="text-emerald-200">Đã chép HUD</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Chép HUD</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                  {meta.narrative.assistantHint}
                </p>
              </div>

              {/* Author Appearance & Style */}
              <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  <span>Phong thái tác giả &amp; Ngòi bút</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                  {meta.protagonist.appearance}
                </p>
                <div className="mt-2.5 border-t border-white/[0.07] pt-2 text-[11px] text-amber-200/90">
                  Gói văn phong đang kích hoạt: <strong>{stylePkg.label}</strong> —{' '}
                  <span className="text-slate-300">{stylePkg.summary}</span>
                </div>
              </div>

              {/* Featured Works Archive */}
              <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    <Coins className="h-3.5 w-3.5" />
                    <span>Danh sách tác phẩm tiêu biểu đã lưu</span>
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {featuredWorkEntries.length} đầu sách
                  </span>
                </div>
                {featuredWorkEntries.length > 0 ? (
                  <div className="mt-2.5 space-y-2">
                    {featuredWorkEntries.map(([title, summary]) => (
                      <div
                        key={title}
                        className="rounded-lg border border-white/[0.06] bg-[#0b1220] px-3 py-2 text-xs"
                      >
                        <div className="font-bold text-white [overflow-wrap:anywhere]">
                          《{title}》
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-300 [overflow-wrap:anywhere]">
                          {summary}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-400">
                    《{meta.novel.title}》 đang là tác phẩm hiện tại. Khi hoàn tất hoặc mở đầu sách mới, tác phẩm cũ sẽ được lưu vào tủ sách tiêu biểu tại đây.
                  </p>
                )}
              </div>

              {/* Quick Actions */}
              {onInjectAction && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      triggerAction(
                        `${displayPenName} ngồi vào bàn gõ thêm hai chương mới cho bộ 《${meta.novel.title}》, trau chuốt cao trào cuối chương rồi đẩy bản thảo lên hậu đài ${meta.platform.contractPlatform}.`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/25"
                  >
                    <Feather className="h-3.5 w-3.5" />
                    <span>Gõ chương mới &amp; Đăng bài</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerAction(
                        `${displayPenName} mở hậu đài tác giả ${meta.platform.contractPlatform} để xem số liệu sưu tầm, tỷ lệ đọc tiếp, khu bình luận độc giả và tin nhắn từ biên tập viên Mật Ong.`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 transition-colors hover:bg-sky-500/25"
                  >
                    <Flame className="h-3.5 w-3.5" />
                    <span>Mở hậu đài &amp; Khu bình luận</span>
                  </button>
                </div>
              )}
            </>
          )}

          {activeTab === 'novel' && (
            <>
              {/* Current Novel Header */}
              <div className="rounded-xl border border-sky-400/25 bg-[#10192d] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Tác phẩm đang đăng tải</span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-white [overflow-wrap:anywhere]">
                      《{meta.novel.title}》
                    </h3>
                    <div className="mt-0.5 text-xs text-sky-200">
                      Thể loại: {meta.novel.genre}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-emerald-200 [overflow-wrap:anywhere]">
                    📊 {meta.novel.progress}
                  </div>
                </div>

                {/* Tags */}
                {meta.novel.tags && meta.novel.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-slate-400" />
                    {meta.novel.tags.map((tag, i) => (
                      <span
                        key={`${tag}_${i}`}
                        className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] text-slate-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Outline */}
                <div className="mt-3 border-t border-white/[0.08] pt-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Đại cương cốt truyện
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                    {meta.novel.outline || 'Chưa cập nhật đại cương chi tiết.'}
                  </p>
                </div>
              </div>

              {/* Main & Supporting Characters */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      <Users className="h-3.5 w-3.5" />
                      <span>Nhân vật chính trong truyện</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {mainCharEntries.length}
                    </span>
                  </div>
                  {mainCharEntries.length > 0 ? (
                    <div className="mt-2.5 space-y-2">
                      {mainCharEntries.map(([name, desc]) => (
                        <div
                          key={name}
                          className="rounded-lg border border-white/[0.06] bg-[#0b1220] px-2.5 py-2 text-xs"
                        >
                          <div className="font-bold text-amber-100 [overflow-wrap:anywhere]">
                            {name}
                          </div>
                          {desc && (
                            <div className="mt-0.5 text-[11px] text-slate-300 [overflow-wrap:anywhere]">
                              {desc}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">
                      Chưa ghi nhận nhân vật chính.
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      <Users className="h-3.5 w-3.5" />
                      <span>Nhân vật phụ đã xuất hiện</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {supportCharEntries.length}
                    </span>
                  </div>
                  {supportCharEntries.length > 0 ? (
                    <div className="mt-2.5 space-y-2">
                      {supportCharEntries.map(([name, desc]) => (
                        <div
                          key={name}
                          className="rounded-lg border border-white/[0.06] bg-[#0b1220] px-2.5 py-2 text-xs"
                        >
                          <div className="font-semibold text-sky-100 [overflow-wrap:anywhere]">
                            {name}
                          </div>
                          {desc && (
                            <div className="mt-0.5 text-[11px] text-slate-300 [overflow-wrap:anywhere]">
                              {desc}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">
                      Chưa phát sinh nhân vật phụ mới.
                    </p>
                  )}
                </div>
              </div>

              {/* Active Notes / Foreshadowing (Max 8) */}
              <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    <StickyNote className="h-3.5 w-3.5" />
                    <span>Ghi chú thiết lập &amp; Phục bút (tối đa 8 mục)</span>
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {noteEntries.length}/8
                  </span>
                </div>
                {noteEntries.length > 0 ? (
                  <div className="mt-2.5 space-y-2">
                    {noteEntries.map(([key, val]) => (
                      <div
                        key={key}
                        className="rounded-lg border border-white/[0.06] bg-[#0b1220] px-3 py-2 text-xs"
                      >
                        <div className="font-semibold text-emerald-200 [overflow-wrap:anywhere]">
                          {key}
                        </div>
                        {val && (
                          <div className="mt-0.5 text-[11px] text-slate-300 [overflow-wrap:anywhere]">
                            {val}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-400">
                    Chưa có ghi chú phục bút hoặc thiết lập đặc biệt nào đang lưu.
                  </p>
                )}
              </div>
            </>
          )}

          {activeTab === 'relations' && (
            <>
              {/* Active Assistant Card */}
              <div className="rounded-xl border border-purple-400/25 bg-[#15182d] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-200">
                    <MessageSquareHeart className="h-4 w-4 text-purple-300" />
                    <span>{assistantMeta.codeName}</span>
                  </div>
                  <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-purple-200">
                    {assistantMeta.speakerPrefix}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-200">
                  {assistantMeta.personality}
                </p>
                <p className="mt-1 text-[11px] text-purple-200/90">
                  Sở trường: {assistantMeta.strengths}
                </p>
                {onInjectAction && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerAction(
                        `${displayPenName} trao đổi trực tiếp với ${assistantMeta.codeName} để bàn cách cứu nhịp chương mới và gỡ nút thắt đại cương cho 《${meta.novel.title}》.`,
                      )
                    }
                    className="mt-3 rounded-lg border border-purple-400/35 bg-purple-500/20 px-3 py-1.5 text-xs font-semibold text-purple-100 transition-colors hover:bg-purple-500/30"
                  >
                    Hỏi ý kiến {assistantMeta.name}
                  </button>
                )}
              </div>

              {/* Real-life Relationships Summary */}
              <div className="rounded-xl border border-rose-400/25 bg-[#191528] p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-300">
                  <Heart className="h-4 w-4" />
                  <span>Quan hệ &amp; Hẹn hò ngoài đời</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                  {meta.relationships ||
                    'Độc thân · Chưa có mối quan hệ thân mật ngoài đời'}
                </p>
              </div>

              {/* Editor & Contacts */}
              <div className="rounded-xl border border-white/[0.08] bg-[#111A2E] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-300">
                    <Users className="h-4 w-4" />
                    <span>Biên tập viên &amp; Quan hệ trong giới</span>
                  </h3>
                  <span className="text-xs text-slate-400 tabular-nums">
                    {relations.length} nhân vật
                  </span>
                </div>

                {relations.length > 0 ? (
                  <div className="mt-3 divide-y divide-white/[0.07]">
                    {relations.map((rel, idx) => {
                      const aff =
                        typeof rel.affinity === 'number' ? rel.affinity : 40;
                      const tone = getAffinityTone(aff);
                      const barWidth = Math.max(
                        0,
                        Math.min(100, Math.abs(aff)),
                      );
                      return (
                        <div
                          key={`${rel.name}_${idx}`}
                          className="py-3 first:pt-1 last:pb-0"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <UserCheck className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                                <span className="text-sm font-bold text-white [overflow-wrap:anywhere]">
                                  {rel.name}
                                </span>
                                {(rel.kind || rel.attitude) && (
                                  <span className="text-xs text-slate-400">
                                    · {rel.kind || rel.attitude}
                                  </span>
                                )}
                              </div>
                              {rel.statusNote && (
                                <p className="mt-1 text-xs leading-relaxed text-slate-400 [overflow-wrap:anywhere]">
                                  {rel.statusNote}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2.5">
                              <span
                                className={`text-xs font-bold tabular-nums ${tone.text}`}
                              >
                                {aff}%
                              </span>
                              {onInjectAction && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    triggerAction(
                                      `${displayPenName} nhắn tin trao đổi công việc với ${rel.name} về tiến độ ký hợp đồng, đề cử và định hướng sắp tới của 《${meta.novel.title}》.`,
                                    )
                                  }
                                  className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:border-amber-400/40 hover:text-amber-200"
                                >
                                  Nhắn tin
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                            <div
                              className={`h-full rounded-full ${tone.bar}`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-2.5 text-xs text-slate-400">
                    Chưa có nhân vật hay biên tập viên nào được ghi nhận ngoài bảng trạng thái.
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#090F1B] px-4 py-2.5 text-xs sm:px-6">
          <span className="text-slate-400">{syncLabel}</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 bg-white/[0.05] px-3.5 py-1.5 font-medium text-slate-200 transition-colors hover:bg-white/[0.1]"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
