import React, { useState } from 'react';
import {
  BookOpen, Search, ArrowRight, CheckCircle2,
  Sparkles, HardDrive,
  FileText, ExternalLink, ShieldCheck, HelpCircle, Eye, EyeOff,
  ArrowLeft, Globe
} from 'lucide-react';

interface UserGuideViewProps {
  onBack?: () => void;
  onNavigateView: (view: string) => void;
  onOpenCreateModal: () => void;
  onOpenPolicyModal?: (type: string) => void;
}

interface GuideModule {
  id: string;
  stepNumber: string;
  category: 'auth' | 'ai' | 'skills' | 'review' | 'stitcher' | 'traffic' | 'calendar' | 'channels' | 'drive' | 'legal' | 'changelog' | 'plugin';
  title: string;
  shortDesc: string;
  badge: string;
  steps: {
    number: number;
    title: string;
    description: string;
    note?: string;
  }[];
  actionLabel?: string;
  actionView?: string;
  proTips: string[];
  mockupType: 'auth' | 'ai' | 'skills' | 'voice-studio' | 'review' | 'stitcher' | 'traffic' | 'calendar' | 'channels' | 'drive' | 'legal' | 'changelog' | 'plugin';
}

export const UserGuideView: React.FC<UserGuideViewProps> = ({
  onBack,
  onNavigateView,
  onOpenCreateModal,
  onOpenPolicyModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [demoShowPass, setDemoShowPass] = useState(false);

  const categories = [
    { id: 'all', label: 'Tất Cả Hướng Dẫn' },
    { id: 'auth', label: '1. Đăng Nhập & Mật Khẩu' },
    { id: 'ai', label: '2. Kịch Bản AI & Prompt' },
    { id: 'plugin', label: '3. Tạo Plugin Từ URL Web (Video AI)' },
    { id: 'review', label: '4. Kiểm Duyệt & Ghép Video' },
    { id: 'traffic', label: '5. Lịch Hẹn & Lịch Phát Sóng' },
    { id: 'channels', label: '6. Mạng Xã Hội & Google Drive' },
    { id: 'legal', label: '7. Hồ Sơ Pháp Lý PDF' },
    { id: 'changelog', label: '8. Nhật Ký Cập Nhật Mới' },
  ];

  const guideModules: GuideModule[] = [
    {
      id: 'auth-guide',
      stepNumber: 'BƯỚC 01 / 12',
      category: 'auth',
      title: 'Đăng Nhập Studio & Quản Lý Mật Khẩu Khách Hàng',
      shortDesc: 'Xác thực tài khoản bằng Mã định danh được cấp, cơ chế xem/ẩn mật khẩu an toàn và đồng bộ dữ liệu theo phiên bảo mật.',
      badge: 'Bảo Mật Xác Thực',
      steps: [
        {
          number: 1,
          title: 'Nhấp nút "Đăng Nhập" trên thanh Header',
          description: 'Tại góc trên cùng bên phải màn hình, nhấp nút "Đăng Nhập" để mở hộp thoại bảo mật Studio.',
        },
        {
          number: 2,
          title: 'Điền Mã Khách Hàng được cấp',
          description: 'Nhập mã định danh được cấp sau khi ký hợp đồng (dạng SNP_...) để hệ thống xác thực qua máy chủ an toàn.',
        },
        {
          number: 3,
          title: 'Nhập Mật Khẩu & Sử dụng nút icon Con Mắt',
          description: 'Nhập mật khẩu của bạn. Bạn có thể nhấp vào biểu tượng Con Mắt ở góc phải ô nhập để xem rõ các ký tự mật khẩu, tránh gõ nhầm trước khi đăng nhập.',
          note: 'Mật khẩu khởi tạo mặc định có thể được đổi thành mật khẩu riêng bất cứ lúc nào.',
        },
        {
          number: 4,
          title: 'Đổi mật khẩu cá nhân (Tùy chọn)',
          description: 'Sau khi vào bàn làm việc, nhấp biểu tượng Chìa Khóa trên Header để đổi sang mật khẩu bí mật của riêng bạn.',
        },
      ],
      actionLabel: 'Thử Mở Đổi Mật Khẩu',
      actionView: 'auth-modal',
      proTips: [
        'Phiên làm việc được bảo vệ bằng token ký HMAC từ máy chủ.',
        'Nếu quên mật khẩu, sử dụng tính năng khôi phục tài khoản qua Email đã đăng ký.',
      ],
      mockupType: 'auth',
    },
    {
      id: 'ai-prompt-guide',
      stepNumber: 'BƯỚC 02 / 12',
      category: 'ai',
      title: 'Tạo Dự Án Kịch Bản Video Mới Với Động Cơ AI',
      shortDesc: 'Khởi tạo kịch bản video phân rã đa phân cảnh hoàn chỉnh chỉ từ một câu Prompt mô tả ngắn gọn và tùy chọn tỉ lệ chuẩn đa nền tảng.',
      badge: 'Động Cơ AI Thông Minh',
      steps: [
        {
          number: 1,
          title: 'Bấm nút "+ Dự Án Video Mới"',
          description: 'Bấm nút nổi bật màu đen ở đầu Sidebar bên trái hoặc phím tắt trên giao diện.',
        },
        {
          number: 2,
          title: 'Chọn Tỉ Lệ Khung Hình Chuẩn Nền Tảng',
          description: 'Chọn 16:9 cho YouTube Long-form (5-10 phút) hoặc 9:16 cho TikTok, YouTube Shorts, Facebook Reels (dưới 60 giây).',
        },
        {
          number: 3,
          title: 'Nhập Ý Tưởng / Prompt Mô Tả & Bộ Skill Nhanh',
          description: 'Gõ chủ đề bạn muốn làm video (ví dụ: "Review 5 công nghệ AI thay đổi năm 2026"), hoặc bấm chọn các thẻ skill như /tech-review, /cinematic-director, /retention-master.',
        },
        {
          number: 4,
          title: 'Chọn Nhà Cung Cấp AI & Danh Sách Model Có Trong Keys',
          description: 'Tại mục Động cơ AI: Bước 1 chọn Nhà cung cấp (Gemini, GPT, Claude, DeepSeek, Grok, Plugin). Hệ thống kiểm tra: nếu đã gắn API Key của nhà phát triển đó, hệ thống sẽ mở khóa và hiển thị toàn bộ danh sách các Model có trong Keys của bạn. Nếu chưa gắn API Key, mục Model sẽ khóa và hiển thị nút nhắc nhở nạp API Key an toàn.',
          note: 'Bạn có thể bấm "Quét lại Model" để hệ thống tự động đọc lại danh sách Model mới nhất từ API Key.',
        },
        {
          number: 5,
          title: 'Bấm "Tạo Kịch Bản"',
          description: 'Hệ thống AI sẽ tự động phân tích và tạo kịch bản gồm phân cảnh (Scenes), lời bình TTS, gợi ý góc máy điện ảnh và chuyển vào Bàn Kiểm Duyệt.',
        },
      ],
      actionLabel: 'Tạo Dự Án Video Mới Ngay',
      actionView: 'open-create',
      proTips: [
        'Bạn có thể gõ thêm các từ khóa như "giọng đọc hài hước", "tập trung vào số liệu thực tế" để AI tinh chỉnh sâu hơn.',
        'Mỗi dự án tạo xong sẽ xuất hiện trong danh sách "Chờ phê duyệt" với thông báo số lượng trên menu.',
      ],
      mockupType: 'ai',
    },
    {
      id: 'plugin-url-guide',
      stepNumber: 'BƯỚC 03 / 12',
      category: 'plugin',
      title: 'Tạo Plugin Từ URL Các Web Khác (Tự Động Hóa Sinh Video Khép Kín)',
      shortDesc: 'Kết nối URL Webhook, REST API hoặc công cụ tạo video AI từ các trang web bên ngoài (Kling AI, Runway Gen-3, Luma Dream Machine, Pika, n8n, Make...) vào SYNAPES Studio để hoàn thiện toàn trình tự động sinh video từ kịch bản.',
      badge: 'Tự Động Hóa Web Ngoài',
      steps: [
        {
          number: 1,
          title: 'Lấy URL Webhook / Endpoint từ web công cụ bên ngoài',
          description: 'Đăng nhập vào trang web dịch vụ AI video bạn đang dùng (ví dụ: Kling AI Developer Portal, Runway Gen-3 API, Luma Dream Machine, n8n webhook, Make.com hoặc custom Web App của riêng bạn). Sao chép đường dẫn API Endpoint (dạng https://.../v1/videos/text2video hoặc URL Webhook tiếp nhận request) kèm Secret Token xác thực.',
        },
        {
          number: 2,
          title: 'Mở "API Keys AI Module" và chọn "Plugin Webhook Ngoài"',
          description: 'Trên thanh Header hoặc Cài đặt Studio, nhấp nút "API Keys AI Module". Tại danh sách nhà cung cấp, nhấp chọn thẻ màu tím "Plugin Webhook Ngoài (Kling / Runway / Custom)".',
        },
        {
          number: 3,
          title: 'Dán Web URL vào ô "API Endpoint Base URL" và nạp Secret Token',
          description: 'Dán đường dẫn URL vừa lấy từ trang web bên ngoài vào ô "API Endpoint Base URL". Sau đó nhập API Key / Bearer Token của trang web đó vào ô "Khóa Xác Thực".',
          note: 'Mọi khóa xác thực và URL Webhook được bảo vệ mã hóa cục bộ tại trình duyệt, không bị lộ ra bên ngoài.',
        },
        {
          number: 4,
          title: 'Thiết lập cấu hình Payload JSON Input & Output Mapping',
          description: 'Thiết lập mẫu JSON gửi đi (Input Mapping) chứa biến kịch bản tự động {{prompt}}, tỉ lệ {{aspect_ratio}}, thời lượng {{duration}}. Đồng thời cấu hình đường dẫn Output Mapping (ví dụ: data.output.video_url) để hệ thống tự động bóc tách link tải video thành phẩm trả về từ trang web đối tác.',
        },
        {
          number: 5,
          title: 'Kiểm tra Ping Webhook & Bấm "Lưu Cấu Hình & Kích Hoạt"',
          description: 'Bấm nút "Kiểm Tra Kết Nối (Ping)" để gửi tín hiệu kiểm tra định dạng và trạng thái sẵn sàng của URL web ngoài (HTTP 200 OK). Sau đó bấm "Lưu Cấu Hình & Kích Hoạt" hoặc "Đặt Làm Động Cơ Mặc Định".',
        },
        {
          number: 6,
          title: 'Vận hành quy trình tự động hóa tạo video khép kín',
          description: 'Khi kịch bản được phê duyệt, hệ thống sẽ tự động gọi URL web ngoài để tạo clip cho từng phân cảnh ➔ Nhận video thành phẩm ➔ Tự động nạp thẳng vào Phòng Dựng Stitcher Studio để ghép nối, hòa âm giọng đọc và phát sóng đa nền tảng mà không cần người dùng phải tải qua lại thủ công!',
        },
      ],
      actionLabel: 'Mở Cấu Hình Plugin URL',
      actionView: 'ai-engine',
      proTips: [
        'Bạn có thể dùng n8n hoặc Make.com làm webhook trung chuyển để liên kết chuỗi nhiều công cụ web (Midjourney tạo ảnh -> Runway tạo video -> ElevenLabs tạo voice) trong 1 URL duy nhất.',
        'Video sau khi công cụ web ngoài render xong sẽ tự động được đồng bộ lưu trữ an toàn lên Google Drive Cloud của bạn.',
        'Các biến template hỗ trợ sẵn: {{prompt}}, {{aspect_ratio}}, {{duration}}, {{scene_number}}.',
      ],
      mockupType: 'plugin',
    },
    {
      id: 'skills-guide',
      stepNumber: 'BƯỚC 04 / 12',
      category: 'skills',
      title: 'Kho Skills & Prompts Bản Quyền Chuyên Biệt',
      shortDesc: 'Sử dụng các bộ công thức prompt chuẩn đã tối ưu tỷ lệ tương tác và giữ chân người xem theo từng nhóm ngành nghề.',
      badge: 'Thư Viện Công Thức Chuẩn',
      steps: [
        {
          number: 1,
          title: 'Vào mục "Kho Skills & Prompts"',
          description: 'Chọn mục Skills ở thanh Sidebar để mở thư viện công thức kịch bản bản quyền.',
        },
        {
          number: 2,
          title: 'Chọn Skill phù hợp với định hướng kênh',
          description: 'Hệ thống cung cấp sẵn các bộ skill: Review Đồ Công Nghệ AI, Tin Tức Tài Chính 24h, Mẹo Năng Suất Siêu Tốc, Tin Giật Gân...',
        },
        {
          number: 3,
          title: 'Áp dụng vào kịch bản hoặc Thêm Skill mới',
          description: 'Bấm "Sử dụng" để nạp trực tiếp mẫu prompt vào bộ sinh AI, hoặc bấm "Thêm Skill Mới" để lưu giữ công thức sáng tạo riêng của đội ngũ bạn.',
        },
      ],
      actionLabel: 'Khám Phá Kho Skills & Prompts',
      actionView: 'skills',
      proTips: [
        'Các skill bản quyền đã được tối ưu sẵn hook 3 giây đầu tiên để giữ chân người xem trên TikTok và YouTube Shorts.',
      ],
      mockupType: 'skills',
    },
    {
      id: 'voice-studio-guide',
      stepNumber: 'BƯỚC 05 / 12',
      category: 'skills',
      title: 'Phòng Thu VoiceStudio ULTRA & Giọng Đọc DSP + Edge Neural',
      shortDesc: 'Tinh chỉnh 10 hồ sơ giọng Việt & 6 giọng Anh từ 2 lõi Microsoft Edge Neural (Hoài My / Nam Minh) kèm EQ 6 dải, BGM & SFX.',
      badge: 'VoiceStudio ULTRA',
      steps: [
        {
          number: 1,
          title: 'Chọn giọng nền & tinh chỉnh Formant EQ',
          description: 'Hệ thống dùng 2 giọng Neural tiếng Việt gốc (Hoài My & Nam Minh) kết hợp SSML/DSP EQ để tạo sắc thái Bắc/Trung/Nam/Kể chuyện.',
        },
        {
          number: 2,
          title: 'Xuất âm thanh master & phụ đề SRT',
          description: 'Sử dụng quy chuẩn tách khoảng lặng thông minh, chống chồng lấn câu thoại khi xuất video WebM hoặc MP4 WebCodecs.',
        },
      ],
      actionLabel: 'Mở VoiceStudio ULTRA',
      actionView: 'voice-studio-labs',
      proTips: [
        'Kết nối OpenAI / ElevenLabs API Key trong module AI Keys nếu bạn cần thêm giọng Cloud đa ngôn ngữ.',
      ],
      mockupType: 'voice-studio',
    },
    {
      id: 'review-workspace-guide',
      stepNumber: 'BƯỚC 06 / 12',
      category: 'review',
      title: 'Bàn Làm Việc Kiểm Duyệt & Thẩm Định Kịch Bản (Review Workspace)',
      shortDesc: 'Kiểm duyệt chi tiết từng phân cảnh (Scene Breakdown), nghe thử voiceover, điều chỉnh thời lượng và bấm nút phê duyệt kịch bản.',
      badge: 'Kiểm Duyệt Studio',
      steps: [
        {
          number: 1,
          title: 'Chọn mục "Trình Duyệt Kịch Bản"',
          description: 'Nhấp vào mục "Trình Duyệt Kịch Bản" trên thanh Header hoặc "Chờ phê duyệt" ở thanh Sidebar (có đính kèm số lượng chờ duyệt).',
        },
        {
          number: 2,
          title: 'Chọn kịch bản trong danh sách để duyệt',
          description: 'Nhấp vào dự án cần thẩm định. Giao diện chi tiết sẽ mở ra kịch bản phân rã từng phân cảnh (Scene 1, Scene 2, Scene 3...).',
        },
        {
          number: 3,
          title: 'Đọc lời thoại, xem mô tả cảnh & thời lượng',
          description: 'Kiểm tra lời bình Voiceover, gợi ý hình ảnh Visual Prompt, âm thanh hiệu ứng (SFX) và mốc thời gian từng đoạn.',
        },
        {
          number: 4,
          title: 'Thực hiện thao tác Phê Duyệt hoặc Tinh Chỉnh',
          description: 'Nhấp "Phê Duyệt Kịch Bản" để chuyển sang trạng thái sẵn sàng xuất bản, hoặc bấm "Yêu Cầu AI Viết Lại" nếu cần thay đổi nội dung.',
        },
      ],
      actionLabel: 'Mở Bàn Kiểm Duyệt Kịch Bản',
      actionView: 'pending-approval',
      proTips: [
        'Bạn có thể trực tiếp sửa từng từ trong ô lời thoại để kịch bản hoàn toàn đúng ý mà không cần sinh lại từ đầu.',
      ],
      mockupType: 'review',
    },
    {
      id: 'stitcher-guide',
      stepNumber: 'BƯỚC 07 / 12',
      category: 'stitcher',
      title: 'Phòng Dựng & Ghép Video Đa Phân Đoạn (Multi-Clip Stitcher Studio)',
      shortDesc: 'Cửa sổ biên tập chuyên sâu ghép nối các đoạn video thành phẩm, kiểm tra âm lượng Voiceover/BGM và xuất file 1080p hoàn chỉnh.',
      badge: 'Phòng Dựng Stitcher',
      steps: [
        {
          number: 1,
          title: 'Bấm nút "Mở Phòng Ghép Video"',
          description: 'Trong bàn duyệt kịch bản, nhấp vào nút "Mở Phòng Ghép Video" để kích hoạt cửa sổ Stitcher Studio chuyên nghiệp.',
        },
        {
          number: 2,
          title: 'Xem trước video thành phần & timeline',
          description: 'Trình phát video trung tâm hiển thị trực quan các phân đoạn đã ghép nối. Bạn có thể hoán đổi vị trí phân cảnh bằng cách kéo thả.',
        },
        {
          number: 3,
          title: 'Điều chỉnh âm lượng Voiceover & Nhạc nền (BGM)',
          description: 'Thanh trượt âm thanh cho phép cân bằng giọng đọc rõ ràng và nhạc nền êm dịu, không bị lấn át lời nói.',
        },
        {
          number: 4,
          title: 'Bấm "Xuất Bản Dựng Hoàn Chỉnh (Render 1080p)"',
          description: 'Hệ thống kết xuất video chất lượng cao 1080p Full HD và tự động đưa vào danh sách sẵn sàng phát sóng.',
        },
      ],
      actionLabel: 'Xem Danh Sách Dự Án Để Dựng',
      actionView: 'in-progress',
      proTips: [
        'Luôn nghe thử 5 giây đầu tiên với tai nghe để đảm bảo âm lượng nhạc dạo đầu không quá to so với giọng MC.',
      ],
      mockupType: 'stitcher',
    },
    {
      id: 'traffic-chart-guide',
      stepNumber: 'BƯỚC 08 / 12',
      category: 'traffic',
      title: 'Biểu Đồ Miền Lưu Lượng Giờ Vàng Thời Gian Thực (TikTok, YouTube, Facebook)',
      shortDesc: 'Theo dõi lưu lượng người xem hoạt động theo thời gian thực (quét chu kỳ 180 phút/lần) để chọn thời điểm đăng video đạt triệu view.',
      badge: 'Realtime Telemetry 180p/Lần',
      steps: [
        {
          number: 1,
          title: 'Quan sát Biểu Đồ Miền ở cuối thanh Sidebar',
          description: 'Tại góc dưới thanh Sidebar có widget biểu đồ miền mini cập nhật theo dữ liệu thực đo được.',
        },
        {
          number: 2,
          title: 'Đọc cấu trúc trục & 3 nền tảng',
          description: 'Trục ngang chia thành 3 cột nền tảng: TikTok (Đen), YouTube (Đỏ), Meta Facebook (Xanh dương). Trục dọc là các khung giờ từ 00h đến 23h.',
        },
        {
          number: 3,
          title: 'Theo dõi Đường Giờ Hiện Tại & Chu Kỳ Sync 180 phút',
          description: 'Đường đứt nét màu xanh ngọc hiển thị giờ thực tế hiện tại. Cứ mỗi 180 phút hệ thống tự động đồng bộ lại lưu lượng mới nhất.',
        },
        {
          number: 4,
          title: 'Chọn 2 Khung Giờ Vàng Đỉnh Cao Để Đăng Video',
          description: 'Khung trưa (11h00 - 13h00) và Khung tối (19h00 - 21h30) có lưu lượng người dùng đạt đỉnh 80% - 95%. Hãy lên lịch phát sóng vào các mốc này!',
        },
      ],
      actionLabel: 'Xem Lịch Phát Sóng Tối Ưu',
      actionView: 'calendar',
      proTips: [
        'TikTok có đỉnh tương tác cực mạnh vào 12h trưa và 21h đêm.',
        'YouTube video dài (16:9) đạt lượng xem ổn định và sâu nhất từ 19h30 đến 21h30.',
      ],
      mockupType: 'traffic',
    },
    {
      id: 'calendar-guide',
      stepNumber: 'BƯỚC 09 / 12',
      category: 'traffic',
      title: 'Lịch Phát Sóng Tự Động & Hàng Đợi Xuất Bản Đa Kênh',
      shortDesc: 'Lên lịch xuất bản tự động theo lịch ngày/tuần, video tự động kích hoạt API phát sóng khi đến đúng mốc giờ tối ưu.',
      badge: 'Lập Lịch Tự Động',
      steps: [
        {
          number: 1,
          title: 'Chọn mục "Lịch Phát Sóng"',
          description: 'Nhấp "Lịch Phát Sóng" trên thanh Header hoặc Sidebar để mở bảng điều phối lịch phát hành.',
        },
        {
          number: 2,
          title: 'Xem các video đã lên lịch',
          description: 'Giao diện hiển thị theo từng ngày trong tuần kèm khung giờ cụ thể và các nền tảng mục tiêu (YouTube, TikTok, Facebook).',
        },
        {
          number: 3,
          title: 'Hệ thống tự động phát sóng qua API',
          description: 'Khi đến đúng giờ hẹn, bot tự động đẩy video lên kênh mà không cần người dùng phải bấm thủ công.',
        },
      ],
      actionLabel: 'Mở Bảng Lịch Phát Sóng',
      actionView: 'calendar',
      proTips: [
        'Nên lên lịch trước từ 1 đến 2 ngày để hệ thống API chuẩn bị hàng đợi và dự phòng mạng.',
      ],
      mockupType: 'calendar',
    },
    {
      id: 'channels-guide',
      stepNumber: 'BƯỚC 10 / 12',
      category: 'channels',
      title: 'Liên Kết Mạng Xã Hội, Đăng Nhập Kênh & Nút "Đổi Tài Khoản"',
      shortDesc: 'Ủy quyền tài khoản YouTube, TikTok, Facebook an toàn ngay trên web (không chia sẻ mật khẩu). Hệ thống tự nhận OAuth Token + Refresh Token, mã hóa AES-256-GCM và gắn cứng vào từng tài khoản web.',
      badge: 'Ủy Quyền OAuth 2.0',
      steps: [
        {
          number: 1,
          title: 'Chọn mục "Quản Lý Kênh & API"',
          description: 'Mở mục Quản Lý Kênh trên Sidebar hoặc bấm trực tiếp vào từng kênh: YouTube, TikTok, Facebook, Google Drive.',
        },
        {
          number: 2,
          title: 'Kết nối TikTok bằng @username công khai & Popup chính chủ OAuth 2.0',
          description: 'Khách hàng chỉ cần nhập @username công khai trên giao diện web rồi bấm "Đăng nhập bằng TikTok (OAuth 2.0)" để tự nhập mật khẩu/2FA trực tiếp trên popup chính chủ TikTok. Lưu ý mở khóa lỗi non_sandbox_target: Với TikTok Sandbox (tối đa 10 Target Users — đủ cho Admin, Khách hàng và Tài khoản Test), Admin bấm Add account trong Sandbox Settings và gửi mã QR để khách tự quét trên app TikTok (không cần chia sẻ mật khẩu), chờ đồng bộ rồi đăng nhập OAuth 1-Click trên web.',
          note: 'TikTok Sandbox: Video đăng qua API sẽ vào mục Riêng tư (Private / Only Me) hoặc Hộp thư nháp (Inbox/Drafts) trên app TikTok của khách để họ bấm chuyển sang Công khai (đây là quy định bắt buộc của TikTok Sandbox cho đến khi App được duyệt Production).',
        },
        {
          number: 3,
          title: 'Kết nối Facebook OAuth 2.0 & Tự chọn Fanpage xuất bản',
          description: 'Nếu App Meta chưa qua Business Verification / App Review, Admin mời tài khoản Khách (và Tài khoản Test) vào App Roles → Tester, sau đó khách bấm Chấp nhận tại developers.facebook.com/settings/developer/requests/ (hoặc Cài đặt → Ứng dụng và trang web → Yêu cầu) để mở khóa lỗi "Hiện không dùng được tính năng này". Tiếp theo khách bấm "Đăng nhập bằng Facebook (OAuth 2.0)" (chế độ Business config_id), tự nhập mật khẩu/2FA và tích chọn Fanpage của mình.',
          note: 'Facebook: Khách cần là Quản trị viên (Admin) của Fanpage muốn đăng bài. Ngoài ra nếu App Meta đang ở chế độ Development, bài đăng qua API chỉ hiển thị với người có vai trò trong App; để bài hiện công khai với mọi người, App Meta cần bật chế độ Live (hoặc khách dùng nút Đăng nhanh Facebook Reels / Meta Business Suite đã có sẵn trên thẻ kênh).',
        },
        {
          number: 4,
          title: 'Sử dụng nút "Đổi tài khoản" & "Kiểm tra Token"',
          description: 'Mỗi thẻ kênh có nút "Đổi tài khoản" giúp chuyển đổi kênh phụ/Fanpage vệ tinh linh hoạt và nút "Kiểm tra Token" để xác thực trực tuyến OAuth Token còn hạn trước khi xuất bản thật.',
        },
      ],
      actionLabel: 'Đến Quản Lý Kênh & Đổi Tài Khoản',
      actionView: 'channels',
      proTips: [
        'TikTok Sandbox: Video đăng qua API sẽ vào mục Riêng tư (Private / Only Me) hoặc Hộp thư nháp (Inbox/Drafts) trên app TikTok của khách để họ bấm chuyển sang Công khai (đây là quy định bắt buộc của TikTok Sandbox cho đến khi App được duyệt Production).',
        'Facebook: Khách cần là Quản trị viên (Admin) của Fanpage muốn đăng bài. Ngoài ra nếu App Meta đang ở chế độ Development, bài đăng qua API chỉ hiển thị với người có vai trò trong App; để bài hiện công khai với mọi người, App Meta cần bật chế độ Live (hoặc khách dùng nút Đăng nhanh Facebook Reels / Meta Business Suite đã có sẵn trên thẻ kênh).',
        'Token YouTube, Google Drive và TikTok tự động làm mới (Auto Refresh Token) trước khi hết hạn; toàn bộ Token được mã hóa AES-256-GCM và cô lập tuyệt đối theo từng tài khoản web.',
      ],
      mockupType: 'channels',
    },
    {
      id: 'drive-guide',
      stepNumber: 'BƯỚC 11 / 12',
      category: 'channels',
      title: 'Thư Viện Sao Lưu Google Drive Cloud & Nút "Đăng Nhập Tài Khoản"',
      shortDesc: 'Lưu trữ tự động kịch bản và video hoàn chỉnh lên Google Drive của khách hàng với phạm vi bảo mật tối cao drive.file.',
      badge: 'Lưu Trữ Đám Mây An Toàn',
      steps: [
        {
          number: 1,
          title: 'Nhấp mục "Google Drive Cloud"',
          description: 'Vào mục Google Drive Cloud ở thanh Sidebar để mở thư viện sao lưu dự án đám mây.',
        },
        {
          number: 2,
          title: 'Bấm nút "Đăng nhập tài khoản" Google Drive',
          description: 'Phía trên góc phải có nút "Đăng nhập tài khoản" (hoặc huy hiệu email đang kết nối, ví dụ: synapes.backup@gmail.com).',
        },
        {
          number: 3,
          title: 'Nhập địa chỉ Gmail / Google Workspace của bạn',
          description: 'Điền email Google của bạn để hệ thống đồng bộ trực tiếp vào không gian lưu trữ của bạn.',
        },
        {
          number: 4,
          title: 'Quyền hạn bảo mật drive.file an toàn 100%',
          description: 'Hệ thống chỉ cấp quyền đọc/ghi các file do chính phần mềm tạo ra trong thư mục My Drive / Du_An_Video / 2026 / 11 /. Tuyệt đối không can thiệp vào tài liệu cá nhân khác.',
        },
      ],
      actionLabel: 'Mở Thư Viện Google Drive',
      actionView: 'drive-backup',
      proTips: [
        'Bấm nút "Mở Google Drive" để mở trực tiếp thư mục Drive trên trình duyệt để tải video về máy hoặc gửi đối tác.',
      ],
      mockupType: 'drive',
    },
    {
      id: 'legal-guide',
      stepNumber: 'BƯỚC 12 / 12',
      category: 'legal',
      title: 'Tra Cứu 4 Tài Liệu Pháp Lý, Bản Quyền & Trách Nhiệm Chuẩn Báo Cáo (PDF)',
      shortDesc: 'Đọc và tải về 4 tập tài liệu PDF soạn thảo chuẩn font Times New Roman, dẫn chú đầy đủ Luật An ninh mạng, Luật Sở hữu trí tuệ và Bộ luật Dân sự.',
      badge: 'Chuẩn Pháp Lý Doanh Nghiệp',
      steps: [
        {
          number: 1,
          title: 'Cuộn xuống Chân trang (Footer) của webapp',
          description: 'Tại cột "ĐIỀU KHOẢN & CHÍNH SÁCH", hệ thống hiển thị 4 tài liệu pháp lý chuyên sâu.',
        },
        {
          number: 2,
          title: 'Nhấp vào từng mục để xem tài liệu PDF tương ứng',
          description: 'Các văn bản gồm: Điều khoản sử dụng phần mềm, Bảo mật dữ liệu & Token API, Quyền sở hữu trí tuệ kịch bản, và Cơ chế phê duyệt miễn trừ trách nhiệm.',
        },
        {
          number: 3,
          title: 'Đọc trực tiếp trên Web hoặc Bấm Tải Về PDF',
          description: 'Văn bản được biên soạn trang trọng theo font Times New Roman chuẩn báo cáo hành chính pháp quy Việt Nam.',
        },
      ],
      actionLabel: 'Xem File PDF Điều Khoản Mẫu',
      actionView: 'policy-terms',
      proTips: [
        'Mọi kịch bản và video do người dùng tạo ra bằng AI thuộc toàn quyền sở hữu trí tuệ của người dùng (Luật SHTT 2022).',
      ],
      mockupType: 'legal',
    },
    {
      id: 'changelog-guide',
      stepNumber: 'NHẬT KÝ CẬP NHẬT',
      category: 'changelog',
      title: 'Nhật Ký Cập Nhật Tính Năng Mới & Cam Kết Nâng Cấp Thường Xuyên',
      shortDesc: 'Toàn bộ nâng cấp giao diện, tính năng mới và hạ tầng kỹ thuật được ghi chép minh bạch giúp khách hàng luôn nắm bắt kịp thời.',
      badge: 'Phiên Bản v2.4 (Mới Nhất 11/2026)',
      steps: [
        {
          number: 1,
          title: 'Bổ sung mục "Hướng Dẫn Sử Dụng" trên thanh Header & Sidebar',
          description: 'Đưa mục Hướng dẫn sử dụng trực tiếp lên thanh điều hướng trung tâm với đầy đủ hình ảnh minh họa thực tế.',
        },
        {
          number: 2,
          title: 'Tích hợp nút "API Keys AI Module" gom GPT, Claude, DeepSeek, Grok, Gemini',
          description: 'Mở rộng hạ tầng hỗ trợ đầy đủ các nhà cung cấp AI tiên tiến nhất hiện nay kèm cơ chế kiểm tra kết nối API Key.',
        },
        {
          number: 3,
          title: 'Cập nhật nút "Đổi tài khoản" & Đăng nhập Google Drive OAuth',
          description: 'Đổi nút "Đổi nick" thành "Đổi tài khoản" trang trọng; bổ sung nút "Đăng nhập tài khoản" trong phần Google Drive Cloud.',
        },
        {
          number: 4,
          title: 'Biểu Đồ Miền Lưu Lượng Giờ Vàng Telemetry Realtime 180p/lần',
          description: 'Hệ thống tự động theo dõi và cập nhật lưu lượng TikTok, YouTube, Facebook theo chu kỳ 180 phút/lần kèm giờ thực tế.',
        },
        {
          number: 5,
          title: 'Cẩm nang Plugin Web URL: Kết nối công cụ video từ các web khác',
          description: 'Bổ sung hướng dẫn chi tiết cách tạo Plugin từ Webhook URL ngoài (Kling, Runway, Luma, n8n) để hoàn thiện quy trình sinh video tự động khép kín.',
        },
      ],
      actionLabel: 'Quay Lại Bàn Làm Việc',
      actionView: 'pending-approval',
      proTips: [
        'Cứ sau mỗi lần triển khai tính năng mới, phần Hướng dẫn sử dụng này sẽ tự động cập nhật để quý khách luôn có tài liệu hướng dẫn mới nhất!',
      ],
      mockupType: 'changelog',
    },
  ];

  const filteredModules = guideModules.filter((m) => {
    const matchesCategory = selectedCategory === 'all' || m.category === selectedCategory;
    const matchesSearch =
      m.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.shortDesc.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.steps.some((s) => s.title.toLowerCase().includes(searchQuery.toLowerCase()) || s.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const handleActionClick = (view?: string) => {
    if (!view) return;
    if (view === 'open-create') {
      onOpenCreateModal();
    } else if (view === 'policy-terms') {
      if (onOpenPolicyModal) onOpenPolicyModal('terms');
    } else {
      onNavigateView(view);
    }
  };

  // Render Visual Mockup / Screen Illustration based on type
  const renderVisualMockup = (type: GuideModule['mockupType']) => {
    switch (type) {
      case 'auth':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-4 shadow-xs space-y-3 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-zinc-900 text-white flex items-center justify-center text-xs">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-semibold text-zinc-900 font-mono">Đăng Nhập Studio</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                🟢 Live Google Sheet
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-[11px] text-zinc-500 block mb-0.5">Mã Code Khách Hàng</label>
                <div className="px-2.5 py-1.5 rounded bg-zinc-50 border border-black/10 font-mono text-zinc-800 flex items-center justify-between">
                  <span>SNP_2611051508 (Tài khoản Studio)</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <label className="text-[11px] text-zinc-500">Mật Khẩu</label>
                  <button
                    onClick={() => setDemoShowPass(!demoShowPass)}
                    className="text-[10px] text-zinc-600 hover:text-zinc-900 flex items-center gap-1 cursor-pointer font-medium"
                    title="Bấm để thử nghiệm tính năng xem/ẩn mật khẩu"
                  >
                    {demoShowPass ? <EyeOff className="w-3 h-3 text-zinc-700" /> : <Eye className="w-3 h-3 text-zinc-700" />}
                    <span>{demoShowPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}</span>
                  </button>
                </div>
                <div className="px-2.5 py-1.5 rounded bg-zinc-50 border border-black/10 font-mono text-zinc-900 flex items-center justify-between">
                  <span>{demoShowPass ? 'StudioMaster@2026#' : '••••••••••••••••'}</span>
                  <span className="text-[10px] text-zinc-400 font-mono">Bấm icon để xem</span>
                </div>
              </div>

              <div className="pt-1 flex gap-2">
                <div className="w-1/3 py-1.5 rounded bg-zinc-100 text-zinc-600 text-center text-xs font-medium border border-black/5">
                  Thoát
                </div>
                <div className="w-2/3 py-1.5 rounded bg-zinc-900 text-white text-center text-xs font-medium flex items-center justify-center gap-1 shadow-2xs">
                  <span>Vào Bàn Làm Việc</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </div>
            </div>
          </div>
        );

      case 'ai':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-4 shadow-xs space-y-3 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <span className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-zinc-800" />
                <span>+ Khởi Tạo Dự Án Video Mới (AI Engine)</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-black/5">
                Multi-LLM
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-[11px] text-zinc-500 block mb-1">Chọn Tỉ Lệ Khung Hình:</label>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded border-2 border-zinc-900 bg-zinc-50 flex items-center gap-2">
                    <div className="w-5 h-3.5 rounded bg-zinc-900 text-white text-[8px] flex items-center justify-center font-mono">
                      16:9
                    </div>
                    <div>
                      <div className="font-semibold text-zinc-900 text-[11px]">Ngang (YouTube Long)</div>
                      <div className="text-[10px] text-zinc-400">5 - 10 phút</div>
                    </div>
                  </div>
                  <div className="p-2 rounded border border-black/10 bg-white flex items-center gap-2">
                    <div className="w-3.5 h-5 rounded bg-zinc-200 text-zinc-700 text-[8px] flex items-center justify-center font-mono">
                      9:16
                    </div>
                    <div>
                      <div className="font-medium text-zinc-700 text-[11px]">Dọc (TikTok / Reels)</div>
                      <div className="text-[10px] text-zinc-400">30 - 60 giây</div>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[11px] text-zinc-500 block mb-1">Prompt / Ý Tưởng Video:</label>
                <div className="p-2.5 rounded bg-zinc-50 border border-black/10 text-zinc-700 text-[11px] leading-relaxed font-mono">
                  "Top 5 bước tiến AI đột phá trong năm 2026 thay đổi hoàn toàn cách con người làm việc và sáng tạo nội dung..."
                </div>
              </div>

              {/* 2-Step AI Engine & Model from Key */}
              <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/10 space-y-2">
                <div className="text-[10px] font-semibold text-zinc-800 flex items-center justify-between">
                  <span>4. Động cơ AI & Model (Đồng bộ từ API Keys):</span>
                  <span className="text-emerald-700 font-mono">🟢 Key Active</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div>
                    <span className="text-zinc-500 block mb-0.5">Bước 1: Nhà Cung Cấp</span>
                    <div className="p-1.5 rounded bg-white border border-black/10 text-zinc-900 font-medium">
                      🟢 Google Gemini
                    </div>
                  </div>
                  <div>
                    <span className="text-zinc-500 block mb-0.5">Bước 2: Model Trong Key</span>
                    <div className="p-1.5 rounded bg-white border border-black/10 text-zinc-900 font-medium truncate">
                      Gemini 2.5 Flash (2026)
                    </div>
                  </div>
                </div>
                <div className="text-[9px] text-zinc-500 italic">
                  * Nếu chọn nhà cung cấp chưa gắn API Key (🔒), ô Model sẽ tự động khóa và hiển thị nút nhắc nhở nạp API Key.
                </div>
              </div>

              <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                <span>AI tự động phân tích: 6 Phân Cảnh • Voiceover AI • SFX • Gợi ý hình ảnh</span>
              </div>
            </div>
          </div>
        );

      case 'plugin':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-4 shadow-xs space-y-3 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-purple-600 text-white flex items-center justify-center text-xs shadow-xs">
                  <Globe className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-semibold text-zinc-900 font-mono">
                  Plugin Webhook URL (Kling / Runway / Web AI)
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 font-semibold">
                ⚡ Auto Bridge
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-[11px] text-zinc-500 block mb-0.5 font-medium">
                  API Endpoint Webhook URL (Từ web công cụ khác):
                </label>
                <div className="px-2.5 py-1.5 rounded bg-zinc-50 border border-black/10 font-mono text-zinc-800 text-[11px] truncate flex items-center justify-between">
                  <span className="truncate">https://api.klingai.com/v1/videos/text2video</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0 ml-1" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-zinc-500 block mb-0.5 font-mono">
                    Input Mapping (Payload JSON)
                  </label>
                  <div className="p-2 rounded bg-zinc-900 text-emerald-400 font-mono text-[9px] leading-tight space-y-0.5">
                    <div>&#123;</div>
                    <div className="pl-2">"prompt": "&#123;&#123;prompt&#125;&#125;",</div>
                    <div className="pl-2">"ratio": "&#123;&#123;aspect_ratio&#125;&#125;",</div>
                    <div className="pl-2">"duration": 5</div>
                    <div>&#125;</div>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] text-zinc-500 block mb-0.5 font-mono">
                    Output Video URL Mapping
                  </label>
                  <div className="p-2 rounded bg-zinc-50 border border-black/10 font-mono text-[10px] text-zinc-700 space-y-1">
                    <div className="text-[9px] text-zinc-400">Đường dẫn JSON bóc tách:</div>
                    <div className="text-purple-700 font-semibold text-[10px]">data.output.video_url</div>
                    <div className="text-[9px] text-emerald-600">● Tự động nạp vào Stitcher</div>
                  </div>
                </div>
              </div>

              <div className="p-2 rounded bg-purple-50/80 border border-purple-200 text-purple-900 text-[11px] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600 flex-shrink-0" />
                <span>Tự động kích hoạt: Kịch bản AI ➔ Gửi URL web ngoài sinh clip ➔ Nạp thẳng phòng dựng.</span>
              </div>
            </div>
          </div>
        );

      case 'skills':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2.5 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <span className="text-xs font-semibold text-zinc-900 font-mono uppercase tracking-wider">
                Kho Skills & Công Thức Chuẩn
              </span>
              <span className="text-[10px] font-mono text-zinc-400">8 Skills Kích Hoạt</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="p-2 rounded bg-zinc-50 border border-black/5 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-zinc-900 text-xs">Review Sản Phẩm Công Nghệ AI</div>
                  <div className="text-[10px] text-zinc-500">Hook 3s mở đầu • Nêu ưu/nhược điểm thực tế • Kêu gọi CTA</div>
                </div>
                <span className="px-2 py-1 rounded bg-zinc-900 text-white text-[10px] font-medium">Áp Dụng</span>
              </div>
              <div className="p-2 rounded bg-zinc-50 border border-black/5 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-zinc-900 text-xs">Bản Tin Tài Chính 24h</div>
                  <div className="text-[10px] text-zinc-500">Dữ liệu thị trường • Phân tích xu hướng • Cảnh báo rủi ro</div>
                </div>
                <span className="px-2 py-1 rounded bg-zinc-200 text-zinc-800 text-[10px] font-medium">Sử Dụng</span>
              </div>
            </div>
          </div>
        );

      case 'voice-studio':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2.5 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2 gap-2">
              <span className="text-xs font-semibold text-zinc-900 font-mono uppercase tracking-wider">
                VoiceStudio ULTRA • 24kHz VTLN
              </span>
              <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                10 Việt • 6 Anh
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded bg-zinc-50 border border-black/10">
                <div className="font-semibold text-zinc-900 text-[11px]">Lõi Microsoft Neural</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">vi-VN-HoaiMyNeural • vi-VN-NamMinhNeural</div>
              </div>
              <div className="p-2 rounded bg-zinc-50 border border-black/10">
                <div className="font-semibold text-zinc-900 text-[11px]">Formant EQ 6 Dải</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">F0/VTLN • Anti-Overlap • Xuất WAV + SRT</div>
              </div>
            </div>
            <div className="p-2 rounded bg-zinc-900 text-white text-[10px] flex items-center justify-between">
              <span>Master 16-bit PCM WAV (OfflineAudioContext)</span>
              <span className="text-emerald-400 font-mono">Sẵn sàng</span>
            </div>
          </div>
        );

      case 'review':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-4 shadow-xs space-y-3 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <span className="text-xs font-semibold text-zinc-900">Bàn Thẩm Định Kịch Bản (6 Cảnh)</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600">
                Chờ Phê Duyệt
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded bg-zinc-50 border border-black/10 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                  <span>PHÂN CẢNH 01 (00:00 - 00:15)</span>
                  <span className="text-emerald-600 font-medium">Hook 3 Giây Mở Đầu</span>
                </div>
                <div className="text-zinc-800 text-xs font-medium">
                  "Bạn có tin rằng trong năm 2026, AI đã có thể tự động viết kịch bản, quay phim và biên tập video chỉ trong vài giây?"
                </div>
                <div className="text-[10px] text-zinc-500 italic">
                  Prompt Hình ảnh: Cinematic robot studio, 8k resolution, photorealistic lighting.
                </div>
              </div>

              <div className="pt-1 flex items-center gap-2">
                <div className="flex-1 py-1.5 rounded bg-zinc-900 text-white text-center text-xs font-medium flex items-center justify-center gap-1 shadow-2xs">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Phê Duyệt Kịch Bản</span>
                </div>
                <div className="py-1.5 px-3 rounded bg-zinc-100 text-zinc-700 text-xs font-medium border border-black/5">
                  AI Viết Lại
                </div>
              </div>
            </div>
          </div>
        );

      case 'stitcher':
        return (
          <div className="bg-zinc-950 text-white rounded-lg p-3.5 shadow-xs space-y-2.5 font-sans">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></div>
                <span className="text-xs font-mono font-semibold">Multi-Clip Stitcher Studio</span>
              </div>
              <span className="text-[10px] font-mono text-zinc-400">Preview 1080p FHD</span>
            </div>

            <div className="h-24 bg-zinc-900 rounded border border-white/10 flex items-center justify-center relative overflow-hidden">
              <div className="text-center space-y-1">
                <div className="w-8 h-8 rounded-full bg-white/10 backdrop-blur-sm mx-auto flex items-center justify-center text-white">
                  ▶
                </div>
                <div className="text-[10px] text-zinc-400 font-mono">02:15 / 08:35 • 1080p 60fps</div>
              </div>
            </div>

            {/* Timeline Multi-clip */}
            <div className="space-y-1">
              <div className="text-[10px] text-zinc-400 flex items-center justify-between">
                <span>Timeline Các Phân Cảnh (Clip 1 - Clip 6)</span>
                <span className="text-emerald-400 font-mono">Âm lượng TTS: 95% • BGM: 25%</span>
              </div>
              <div className="grid grid-cols-4 gap-1 h-5 text-[9px] font-mono text-center">
                <div className="bg-zinc-800 rounded border border-white/10 flex items-center justify-center">Cảnh 1</div>
                <div className="bg-zinc-800 rounded border border-white/10 flex items-center justify-center">Cảnh 2</div>
                <div className="bg-zinc-800 rounded border border-white/10 flex items-center justify-center">Cảnh 3</div>
                <div className="bg-zinc-700 rounded border border-white/20 flex items-center justify-center text-emerald-400">Cảnh 4</div>
              </div>
            </div>
          </div>
        );

      case 'traffic':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2.5 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-xs font-mono font-semibold text-zinc-900">KHUNG GIỜ VÀNG (REALTIME)</span>
              </div>
              <span className="text-[10px] font-mono text-zinc-400">10p/Lần • Sync: 12:23</span>
            </div>

            <div className="p-2.5 rounded bg-zinc-50 border border-black/5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-900">Lưu lượng hiện tại: 12:00 - 13:00</span>
                <span className="text-[10px] font-mono text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded font-medium">
                  Đỉnh Trưa
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-1.5 rounded bg-white border border-black/5">
                  <div className="text-[10px] text-zinc-500 font-mono">TikTok</div>
                  <div className="font-bold text-red-600 font-mono text-sm">89%</div>
                </div>
                <div className="p-1.5 rounded bg-white border border-black/5">
                  <div className="text-[10px] text-zinc-500 font-mono">YouTube</div>
                  <div className="font-bold text-zinc-900 font-mono text-sm">58%</div>
                </div>
                <div className="p-1.5 rounded bg-white border border-black/5">
                  <div className="text-[10px] text-zinc-500 font-mono">Meta FB</div>
                  <div className="font-bold text-blue-600 font-mono text-sm">82%</div>
                </div>
              </div>
            </div>

            <div className="text-[10px] text-zinc-500 flex items-center justify-between">
              <span>Đường đứt nét xanh hiển thị giờ hiện tại</span>
              <span className="font-mono text-zinc-700 font-medium">Khung tối: 19h - 21h (94%)</span>
            </div>
          </div>
        );

      case 'calendar':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <span className="text-xs font-semibold text-zinc-900 font-mono uppercase tracking-wider">
                Lịch Phát Sóng Tự Động (Tuần Này)
              </span>
              <span className="text-[10px] font-mono text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                3 Video Đang Đợi
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="p-2 rounded bg-zinc-50 border border-black/5 flex items-center justify-between">
                <div>
                  <div className="font-medium text-zinc-900 text-xs">Top 5 Công nghệ AI Đột phá 2026</div>
                  <div className="text-[10px] font-mono text-zinc-500">19:30 Tối nay • YouTube, Facebook</div>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 text-white font-medium">
                  Đã Lên Lịch
                </span>
              </div>
              <div className="p-2 rounded bg-zinc-50 border border-black/5 flex items-center justify-between">
                <div>
                  <div className="font-medium text-zinc-900 text-xs">Review Đèn Bàn Chống Cận AI (Short)</div>
                  <div className="text-[10px] font-mono text-zinc-500">12:15 Trưa mai • TikTok, Reels</div>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 text-white font-medium">
                  Đã Lên Lịch
                </span>
              </div>
            </div>
          </div>
        );

      case 'channels':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2.5 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <span className="text-xs font-semibold text-zinc-900 font-mono uppercase tracking-wider">
                Kênh Mạng Xã Hội Đã Liên Kết
              </span>
              <span className="text-[10px] font-mono text-emerald-600">● 4 Kênh Sẵn Sàng</span>
            </div>

            <div className="p-2 rounded bg-zinc-50 border border-black/5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-red-600 text-white flex items-center justify-center text-[10px] font-bold">
                  YT
                </div>
                <div>
                  <div className="text-xs font-semibold text-zinc-900">Kênh Studio Official</div>
                  <div className="text-[10px] text-zinc-400 font-mono">@TechReviewerOfficial</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-1 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-[11px] font-medium border border-black/5">
                  Thử đăng video
                </span>
                <span className="px-2 py-1 rounded bg-zinc-900 text-white text-[11px] font-medium shadow-2xs">
                  Đổi tài khoản
                </span>
              </div>
            </div>

            <div className="p-2 rounded bg-zinc-50 border border-black/5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-black text-white flex items-center justify-center text-[10px] font-bold">
                  TT
                </div>
                <div>
                  <div className="text-xs font-semibold text-zinc-900">TikTok Creator Shop VN</div>
                  <div className="text-[10px] text-zinc-400 font-mono">@techreviewer_vn</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-1 rounded bg-zinc-100 text-zinc-800 text-[11px] font-medium border border-black/5">
                  Thử đăng video
                </span>
                <span className="px-2 py-1 rounded bg-zinc-900 text-white text-[11px] font-medium shadow-2xs">
                  Đổi tài khoản
                </span>
              </div>
            </div>
          </div>
        );

      case 'drive':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2.5 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-emerald-600 text-white flex items-center justify-center">
                  <HardDrive className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-semibold text-zinc-900">Thư Viện Google Drive Cloud</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-1 rounded bg-zinc-900 text-white text-[11px] font-medium flex items-center gap-1">
                  <span>Đăng nhập tài khoản</span>
                </span>
              </div>
            </div>

            <div className="p-2 rounded bg-zinc-50 border border-black/5 text-xs space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span className="font-mono text-zinc-800 font-medium">studio-backup@example.com</span>
                <span className="text-[10px] text-zinc-400 font-mono ml-auto">Thư mục đồng bộ</span>
              </div>
              <div className="text-[10px] text-zinc-500 font-mono truncate">
                Đường dẫn: My Drive / Du_An_Video / 2026 / 11 /
              </div>
            </div>

            <div className="p-2 rounded bg-emerald-50/80 border border-emerald-200 text-emerald-800 text-[11px] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
              <span>Phạm vi quyền drive.file: Chỉ truy cập tệp do app tạo ra, tuyệt đối an toàn.</span>
            </div>
          </div>
        );

      case 'legal':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <span className="text-xs font-semibold text-zinc-900 font-mono uppercase tracking-wider">
                Hồ Sơ Pháp Lý Chuẩn Văn Bản Báo Cáo
              </span>
              <span className="text-[10px] font-mono text-zinc-500">Font Times New Roman</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded bg-zinc-50 border border-black/5 space-y-0.5">
                <div className="font-medium text-zinc-900 text-[11px] flex items-center gap-1">
                  <FileText className="w-3 h-3 text-zinc-600" />
                  <span>Điều khoản sử dụng</span>
                </div>
                <div className="text-[9px] text-zinc-400 font-mono">Luật GDĐT 2023</div>
              </div>
              <div className="p-2 rounded bg-zinc-50 border border-black/5 space-y-0.5">
                <div className="font-medium text-zinc-900 text-[11px] flex items-center gap-1">
                  <FileText className="w-3 h-3 text-zinc-600" />
                  <span>Bảo mật dữ liệu & Token</span>
                </div>
                <div className="text-[9px] text-zinc-400 font-mono">Luật ANM 2018</div>
              </div>
              <div className="p-2 rounded bg-zinc-50 border border-black/5 space-y-0.5">
                <div className="font-medium text-zinc-900 text-[11px] flex items-center gap-1">
                  <FileText className="w-3 h-3 text-zinc-600" />
                  <span>Sở hữu trí tuệ kịch bản</span>
                </div>
                <div className="text-[9px] text-zinc-400 font-mono">Luật SHTT 2022</div>
              </div>
              <div className="p-2 rounded bg-zinc-50 border border-black/5 space-y-0.5">
                <div className="font-medium text-zinc-900 text-[11px] flex items-center gap-1">
                  <FileText className="w-3 h-3 text-zinc-600" />
                  <span>Miễn trừ trách nhiệm</span>
                </div>
                <div className="text-[9px] text-zinc-400 font-mono">Bộ luật Dân sự 2015</div>
              </div>
            </div>
          </div>
        );

      case 'changelog':
        return (
          <div className="bg-white rounded-lg border border-black/10 p-3.5 shadow-xs space-y-2 font-sans">
            <div className="flex items-center justify-between border-b border-black/5 pb-2">
              <span className="text-xs font-semibold text-zinc-900 font-mono uppercase tracking-wider">
                Nhật Ký Nâng Cấp Bản Build v2.4
              </span>
              <span className="text-[10px] font-mono text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded font-medium">
                Mới Nhất
              </span>
            </div>
            <div className="space-y-1.5 text-xs text-zinc-700">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span>Thêm mục Hướng Dẫn Sử Dụng với hình ảnh minh họa chi tiết.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span>Nâng cấp "API Keys AI Module" gom GPT, Claude, DeepSeek, Grok, Gemini.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span>Nâng cấp nút "Đổi tài khoản" & Đăng nhập Google Drive OAuth 2.0.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span>Biểu đồ miền Realtime quét lưu lượng TikTok, YouTube, FB 180p/lần.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span>Cơ chế xem/ẩn mật khẩu an toàn & 4 tệp PDF pháp lý chuẩn Times New Roman.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span>Bổ sung cẩm nang tạo Plugin từ URL các web khác để tự động hóa tạo video.</span>
              </div>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in select-none max-w-6xl mx-auto pb-12">
      {/* Header Banner */}
      <div className="studio-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/5 pb-4">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="btn-secondary flex items-center gap-1.5"
                title="Quay lại"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Quay lại</span>
              </button>
            )}
            <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
              <BookOpen className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-zinc-950 tracking-tight">
                  Cẩm Nang Hướng Dẫn Sử Dụng SYNAPES Studio
                </h1>
                <span className="hidden md:inline-flex px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold">
                  Phiên Bản v2.4 (11/2026)
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                Hướng dẫn chi tiết từng tính năng, quy trình vận hành tự động hóa từ phân rã kịch bản AI, tạo plugin từ URL các web khác, kiểm duyệt phòng dựng, theo dõi lưu lượng giờ vàng đến xuất bản và sao lưu đám mây.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="px-2.5 py-1 rounded-md bg-zinc-100 text-zinc-700 font-mono text-xs border border-black/5 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>12 Module Chuẩn Nghiệp Vụ</span>
            </span>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="space-y-3">
          <div className="relative w-full max-w-xl min-w-[260px]">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm kiếm chức năng... (ví dụ: tạo plugin web, kịch bản, giờ vàng, đổi tài khoản, google drive, stitcher)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-zinc-50 border border-black/10 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-zinc-900 transition"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelectedCategory(c.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                  selectedCategory === c.id
                    ? 'bg-zinc-900 text-white shadow-2xs'
                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/80 hover:text-zinc-900'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Cam kết cập nhật liên tục thông báo */}
      <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200/90 text-emerald-900 text-xs flex items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-700 flex-shrink-0" />
          <span className="leading-relaxed">
            <strong>Cam kết cập nhật liên tục:</strong> Mỗi khi hệ thống có bản nâng cấp tính năng mới hoặc thay đổi giao diện, cẩm nang Hướng dẫn sử dụng này sẽ được tự động đồng bộ để người dùng luôn nắm bắt được các bước thao tác chính xác nhất.
          </span>
        </div>
        <button
          onClick={() => setSelectedCategory('changelog')}
          className="px-2.5 py-1 rounded bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-medium text-[11px] whitespace-nowrap transition cursor-pointer"
        >
          Xem Nhật Ký v2.4 →
        </button>
      </div>

      {/* Guide Modules List */}
      <div className="space-y-6">
        {filteredModules.length === 0 ? (
          <div className="studio-card p-10 text-center space-y-2">
            <HelpCircle className="w-8 h-8 text-zinc-400 mx-auto" />
            <div className="text-sm font-semibold text-zinc-800">Không tìm thấy hướng dẫn phù hợp</div>
            <div className="text-xs text-zinc-500">
              Hãy thử tìm kiếm với từ khóa khác như "Google Drive", "Đổi tài khoản", "Kịch bản" hoặc chọn lại danh mục.
            </div>
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="btn-secondary mt-2 inline-flex"
            >
              Xem tất cả hướng dẫn
            </button>
          </div>
        ) : (
          filteredModules.map((mod) => (
            <div
              key={mod.id}
              id={mod.id}
              className="studio-card p-5 sm:p-6 space-y-5 transition-all hover:border-black/20"
            >
              {/* Module Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/5 pb-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono font-bold text-zinc-500 tracking-wider">
                      {mod.stepNumber}
                    </span>
                    <span className="text-zinc-300">•</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200">
                      {mod.badge}
                    </span>
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-zinc-950 mt-1">
                    {mod.title}
                  </h2>
                  <p className="text-xs text-zinc-600 mt-0.5 leading-relaxed max-w-3xl">
                    {mod.shortDesc}
                  </p>
                </div>

                {mod.actionLabel && (
                  <button
                    onClick={() => handleActionClick(mod.actionView)}
                    className="btn-primary self-start sm:self-auto flex items-center gap-1.5 text-xs shadow-xs"
                    title="Chuyển đến màn hình chức năng để thao tác ngay"
                  >
                    <span>{mod.actionLabel}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* 2-Column Layout: Steps Instructions on Left, Clean Visual Mockup on Right */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Column: Numbered Step-by-Step (7 cols) */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="text-xs font-mono font-bold text-zinc-400 uppercase tracking-wider">
                    CÁC BƯỚC THỰC HIỆN CHI TIẾT
                  </div>

                  <div className="space-y-3.5">
                    {mod.steps.map((st) => (
                      <div key={st.number} className="flex items-start gap-3 text-xs">
                        <div className="w-6 h-6 rounded-full bg-zinc-900 text-white font-mono font-bold text-[11px] flex items-center justify-center flex-shrink-0 mt-0.5 shadow-2xs">
                          {st.number}
                        </div>
                        <div className="space-y-1 flex-1">
                          <h3 className="font-semibold text-zinc-900 text-xs">
                            {st.title}
                          </h3>
                          <p className="text-zinc-600 leading-relaxed text-xs">
                            {st.description}
                          </p>
                          {st.note && (
                            <div className="p-2 rounded bg-amber-50/80 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
                              💡 <strong>Lưu ý:</strong> {st.note}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Pro Tips Box */}
                  {mod.proTips && mod.proTips.length > 0 && (
                    <div className="p-3 rounded-lg bg-zinc-50 border border-black/5 text-[11px] text-zinc-600 space-y-1.5">
                      <div className="font-semibold text-zinc-900 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-zinc-800" />
                        <span>Mẹo Nghiệp Vụ & Kinh Nghiệm Tối Ưu:</span>
                      </div>
                      <ul className="list-disc list-inside space-y-1 text-zinc-600 pl-1 leading-relaxed">
                        {mod.proTips.map((tip, idx) => (
                          <li key={idx}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Right Column: Visual Mockup (5 cols) */}
                <div className="lg:col-span-5 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-black/5 pb-2">
                    <span className="text-[11px] font-mono text-zinc-400 font-semibold uppercase">
                      HÌNH ẢNH MINH HỌA GIAO DIỆN
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      Giao diện thực tế
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {renderVisualMockup(mod.mockupType)}
                    {(mod.id === 'ai-prompt-guide' || mod.id === 'channels-guide' || mod.id === 'drive-guide' || mod.id === 'voice-studio-guide' || mod.id === 'skills-guide') && (
                      <div className="rounded-lg border border-black/10 overflow-hidden bg-zinc-50 shadow-2xs">
                        <div className="px-2.5 py-1 bg-zinc-100 border-b border-black/5 text-[10px] font-mono text-zinc-600 flex items-center justify-between">
                          <span>📸 Ảnh Chụp Thao Tác Thực Tế Trên Web</span>
                          <span className="text-emerald-700 font-semibold">Live UI Capture</span>
                        </div>
                        <img
                          src={
                            mod.id === 'ai-prompt-guide'
                              ? '/guide-screenshots/ai-keys-guide.png'
                              : mod.id === 'channels-guide'
                                ? '/guide-screenshots/social-oauth-guide.png'
                                : mod.id === 'drive-guide'
                                  ? '/guide-screenshots/drive-oauth-guide.png'
                                  : mod.id === 'skills-guide'
                                    ? '/guide-screenshots/skills-repos-guide.png'
                                    : '/guide-screenshots/voicestudio-ultra-guide.png'
                          }
                          alt={`Ảnh chụp hướng dẫn ${mod.title}`}
                          className="w-full h-auto object-cover block"
                        />
                      </div>
                    )}
                    <div className="text-[10px] text-zinc-400 text-center italic">
                      Ảnh chụp và mô phỏng trực quan quy trình thao tác thực tế trên phiên bản Web mới nhất.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer Support Help */}
      <div className="studio-card p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-zinc-100 border border-black/5 mx-auto flex items-center justify-center text-zinc-700">
          <BookOpen className="w-5 h-5 text-zinc-800" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-zinc-900">
            Sẵn Sàng Sáng Tạo Video?
          </h3>
          <p className="text-xs text-zinc-500 max-w-md mx-auto leading-relaxed">
            Hệ thống đã sẵn sàng hỗ trợ bạn sản xuất kịch bản, ghép video đa phân cảnh và xuất bản tự động.
          </p>
        </div>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
          <button
            onClick={() => onNavigateView('pending-approval')}
            className="btn-primary text-xs"
          >
            Vào Bàn Làm Việc Studio
          </button>
        </div>
      </div>
    </div>
  );
};
