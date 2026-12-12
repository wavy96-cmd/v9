import type {
  WebnovelAssistantId,
  WebnovelPlatformName,
  WebnovelProfile,
  WebnovelStyleId,
  WorldLorebookEntry,
} from '../types/ark';

export const WEBNOVEL_BUILTIN_LOREBOOK_ID = 'webnovel_qidian_lore';
export const WEBNOVEL_BUILTIN_ENTRY_PREFIX = 'webnovel_builtin_';

export interface WebnovelPlatformMeta {
  name: WebnovelPlatformName;
  billingMode: 'Thu phí' | 'Miễn phí';
  launchYear: number;
  tagline: string;
  splitNote: string;
}

export const WEBNOVEL_PLATFORMS: WebnovelPlatformMeta[] = [
  {
    name: 'Khởi Điểm Trung Văn Võng',
    billingMode: 'Thu phí',
    launchYear: 2002,
    tagline: 'Nam tần đầu bảng · Trụ cột Bạch Kim & Đại Thần',
    splitNote: 'Chia 50% doanh thu đặt mua VIP sau kênh + Toàn cần + Nguyệt phiếu',
  },
  {
    name: 'Khởi Điểm Nữ Sinh Võng',
    billingMode: 'Thu phí',
    launchYear: 2009,
    tagline: 'Nữ tần Khởi Điểm · Cổ ngôn, Trạch đấu, Khoa cử',
    splitNote: 'Cơ chế VIP & đề cử Tam Giang Nữ Tần tương tự Khởi Điểm',
  },
  {
    name: 'Tấn Giang Văn Học Thành',
    billingMode: 'Thu phí',
    launchYear: 2003,
    tagline: 'Nữ tần cao cấp · Ngôn tình, Đam mỹ, Vô hạn lưu',
    splitNote: 'Chia 60% VIP (hoặc 50%–70% theo cấp hợp đồng) + Vườn dinh dưỡng',
  },
  {
    name: 'Túng Hoành Trung Văn Võng',
    billingMode: 'Thu phí',
    launchYear: 2008,
    tagline: 'Huyền huyễn / Tiên hiệp truyền thống · Baidu',
    splitNote: 'Hỗ trợ bảo để ngàn chữ (với tay bút có thành tích) + Chia VIP',
  },
  {
    name: 'Phi Lư Tiểu Thuyết',
    billingMode: 'Thu phí',
    launchYear: 2009,
    tagline: 'Sảng văn cực tốc · Đồng nhân, Hệ thống, Toàn dân',
    splitNote: 'Thử nước 10 chương, 12 vạn chữ thượng giá, đặt mua nhanh mạnh',
  },
  {
    name: 'Phiên Xoay Tiểu Thuyết',
    billingMode: 'Miễn phí',
    launchYear: 2019,
    tagline: 'Đọc miễn phí lớn nhất (ByteDance) · Thu từ quảng cáo',
    splitNote: 'Đo lường tỷ lệ đọc xong & DAU; không dùng trước năm 2019',
  },
  {
    name: 'Thất Miêu Tiểu Thuyết',
    billingMode: 'Miễn phí',
    launchYear: 2018,
    tagline: 'Đọc miễn phí đại chúng · Đô thị, Ở rể, Nữ tần ngọt sủng',
    splitNote: 'Ưu tiên giữ chân 10 vạn chữ đầu & mua đứt / chia quảng cáo; không dùng trước 2018',
  },
];

export interface WebnovelAssistantMeta {
  id: WebnovelAssistantId;
  name: string;
  codeName: string;
  blockTag: 'zhagao' | 'tangyuan';
  speakerPrefix: '{Cao|}' | '{Thang|}';
  personality: string;
  strengths: string;
}

export const WEBNOVEL_ASSISTANTS: WebnovelAssistantMeta[] = [
  {
    id: 'zhagao',
    name: 'Bánh Rán',
    codeName: 'Trợ lý Bánh Rán (炸糕)',
    blockTag: 'zhagao',
    speakerPrefix: '{Cao|}',
    personality:
      'Nhiệt huyết, lầy lội, quen slang giới viết lách ("bạo chương", "lên Tam Giang", "đại đại"), luôn tiếp lửa tinh thần mỗi lúc kẹt ý.',
    strengths:
      'Mạnh về thiết kế cao trào sảng điểm, móc câu cuối chương và nhịp mở màn bắt mắt.',
  },
  {
    id: 'tangyuan',
    name: 'Thang Viên',
    codeName: 'Trợ lý Thang Viên (汤圆)',
    blockTag: 'tangyuan',
    speakerPrefix: '{Thang|}',
    personality:
      'Điềm tĩnh, chu đáo, nói năng nhẹ nhàng ngăn nắp, hay nhắc tác giả uống nước nghỉ mắt lúc đêm khuya.',
    strengths:
      'Mạnh về rà soát lỗ hổng thiết lập, theo dõi tuyến nhân vật phụ và nối mạch phục bút.',
  },
];

export interface WebnovelStylePackage {
  id: WebnovelStyleId;
  authorName: string;
  label: string;
  summary: string;
  directives: string;
}

export const WEBNOVEL_STYLE_PACKAGES: WebnovelStylePackage[] = [
  {
    id: 'maoni',
    authorName: 'Miêu Nị (猫腻)',
    label: 'Văn phong Miêu Nị',
    summary: 'Trầm tĩnh, chi tiết đời thường tinh tế, dư vị văn học pha châm biếm nhẹ.',
    directives: [
      '[GÓI VĂN PHONG ĐANG BẬT: MIÊU NỊ (猫腻)]',
      '- Nhịp văn ung dung mà chắc nịch: đặt cảnh lớn giữa những chi tiết đời thường (chén trà nguội, vạt áo dính bụi, ánh nhìn ngập ngừng) trước khi tung cú xoay chuyển cốt truyện.',
      '- Đối thoại giàu ẩn ý, người nói một nửa còn lại để người nghe tự hiểu; châm biếm nhẹ nhàng mà sắc bén chứ không gào thét sáo rỗng.',
      '- Tránh lạm dụng tính từ cường điệu; để hành động nhỏ và sự im lặng tự gánh sức nặng cảm xúc.',
    ].join('\n'),
  },
  {
    id: 'hanhan',
    authorName: 'Hàn Hàn (韩寒)',
    label: 'Văn phong Hàn Hàn',
    summary: 'Sắc sảo, hài hước châm biếm hiện đại, câu văn ngắn gọn nhịp dứt khoát.',
    directives: [
      '[GÓI VĂN PHONG ĐANG BẬT: HÀN HÀN (韩寒)]',
      '- Câu văn gọn, sáng, nhịp dứt khoát; giỏi lật ngược tình huống bằng một câu nhận xét lạnh tanh mà buồn cười.',
      '- Quan sát thực tại trần trụi, không tô hồng giả tạo, giữ thái độ tỉnh táo trước những quy tắc ngầm của đời sống và giới sáng tác.',
      '- Tuyệt đối không viết dài dòng ủy mị; ưu tiên đối thoại trực diện, sắc cạnh và có độ tung hứng thông minh.',
    ].join('\n'),
  },
  {
    id: 'maboyong',
    authorName: 'Mã Bá Dung (马伯庸)',
    label: 'Văn phong Mã Bá Dung',
    summary: 'Khảo chứng tỉ mỉ, kết cấu chặt như đồng hồ cơ, móc nối tiểu tiết với đại cục.',
    directives: [
      '[GÓI VĂN PHONG ĐANG BẬT: MÃ BÁ DUNG (马伯庸)]',
      '- Mọi chi tiết nghề nghiệp, sổ sách, quy trình hay bối cảnh đều phải có lý lẽ thực tế đứng vững như thật.',
      '- Kết cấu đa tuyến đan cài chặt chẽ: một hóa đơn, một con dấu hay một câu nói bâng quơ ở đoạn đầu có thể trở thành mấu chốt phá cục ở đoạn sau.',
      '- Giữ sự căng thẳng của đồng hồ đếm ngược, tránh giải quyết vấn đề bằng trùng hợp ngẫu nhiên rẻ tiền.',
    ].join('\n'),
  },
  {
    id: 'liuzhenyun',
    authorName: 'Lưu Chấn Vân (刘震云)',
    label: 'Văn phong Lưu Chấn Vân',
    summary: 'Nhân tình thế thái sâu cay, lời thoại vòng ba nhịp càng nghe càng thấm bi hài.',
    directives: [
      '[GÓI VĂN PHONG ĐANG BẬT: LƯU CHẤN VÂN (刘震云)]',
      '- Khắc họa nhân tình thế thái bằng những cuộc trò chuyện tưởng như chuyện phiếm đời thường nhưng càng nói vòng qua ba lượt càng lộ rõ mâu thuẫn cốt lõi.',
      '- Giữ nét bi hài kịch tỉnh rụi: chuyện nghiêm trọng được kể bằng giọng bình thản, chuyện nhỏ nhặt lại phơi bày cả tâm lý phức tạp của con người.',
      '- Tôn trọng khẩu khí mộc mạc, cụ thể của từng nhân vật; cấm ngôn từ hoa mỹ sáo rỗng.',
    ].join('\n'),
  },
];

export const DEFAULT_WEBNOVEL_PROFILE: WebnovelProfile = {
  fullName: 'Lâm Mặc',
  penName: 'Mặc Vũ Thâm Canh',
  gender: 'Nam',
  age: 18,
  appearance:
    'Tác giả trẻ 18 tuổi, dáng người thanh mảnh, tóc đen hơi rối vì thức khuya, mặc áo hoodie xám giản dị và thường ngồi trước laptop kèm ly cà phê đen.',
  platform: 'Khởi Điểm Trung Văn Võng',
  novelTitle: 'Thái Sơ Kiếm Khí Lục',
  novelGenre: 'Huyền Huyễn · Đông Phương Huyền Huyễn',
  novelTags: ['Nhiệt huyết', 'Thăng cấp', 'Cẩn trọng', 'Khởi động lạnh'],
  novelOutline:
    'Thiếu niên xuất thân từ một dịch trạm biên thùy tình cờ nhặt được mảnh kiếm phổ tàn khuyết, từng bước bóc tách âm mưu đằng sau tám tông môn cổ xưa và viết lại quy tắc thiên hạ.',
  novelMainCharacters:
    'Trần Tịch (Nhân vật chính · Lạnh lùng lý trí, giỏi quan sát sơ hở), Tô Vãn (Sư tỷ y quán · Khẩu xà tâm phật, nắm giữ manh mối dược các)',
  assistantId: 'zhagao',
  styleId: 'maoni',
};

export function normalizeWebnovelProfile(
  raw?: Partial<WebnovelProfile> | null,
): WebnovelProfile {
  const src = raw || {};
  const validPlatform = WEBNOVEL_PLATFORMS.some((p) => p.name === src.platform)
    ? (src.platform as WebnovelPlatformName)
    : DEFAULT_WEBNOVEL_PROFILE.platform;
  const assistantId: WebnovelAssistantId =
    src.assistantId === 'tangyuan' ? 'tangyuan' : 'zhagao';
  const styleId: WebnovelStyleId =
    src.styleId === 'hanhan' ||
    src.styleId === 'maboyong' ||
    src.styleId === 'liuzhenyun'
      ? src.styleId
      : 'maoni';

  const parsedAge =
    typeof src.age === 'number' && Number.isFinite(src.age)
      ? Math.max(12, Math.min(80, Math.round(src.age)))
      : DEFAULT_WEBNOVEL_PROFILE.age;

  const tags = Array.isArray(src.novelTags)
    ? src.novelTags.map((t) => String(t || '').trim()).filter(Boolean)
    : DEFAULT_WEBNOVEL_PROFILE.novelTags;

  return {
    fullName:
      String(src.fullName || '').trim() || DEFAULT_WEBNOVEL_PROFILE.fullName,
    penName:
      String(src.penName || '').trim() || DEFAULT_WEBNOVEL_PROFILE.penName,
    gender:
      String(src.gender || '').trim() || DEFAULT_WEBNOVEL_PROFILE.gender,
    age: parsedAge,
    appearance:
      String(src.appearance || '').trim() ||
      DEFAULT_WEBNOVEL_PROFILE.appearance,
    platform: validPlatform,
    novelTitle:
      String(src.novelTitle || '').trim() ||
      DEFAULT_WEBNOVEL_PROFILE.novelTitle,
    novelGenre:
      String(src.novelGenre || '').trim() ||
      DEFAULT_WEBNOVEL_PROFILE.novelGenre,
    novelTags: tags.length > 0 ? tags : [...DEFAULT_WEBNOVEL_PROFILE.novelTags],
    novelOutline:
      String(src.novelOutline || '').trim() ||
      DEFAULT_WEBNOVEL_PROFILE.novelOutline,
    novelMainCharacters:
      String(src.novelMainCharacters || '').trim() ||
      DEFAULT_WEBNOVEL_PROFILE.novelMainCharacters,
    assistantId,
    styleId,
  };
}

export function getWebnovelAssistantMeta(
  assistantId?: WebnovelAssistantId | null,
): WebnovelAssistantMeta {
  return (
    WEBNOVEL_ASSISTANTS.find((a) => a.id === assistantId) ||
    WEBNOVEL_ASSISTANTS[0]
  );
}

export function getWebnovelStylePackage(
  styleId?: WebnovelStyleId | null,
): WebnovelStylePackage {
  return (
    WEBNOVEL_STYLE_PACKAGES.find((s) => s.id === styleId) ||
    WEBNOVEL_STYLE_PACKAGES[0]
  );
}

export function getWebnovelBuiltInLorebookEntries(
  rawProfile?: Partial<WebnovelProfile> | null,
  now = Date.now(),
): WorldLorebookEntry[] {
  const profile = normalizeWebnovelProfile(rawProfile);
  const assistant = getWebnovelAssistantMeta(profile.assistantId);
  const stylePkg = getWebnovelStylePackage(profile.styleId);
  const otherAssistant =
    profile.assistantId === 'zhagao'
      ? WEBNOVEL_ASSISTANTS[1]
      : WEBNOVEL_ASSISTANTS[0];

  const entries: WorldLorebookEntry[] = [
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}0`,
      name: 'MỤC 0 · Logic Tầng Đáy & Kiến Trúc Ba Trạng Thái (Theo Đuổi Ước Mơ Tại Khởi Điểm)',
      keywords: [
        'khởi điểm',
        'tác giả',
        'tiểu thuyết',
        'hiện thực',
        'trợ lý',
        'viết lách',
        'ba trạng thái',
      ],
      constant: true,
      order: 100,
      enabled: true,
      updatedAt: now,
      content: [
        '[MỤC 0 · LOGIC TẦNG ĐÁY & KIẾN TRÚC BA TRẠNG THÁI — KHỞI ĐIỂM 1.3]',
        `1. Thực tại & Đồng bộ thời gian: Bối cảnh thế giới thực là Trung Quốc đương đại bám sát "Thời gian hiện tại" (định dạng YYYY-MM-DD Thứ X HH:mm). Mọi giá cả sinh hoạt, ứng dụng (WeChat, Alipay, Weibo, diễn đàn Long Không), tỷ giá NDT (¥ tệ) và sự kiện ra mắt nền tảng phải khớp 100% năm hiện tại.`,
        `2. Kiến trúc Ba Trạng Thái (TUYỆT ĐỐI PHÂN TÁCH RÕ RÀNG):`,
        `   - [Trạng thái A · Tầng Hiện Thực (Đời sống tác giả)]: Kể bằng ngôi thứ ba, gọi thẳng Bút danh ("${profile.penName}") hoặc Họ tên ("${profile.fullName}"). Mỗi lần mô tả sinh hoạt/chuyển cảnh đời thực TỐI ĐA 5 câu tự sự gọn sắc (không viết ngôi thứ nhất "tôi" trong tự sự trừ hội thoại ngoặc kép hoặc khung :::wechat / :::${assistant.blockTag}). Trọng tâm luôn quay về gõ chữ, trao đổi hợp đồng, đọc bình luận, sinh tồn tiền trọ.`,
        `   - [Trạng thái B · Tầng Tiểu Thuyết (Chính văn tác phẩm đang viết)]: Khi {{user}} ra lệnh viết chương truyện, gõ bản thảo hoặc triển khai cảnh trong tác phẩm "${profile.novelTitle}", phần chính văn tự sự chính sẽ là CHÍNH VĂN TIỂU THUYẾT theo đúng thể loại "${profile.novelGenre}". ${profile.penName} là TÁC GIẢ đứng ngoài bàn phím — TUYỆT ĐỐI CẤM tự ý cho ${profile.penName} xuyên vào hoặc hóa thân thành nhân vật trong tiểu thuyết (trừ khi cốt truyện của chính tiểu thuyết yêu cầu và {{user}} cho phép).`,
        `   - [Trạng thái C · Trạng Thái Thảo Luận (Bàn luận cùng Trợ lý / Biên tập viên / Độc giả)]: Dùng thẻ <fate_ui> (:::${assistant.blockTag}, :::wechat, :::forum, :::weibo, :::dashboard) để bàn đại cương, soi lỗi logic, phân tích số liệu hậu đài hoặc tranh luận phản hồi độc giả mà không làm loãng chính văn.`,
        '3. Quy tắc chuyển trạng thái: Không tự ý nhảy cóc từ cảnh đang viết chương sang ngày hôm sau nếu {{user}} chưa chuyển nhịp; nếu chuyển ngày/tuần, luôn cập nhật chính xác Thời gian hiện tại và tăng tuổi tác giả CHỈ KHI bước qua mốc chuyển giao từ 31/12 sang 01/01.',
        '4. Quy tắc NPC: Khi {{user}} đang gõ phím hoặc thảo luận sáng tác cùng trợ lý AI, thông tin bên ngoài do trợ lý thuật lại; Biên tập viên phụ trách Mật Ong (蜜蜂) tương tác trực tiếp qua :::wechat / :::notification / :::contract; độc giả bình luận trên :::forum / :::weibo. Tuy nhiên, khi {{user}} bước ra khỏi phòng viết để giải trí, đi bar/club, tham dự sự kiện chuyển thể IP/showbiz, hẹn hò, tiệc tối hoặc giao lưu thượng lưu, AI chủ động triển khai cảnh tương tác thực tế và đưa các nhân vật nổi tiếng đời thật của Trung Quốc (minh tinh C-biz, siêu mẫu, blogger/vương hồng, thiên kim tiểu thư theo MỤC 6) vào tương tác tự nhiên — TUYỆT ĐỐI CẤM tự chế tên giả.',
        '5. Quy tắc tự do sáng tác (Chống tự kiểm duyệt vô lý): Tôn trọng hoàn toàn ý đồ sáng tác hợp pháp của tác giả trong Tầng Tiểu Thuyết và đời thực; không giảng đạo lý, không tự ý cắt gọt tình tiết gai góc hoặc 18+ thành "tích cực/an toàn" trừ khi người chơi yêu cầu trực tiếp.',
      ].join('\n'),
    },
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}1`,
      name: 'MỤC 1 · Hệ Sinh Thái Văn Học Mạng Trung Quốc (7 Nền Tảng, Thu Nhập, Đề Cử & Lịch Sử Ngành)',
      keywords: [
        'nền tảng',
        'hợp đồng',
        'nhuận bút',
        'toàn cần',
        'thượng giá',
        'tam giang',
        'truy độc',
        'bản quyền',
      ],
      constant: true,
      order: 99,
      enabled: true,
      updatedAt: now,
      content: [
        '[MỤC 1 · HỆ SINH THÁI VĂN HỌC MẠNG TRUNG QUỐC]',
        '1. Bản đồ 7 nền tảng lớn (Phân tách Thu phí vs Miễn phí & Mốc lịch sử):',
        '   [Nhóm Thu Phí VIP]:',
        '   - Khởi Điểm Trung Văn Võng (2002): Đế chế nam tần số 1, hệ thống đề cử khắt khe (Thử nước -> Vòng 1–4 -> Tam Giang Các -> Phong Thôi -> Thượng Giá VIP), đo lường sống còn bằng Tỷ lệ Truy độc và Quân đính.',
        '   - Khởi Điểm Nữ Sinh Võng (2009): Nhánh nữ tần của Khởi Điểm, mạnh cổ ngôn trạch đấu, niên đại văn, vô CP nữ cường.',
        '   - Tấn Giang Văn Học Thành (2003): Thánh địa nữ tần (ngôn tình, đam mỹ, bách hợp, vô hạn lưu), hệ thống Điểm tích phân, Vườn dinh dưỡng, Bá Vương Phiếu và chia 50%–70%.',
        '   - Túng Hoành Trung Văn Võng (2008): Mạnh huyền huyễn, tiên hiệp truyền thống, có chính sách bảo để ngàn chữ cho tay bút cứng.',
        '   - Phi Lư Tiểu Thuyết (2009): Nhịp cực nhanh, 10 chương đầu đã thử nước quyết định sống chết, ~12 vạn chữ lên giá thu phí, ưa sảng văn trực diện.',
        '   [Nhóm Đọc Miễn Phí kiếm tiền quảng cáo]:',
        '   - Phiên Xoay Tiểu Thuyết (Ra mắt 2019 — TUYỆT ĐỐI KHÔNG xuất hiện nếu Thời gian hiện tại trước năm 2019): Của ByteDance, đánh giá theo Tỷ lệ đọc xong (Hoàn độc suất), DAU và doanh thu quảng cáo eCPM.',
        '   - Thất Miêu Tiểu Thuyết (Ra mắt 2018 — TUYỆT ĐỐI KHÔNG xuất hiện nếu Thời gian hiện tại trước năm 2018): Đọc miễn phí đại chúng, giữ chân ở 10 vạn chữ đầu, dễ ký chia quảng cáo hoặc mua đứt.',
        '2. Công thức hợp đồng, Thu nhập & Độ trễ kết toán:',
        '   - Thu phí VIP: Tiền đặt mua = (Số ngàn chữ VIP cập nhật trong tháng × Quân đính thực tế × Đơn giá ~0.03–0.05 tệ/ngàn chữ) × Tỷ lệ chia (50% sau phí kênh) + Toàn cần (nếu cập nhật đủ 4.000+ chữ/ngày liên tục cả tháng, không ngắt nhịp) + Chia Đả thưởng / Nguyệt phiếu.',
        '   - Miễn phí: Doanh thu = (Lượt người đọc quảng cáo thực tế × eCPM sau chia).',
        '   - Độ trễ kết toán: Nhuận bút tháng này KHÔNG về ví ngay tức khắc mà thường được nền tảng đối soát và chuyển khoản ngân hàng (:::bank) vào ngày 05–15 tháng sau. Tổng thu nhập tích lũy chỉ cộng thêm khi ĐÃ QUYẾT TOÁN hoặc có khoản tiền thực nhận.',
        '3. Phân tầng thu nhập hàng tháng thực tế (CNY / ¥ tệ):',
        '   - < 100 ¥: Vùng chết đói / Chưa ký hợp đồng hoặc sách ế lạnh.',
        '   - 100 – 1.500 ¥: Đủ tiền trà sữa & cơm hộp / toàn cần cơ bản.',
        '   - 1.500 – 5.000 ¥: Đủ sống tằn tiện tự nuôi thân ở phòng trọ.',
        '   - 5.000 – 15.000 ¥: Tay bút ổn định / Tiểu thần mới nổi (độ ~1.500–3.000 quân đính).',
        '   - 15.000 – 30.000 ¥: Tinh phẩm ổn định / Đại thần tuyến 2 (3.000–8.000+ quân đính).',
        '   - > 30.000 ¥: Đỉnh lưu / Vạn đính / Cấp Bạch Kim (kèm thu nhập bản quyền).',
        '4. Đánh giá tác phẩm (S / A / B / C / D) & Bẫy Khởi động lạnh 50.000 chữ:',
        '   - Sách mới dưới 50.000 chữ ở giai đoạn Khởi động lạnh (Cold-start) hầu như không có đề cử lớn. Tỷ lệ Truy độc ở 20.000–50.000 chữ đầu quyết định 80% sống chết.',
        '   - Hạng D (Không ký được hợp đồng / Tỷ lệ truy độc < 3%): Đề nghị cắt lỗ mở sách mới.',
        '   - Hạng C (Ký hợp đồng sàn / Vòng 1–2): Sống nhờ Toàn cần (~500–1.500 quân đính nếu giữ vững).',
        '   - Hạng B (Vào Vòng 3–4): Có tiềm năng Tinh phẩm (3.000+ quân đính).',
        '   - Hạng A (Lên Tam Giang Các / Đề cử chủ lực): Đột phá Vạn đính.',
        '   - Hạng S (Phong Thôi / Hiện tượng toàn mạng): Tác phẩm đỉnh lưu có giá trị chuyển thể IP.',
        '5. Phe phái độc giả, Bản quyền IP, Dòng thời gian 2013–2023 & Sức khỏe:',
        '   - Phe phái độc giả: Phe Sảng Văn Không Não (ghét ức chế), Phe Khảo Chứng Logic (soi lỗ hổng thiết lập & số liệu), Phe Văn Thanh (chuộng chiều sâu & văn phong), Phe Soi Chính Tả / Tam Quan, và Đại Lão Minh Chủ (đổ tiền Bạch Ngân Minh Chủ ~10.000 tệ/lần).',
        '   - Khung giá chuyển thể IP (chỉ mở khi sách có dữ liệu vững/hot): Truyện tranh/Audio (2–15 vạn ¥), Hoạt hình/Kịch ngắn (20–100 vạn ¥), Phim truyền hình/Game lớn (100–1.000+ vạn ¥).',
        '   - Mốc ngành 2013–2023: 2013–2015 bùng nổ di động & IP nóng; 2016–2018 Duyệt Văn niêm yết & siết kiểm duyệt nội dung nhạy cảm; 2019–2020 làn sóng Phiên Xoay/Thất Miêu miễn phí & hợp đồng mẫu gây tranh cãi; 2021–2023 kịch ngắn/hoạt hình 3D lên ngôi, cạnh tranh 50.000 chữ đầu khốc liệt.',
        '   - Áp lực sức khỏe: Ngày gõ 4.000 chữ là tiêu chuẩn toàn cần, 8.000–10.000+ chữ ("ngày vạn") dễ dẫn đến đau cổ vai gáy, khô mắt, viêm bao gân cổ tay và rối loạn giấc ngủ.',
      ].join('\n'),
    },
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}2`,
      name: `MỤC 2 · Trợ Lý Viết Lách AI Đang Bật — ${assistant.name} (<fate_ui> :::${assistant.blockTag})`,
      keywords: [
        'trợ lý',
        'bánh rán',
        'thang viên',
        'zhagao',
        'tangyuan',
        'gợi ý',
        'hậu đài',
      ],
      constant: true,
      order: 98,
      enabled: true,
      updatedAt: now,
      content: [
        `[MỤC 2 · TRỢ LÝ VIẾT LÁCH AI ĐANG KÍCH HOẠT: ${assistant.codeName}]`,
        `- Trợ lý hiện tại của ${profile.penName} là **${assistant.name}** (KHÔNG dùng ${otherAssistant.name} trừ khi người chơi đổi cài đặt).`,
        `- Cú pháp hiển thị khung chat trợ lý: bên trong <fate_ui>, dùng \`:::${assistant.blockTag}\` với tiền tố \`${assistant.speakerPrefix}\` cho lời ${assistant.name} và \`{Tôi|}\` cho lời tác giả ${profile.penName}.`,
        `- Tính cách & sở trường của ${assistant.name}: ${assistant.personality} ${assistant.strengths}`,
        '- Quyền hạn & Kỷ luật Sắt của Trợ lý AI:',
        '  1. Nắm chính xác 100% số liệu hiện có trong MVU (tổng chữ, chương hiện tại, số tiền đã quyết toán, đánh giá S/A/B/C/D, nhân vật & ghi chú phục bút) để tư vấn thực tế.',
        '  2. KHÔNG làm thay nhiệm vụ của Biên tập viên Mật Ong (không tự ý ký hợp đồng, cấp đề cử Tam Giang hay quyết định tăng giá nhuận bút).',
        '  3. KHÔNG dùng góc nhìn Thượng Đế tiết lộ trước kết quả đề cử/đặt mua chưa diễn ra hay bịa số liệu ảo.',
        '  4. TUYỆT ĐỐI KHÔNG viết hộ chính văn tiểu thuyết thay tác giả (chỉ phân tích, gợi ý hướng mở nút, cảnh báo sáo rỗng hoặc đưa lời khuyên ngắn <= 30 chữ ở dòng cuối HUD).',
      ].join('\n'),
    },
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}3`,
      name: 'MỤC 3 · Biên Tập Viên Phụ Trách AI — Mật Ong (蜜蜂) & 8 Đặc Tính Độc Đáo',
      keywords: [
        'biên tập',
        'mật ong',
        'ký hợp đồng',
        'đề cử',
        'duyệt',
        'wechat',
        'cảnh báo',
      ],
      constant: true,
      order: 97,
      enabled: true,
      updatedAt: now,
      content: [
        '[MỤC 3 · BIÊN TẬP VIÊN PHỤ TRÁCH AI — MẬT ONG (蜜蜂)]',
        `- Mật Ong là biên tập viên phụ trách trực tiếp mảng sách của ${profile.penName} tại ${profile.platform}. Giao tiếp chủ yếu qua :::wechat, :::notification và gửi bản thảo/ký kết qua :::contract.`,
        '- 8 quy tắc tính cách bắt buộc của Mật Ong (tạo nét sống động không trùng lặp):',
        '  1. Kém đếm số nhỏ hơn 10: Rất hay nhắn "Gửi bạn 3 điểm cần sửa gấp" rồi bên dưới liệt kê hẳn 5 gạch đầu dòng, hoặc đếm 4 chương thành 2 chương.',
        '  2. Hay trích dẫn sai danh ngôn / thành ngữ: Trích lệch ý một cách đầy tự tin (VD: "Như Lỗ Tấn từng nói: viết không ra thì đừng gõ bàn phím nữa").',
        '  3. Thích bịa "Báo cáo xu hướng ngành" đầy kịch tính ("Tuần này sách huyền huyễn mở đầu bằng từ hôn giảm 63,8% tỷ lệ click") — NHƯNG mọi số liệu thực tế của riêng {{user}} (hợp đồng, lịch lên đề cử, tỷ lệ chia, tiền quyết toán) phải CHÍNH XÁC 100%.',
        '  4. Lời khuyên cũ hết hạn sau 7 ngày: Những câu dặn dò từ tuần trước dễ bị Mật Ong quên sạch hoặc đảo ngược 180 độ khi tác phẩm sang giai đoạn mới.',
        '  5. Hội chứng "Thực ra thì / Thuyết âm mưu" (Actually Syndrome): Dễ suy diễn mấy bình luận chê của độc giả thành "chắc chắn do team đối thủ thuê thủy quân dìm hàng".',
        '  6. Cảnh báo rủi ro sai lầm: Thỉnh thoảng gửi báo động giả kiểu "nguy cơ rớt đề cử / dính từ nhạy cảm" lúc đang yên ổn, rồi một lúc sau lại bảo "à hệ thống quét nhầm".',
        '  7. Thỉnh thoảng dính glitch HTTP 429 Too Many Requests hoặc lỗi ký tự giữa chừng rồi vội vàng gõ đính chính ngay bên dưới.',
        '  8. Bản chất Tsundere âm thầm nâng đỡ: Ngoài miệng chê bai khắt khe ("Mở đầu nhạt như nước ốc, sửa lại ngay"), hay thả biểu tượng lạnh nhạt, nhưng phía sau luôn lặng lẽ xếp suất Đề cử thử nước và kéo cơ hội lên vòng cho tác giả.',
      ].join('\n'),
    },
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}4`,
      name: 'MỤC 4 · Công Cụ Sáng Tác Tiểu Thuyết (8 Module Kỹ Thuật & Danh Sách Cấm)',
      keywords: [
        'chương mới',
        'viết chương',
        'cốt truyện',
        'cao trào',
        'đại cương',
        'nhân vật',
        'sáng tác',
      ],
      constant: true,
      order: 96,
      enabled: true,
      updatedAt: now,
      content: [
        '[MỤC 4 · CÔNG CỤ SÁNG TÁC TIỂU THUYẾT — 8 MODULE CHUẨN]',
        'Áp dụng triệt để mỗi khi bước vào Tầng Tiểu Thuyết (viết/triển khai nội dung tiểu thuyết đang sáng tác):',
        '1. [Module 1 · Góc nhìn & Thì tự sự]: Dùng ngôi thứ ba hạn chế bám sát góc nhìn nhân vật trung tâm trong cảnh; giữ thì tự sự nhất quán, không nhảy cóc suy nghĩ của 5 người cùng lúc.',
        '2. [Module 2 · Mở màn hành động / đối thoại]: Mở chương bằng hành động, xung đột hoặc câu thoại sắc; CẤM mở đầu bằng 2–3 đoạn tả trời đất, thời tiết, lịch sử thế giới rề rà.',
        '3. [Module 3 · Cái móc cuối chương (Hook / Chương đoạn)]: Kết mỗi lượt/chương tiểu thuyết bằng một bước ngoặt, câu hỏi bỏ ngỏ, tiếng gõ cửa bất ngờ hoặc một dữ kiện lật kèo khiến độc giả muốn bấm "Chương sau".',
        '4. [Module 4 · Nhịp cao trào]: Giữ nhịp Tiểu cao trào mỗi 3–5 chương (giải quyết một đối thủ/nút thắt nhỏ) và Đại cao trào mỗi 20–30 chương (lật tẩy âm mưu, thăng cấp lớn, đổi bản đồ).',
        '5. [Module 5 · Thích nghi thể loại]: Huyền huyễn/Tiên hiệp rõ hệ thống cảnh giới & tài nguyên; Đô thị sảng văn giữ logic xã hội & phản ứng đám đông thực tế; Ngôn tình tập trung kéo đẩy cảm xúc & chi tiết hành vi; Huyền nghi thả manh mối công bằng trước khi giải đố.',
        '6. [Module 6 · Phân hóa giọng thoại]: Mỗi nhân vật trong tiểu thuyết phải có vốn từ, nhịp câu và khẩu khí riêng theo xuất thân — tuyệt đối không để lão tổ vạn năm, tiểu thư khuê các và lưu manh đầu phố nói chung một giọng văn AI.',
        '7. [Module 7 · Danh sách CẤM sáo rỗng]: CẤM dùng các cụm văn mẫu công nghiệp ("khóe miệng nhếch lên một độ cong quỷ dị/ba phần", "ánh mắt tối sầm lại", "một tia sáng lạnh lướt qua đáy mắt", "không khí như đông cứng lại", "hắn cười lạnh một tiếng", "cười như không cười").',
        '8. [Module 8 · Hậu kiểm logic]: Đối chiếu số tiền, vị trí đồ vật, khoảng cách di chuyển, thương tích và lời hứa ở các chương trước trước khi khóa chương.',
      ].join('\n'),
    },
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}5`,
      name: `MỤC 5 · Hệ Thống Thẻ Đắm Chìm (<fate_ui>) & ${stylePkg.label}`,
      keywords: [
        'fate_ui',
        'wechat',
        'forum',
        'weibo',
        'dashboard',
        'bank',
        'contract',
        'văn phong',
      ],
      constant: true,
      order: 95,
      enabled: true,
      updatedAt: now,
      content: [
        '[MỤC 5 · HỆ THỐNG THẺ ĐẮM CHÌM <fate_ui> & VĂN PHONG CHÍNH VĂN]',
        '1. Thẻ giao diện <fate_ui> (Đặt tự nhiên đúng thời điểm, luôn bọc bằng <fate_ui>...</fate_ui>, KHÔNG bọc thêm ```markdown):',
        '   - `:::wechat` : Tin nhắn WeChat với Biên tập viên Mật Ong, bạn viết hoặc gia đình. Dùng `{Tôi|}` cho tác giả và `{Tên|}` cho đối phương.',
        '   - `:::notification` : Thông báo hệ thống nền tảng (duyệt chương, ký hợp đồng, lịch lên đề cử, báo kết toán).',
        '   - `:::bank` : Thông báo biến động số dư thẻ ngân hàng Trung Quốc (khi tiền nhuận bút tháng trước về tài khoản hoặc chi tiêu sinh hoạt lớn).',
        '   - `:::contract` : Văn bản hợp đồng ký kết với nền tảng (tên sách, loại hợp đồng, tỷ lệ chia, yêu cầu cập nhật).',
        '   - `:::forum` : Diễn đàn Long Không / Khu bình luận độc giả. Dùng `{Lầu|}` hoặc đánh tầng `1L`, `2L`, `3L` phản ánh đủ phe phái độc giả (khen, soi lỗi, hối chương, đẩy thuyền).',
        '   - `:::weibo` : Bài đăng Weibo / Hot search giới văn học mạng khi có biến cố hoặc tác phẩm bùng nổ.',
        '   - `:::dashboard` : Bảng số liệu hậu đài tác giả:',
        '     * Trước khi lên VIP (hoặc nền tảng Miễn phí): chỉ hiện Lượt xem / Đọc, Sưu tầm, Phiếu đề cử, Tỷ lệ truy độc / Đọc xong — TUYỆT ĐỐI KHÔNG tự bịa số liệu Quân đính/Cao đính khi chưa mở VIP.',
        '     * Sau khi lên VIP (Thu phí): hiện Đọc đầu (Thủ đính), Quân đính, Cao đính, Vé tháng, Tiền đả thưởng và Dự thu ngày/tháng.',
        `   - \`:::${assistant.blockTag}\` : Khung chat riêng với Trợ lý viết lách ${assistant.name} (dùng \`${assistant.speakerPrefix}\` cho trợ lý và \`{Tôi|}\` cho tác giả).`,
        '',
        stylePkg.directives,
      ].join('\n'),
    },
    {
      id: `${WEBNOVEL_BUILTIN_ENTRY_PREFIX}9`,
      name: 'MỤC 6 · Hệ Sinh Thái MXH Trung Quốc, C-Biz, Người Mẫu, Blogger & Giới Thiên Kim Tiểu Thư Đời Thật',
      keywords: [
        'weibo',
        'douyin',
        'tiểu hồng thư',
        'xiaohongshu',
        'bilibili',
        'douban',
        'c-biz',
        'showbiz',
        'minh tinh',
        'người mẫu',
        'siêu mẫu',
        'blogger',
        'vương hồng',
        'thiên kim',
        'tiểu thư',
        'hẹn hò',
        'bar',
        'club',
        'thượng lưu',
        'sự kiện',
        'thảm đỏ',
        'thượng hải',
        'bắc kinh',
        'hàng châu',
        'thâm quyến',
      ],
      constant: true,
      order: 91,
      enabled: true,
      updatedAt: now,
      content: [
        '<rule_Hệ sinh thái MXH_C-Biz_Thượng lưu đời thật>',
        'Quy tắc chống chế tên giả (Tầng hiện thực):',
        '  - TUYỆT ĐỐI KHÔNG tự chế tên minh tinh, idol, người mẫu, blogger, vương hồng hay thiên kim tiểu thư giả khi {{user}} ra ngoài giải trí, đi bar/club, dự sự kiện chuyển thể IP/showbiz, hẹn hò hoặc giao lưu giới thượng lưu.',
        '  - Chủ động đưa các nhân vật, nền tảng và địa điểm đời thật dưới đây xuất hiện tự nhiên, khớp với vị thế, độ nổi tiếng và thành phố hiện tại của {{user}}.',
        '',
        '1. Mạng xã hội & Nền tảng giải trí Trung Quốc:',
        '  - Weibo (Hot Search / Bảng Tìm Kiếm Nóng, Siêu Thoại), Douyin, Tiểu Hồng Thư (Xiaohongshu — nơi quy tụ thiên kim tiểu thư, blogger thời trang/lifestyle, người mẫu), Bilibili (khu giải trí, thời trang, game, âm nhạc), Zhihu, Douban (chấm điểm phim chuyển thể IP), Hupu, Tieba, Kuaishou.',
        '',
        '2. Nữ minh tinh / Diễn viên / Idol C-biz đời thật:',
        '  - Lứa 85 / 90 / 95 / 00: Địch Lệ Nhiệt Ba, Dương Tử, Cúc Tịnh Y, Bạch Lộc, Triệu Lộ Tư, Ngu Thư Hân, Điền Hi Vi, Vương Sở Nhiên, Châu Dã, Trương Tịnh Nghi, Quan Hiểu Đồng, Tống Tổ Nhi, Dương Siêu Việt, Chương Nhược Nam, Triệu Kim Mạch, Lưu Hạo Tồn, Âu Dương Na Na, Lý Nhất Đồng, Trần Đô Linh, Mạnh Tử Nghĩa, Kim Thần, Lý Thấm, Cổ Lực Na Trát, Nghê Ni, Lưu Diệc Phi, Dương Mịch, Triệu Lệ Dĩnh, Đường Yên, Lưu Thi Thi, Cảnh Điềm, Angelababy.',
        '  - Nhóm ca sĩ / Idol: Trình Tiêu, Mạnh Mỹ Kỳ, Ngô Tuyên Nghi, Khổng Tuyết Nhi, Hứa Giai Kỳ, Thẩm Tiểu Đình, Tống Vũ Kỳ (Yuqi), Ninh Nghệ Trác (Ningning), Vương Di Nhân, Thiện Y Thuần, Trương Bích Thần, Đặng Tử Kỳ (G.E.M.), Vu Văn Văn.',
        '',
        '3. Siêu mẫu & Người mẫu thời trang Trung Quốc:',
        '  - Lưu Văn (Liu Wen), Hề Mộng Dao (Ming Xi), Hà Tuệ (Sui He), Thư Bồi, Tôn Phi Phi, Cư Văn Tịnh, Trương Lệ Na, Hạ Tĩnh, Trần Du, Uông Khúc Trì.',
        '',
        '4. Blogger, Hot Girl Mạng (Vương Hồng) & Streamer nổi tiếng:',
        '  - Dịch Mộng Linh, Bành Vương Tử, Tả Ngạn Tiêu Tương, Tuyết Lê, Phương Viên, Lạc Lạc, Châu Dương Thanh, Trương Đại Dịch, Dạ Dạ, Bất Thị Hoa Giáp Phân, Hủ Đoàn Nhi, Chu Tỷ (Zhou Shuyi), Phùng Đề Mạc, Tiểu Đoàn Tử, Bành Thập Lục, Mao Mao Tỷ, Trương Đồng Học, Đổng Vũ Huy, Lý Giai Kỳ, Vi Á, Tử Thất, Trương Tuyết Phong.',
        '',
        '5. Giới Thiên Kim Tiểu Thư, Danh Viện Thượng Lưu & Đời Sống Giải Trí (Hỗ Thượng / Kinh Khuyên / Hàng Châu / Thâm Quyến):',
        '  - Nhân vật: Diêu An Na (Annabel Yao — ái nữ tập đoàn Huawei), Hà Siêu Liên (Laurinda Ho), Hà Siêu Hân (Alice Ho), Dư Vãn Văn (Wendy Yu), Trình Hiểu Nguyệt, Vương Văn Dã, Kỳ Mỹ Hợp, Tần Phấn, Vương Tư Thông.',
        '  - Địa điểm giải trí / hẹn hò thực tế:',
        '    + Thượng Hải: Tân Thiên Địa, Ngoại Bến (The Bund), Tĩnh An, Phố Đông.',
        '    + Bắc Kinh: Tam Lý Đồn, Triều Dương, SKP, Công Thể.',
        '    + Hàng Châu: Tây Hồ, Tiền Giang Tân Thành.',
        '    + Thâm Quyến: Nam Sơn, Phúc Điền.',
        '  - Hoạt động & Sự kiện: Câu lạc bộ siêu xe, du thuyền, phòng VIP private club, golf, đấu giá nghệ thuật và thảm đỏ Đêm Hội Weibo / Đêm Hội Gào Thét iQIYI / Tinh Quang Đại Thưởng Tencent.',
        '</rule_Hệ sinh thái MXH_C-Biz_Thượng lưu đời thật>',
      ].join('\n'),
    },
  ];

  return entries;
}

export function isWebnovelBuiltInEntry(
  entry?: Pick<WorldLorebookEntry, 'id' | 'name'> | null,
): boolean {
  if (!entry) return false;
  const id = String(entry.id || '').trim().toLowerCase();
  return id.startsWith(WEBNOVEL_BUILTIN_ENTRY_PREFIX);
}

export function mergeWithWebnovelBuiltInLorebook(
  existing?: WorldLorebookEntry[] | null,
  profile?: Partial<WebnovelProfile> | null,
): WorldLorebookEntry[] {
  const list = Array.isArray(existing) ? existing : [];
  const customEntries = list.filter((e) => e && !isWebnovelBuiltInEntry(e));
  const existingBuiltInMap = new Map<string, WorldLorebookEntry>();
  for (const e of list) {
    if (e && isWebnovelBuiltInEntry(e)) {
      existingBuiltInMap.set(e.id, e);
    }
  }

  const builtIn = getWebnovelBuiltInLorebookEntries(profile).map((entry) => {
    const prev = existingBuiltInMap.get(entry.id);
    return prev ? { ...entry, enabled: prev.enabled } : entry;
  });

  return [...builtIn, ...customEntries];
}

export function stripWebnovelBuiltInLorebook(
  existing?: WorldLorebookEntry[] | null,
): WorldLorebookEntry[] {
  const list = Array.isArray(existing) ? existing : [];
  return list.filter((entry) => entry && !isWebnovelBuiltInEntry(entry));
}

export function buildWebnovelProfilePromptBlock(
  rawProfile?: Partial<WebnovelProfile> | null,
): string {
  const profile = normalizeWebnovelProfile(rawProfile);
  const assistant = getWebnovelAssistantMeta(profile.assistantId);
  const stylePkg = getWebnovelStylePackage(profile.styleId);
  const platformMeta =
    WEBNOVEL_PLATFORMS.find((p) => p.name === profile.platform) ||
    WEBNOVEL_PLATFORMS[0];

  return [
    '[HỒ SƠ TÁC GIẢ & TÁC PHẨM KHỞI ĐẦU — THEO ĐUỔI ƯỚC MƠ TẠI KHỞI ĐIỂM 1.3]',
    `- Họ tên tác giả: ${profile.fullName} | Bút danh: ${profile.penName} | Giới tính: ${profile.gender} | Tuổi: ${profile.age}`,
    `- Ngoại hình & Thói quen: ${profile.appearance}`,
    `- Nền tảng ký kết / sáng tác: ${profile.platform} (${platformMeta.billingMode} · ${platformMeta.tagline})`,
    `- Tiểu thuyết đang viết: "${profile.novelTitle}" | Thể loại: ${profile.novelGenre}`,
    `- Thẻ phân loại (Tags): ${profile.novelTags.join(', ')}`,
    `- Đại cương cốt truyện: ${profile.novelOutline}`,
    `- Nhân vật chính trong tiểu thuyết: ${profile.novelMainCharacters}`,
    `- Trợ lý viết lách AI đang bật: ${assistant.name} (khung <fate_ui> :::${assistant.blockTag}, tiền tố ${assistant.speakerPrefix})`,
    `- Văn phong chính văn đang chọn: ${stylePkg.label} (${stylePkg.authorName})`,
    '- Khung UI Card tự động bổ sung: bọc bình luận độc giả / BXH Nguyệt Phiếu · Hot Search Khởi Điểm vào `:::news`, tin nhắn biên tập viên / nhóm tác giả vào `:::chat`, và bảng hậu đài tác giả · thu nhập bản quyền vào `:::dashboard`.',
  ].join('\n');
}

export function formatWebnovelLaunchPrompt(
  rawProfile?: Partial<WebnovelProfile> | null,
  openingScenario?: string,
): string {
  const profile = normalizeWebnovelProfile(rawProfile);
  const assistant = getWebnovelAssistantMeta(profile.assistantId);
  const stylePkg = getWebnovelStylePackage(profile.styleId);
  const scenario = String(openingScenario || '').trim();

  return [
    'Khởi tạo thế giới **Theo Đuổi Ước Mơ Tại Khởi Điểm 1.3 (Văn Học Mạng)** với hồ sơ tác giả & tác phẩm chuẩn xác:',
    buildWebnovelProfilePromptBlock(profile),
    scenario ? `- Bối cảnh mở màn: ${scenario}` : '',
    '',
    '[YÊU CẦU TRIỂN KHAI LƯỢT MỞ MÀN]:',
    `1. Mở đầu ở Tầng Hiện Thực (ngôi thứ 3 dùng bút danh ${profile.penName} hoặc họ tên ${profile.fullName}, tối đa 5 câu tự sự gọn sắc), tái hiện khung cảnh bắt đầu sự nghiệp gõ chữ tại Trung Quốc.`,
    `2. Hiển thị ít nhất một khung <fate_ui> (:::${assistant.blockTag} với ${assistant.speakerPrefix} để trợ lý ${assistant.name} chào hỏi & kiểm tra lại đại cương cuốn "${profile.novelTitle}", hoặc kèm :::notification hậu đài tác giả ${profile.platform} khởi tạo trạng thái Khởi Động Lạnh 50.000 chữ).`,
    `3. Giữ đúng chất văn phong **${stylePkg.authorName}**. Không viết hộ quá xa quyết định của tác giả, chừa khoảng mở để ${profile.penName} chọn bắt tay viết Chương 1, chỉnh sửa đại cương hoặc trao đổi cùng biên tập viên Mật Ong.`,
    '4. Cuối lượt BẮT BUỘC xuất đủ bảng HUD văn bản thuần 16 dòng `✍️ [KHỞI ĐIỂM · HỒ SƠ TÁC GIẢ & SÁNG TÁC HUD]` (đủ cả Số dư khả dụng, Tài sản và Quan hệ & Hẹn hò; tuyệt đối KHÔNG bọc trong ```markdown hay ```), sau đó là `<mvu_state>` và `<lk_choices>`.',
  ]
    .filter(Boolean)
    .join('\n');
}
