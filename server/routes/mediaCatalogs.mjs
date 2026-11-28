// Domain photo & video B-roll catalogs, topic classifier, and SVG plate builder
export const DOMAIN_PHOTO_POOLS = {
  geopolitics: [
    {
      title: 'Tàu sân bay & Hạm đội Hải quân tuần tra vùng biển chiến lược',
      url: 'https://images.unsplash.com/photo-1569263979104-865ab7cd8d13?auto=format&fit=crop&w=1400&q=85',
      source: 'Defense & Naval Photojournalism',
    },
    {
      title: 'Tiêm kích phản lực tuần tra không phận chiến lược lúc hoàng hôn',
      url: 'https://images.unsplash.com/photo-1540962351504-03099e0a754b?auto=format&fit=crop&w=1400&q=85',
      source: 'Military Aviation Press',
    },
    {
      title: 'Trung tâm chỉ huy & Bản đồ địa chính trị toàn cầu trực tuyến',
      url: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1400&q=85',
      source: 'Global Intelligence & Radar Archive',
    },
    {
      title: 'Hội nghị ngoại giao quốc tế & Cờ các quốc gia tại bàn đàm phán',
      url: 'https://images.unsplash.com/photo-1541872703-74c5e44368f9?auto=format&fit=crop&w=1400&q=85',
      source: 'International Diplomacy Archive',
    },
    {
      title: 'Trường quay Bản tin Thời sự Quốc tế 24h trực tiếp',
      url: 'https://images.unsplash.com/photo-1495020689067-958852a7765e?auto=format&fit=crop&w=1400&q=85',
      source: 'Broadcast News Studio',
    },
    {
      title: ' Toàn cảnh Trung Đông & Vịnh Ba Tư nhìn từ vệ tinh quỹ đạo',
      url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=85',
      source: 'Orbital Earth Observation',
    },
    {
      title: 'Thị trường dầu mỏ & Năng lượng chiến lược toàn cầu trước biến động',
      url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1400&q=85',
      source: 'Global Energy Infrastructure',
    },
    {
      title: 'Họp báo khẩn cấp & Truyền thông quốc tế đưa tin nóng',
      url: 'https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&w=1400&q=85',
      source: 'World Press Wire',
    },
  ],
  news: [
    {
      title: 'Phòng điều khiển truyền hình trực tiếp Bản tin 24h',
      url: 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?auto=format&fit=crop&w=1400&q=85',
      source: 'Broadcast Newsroom HD',
    },
    {
      title: 'Toàn cảnh đô thị hiện đại & Dòng chảy tin tức thời sự',
      url: 'https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=85',
      source: 'Metropolitan Press Archive',
    },
    {
      title: 'Bản đồ kết nối dữ liệu toàn cầu từ không gian',
      url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=85',
      source: 'Global Network Satellite',
    },
    {
      title: 'Tổng hợp báo chí & Phân tích chuyên sâu sự kiện nóng',
      url: 'https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&w=1400&q=85',
      source: 'Editorial News Desk',
    },
    {
      title: 'Trung tâm hành chính & Chính sách quốc gia',
      url: 'https://images.unsplash.com/photo-1541872703-74c5e44368f9?auto=format&fit=crop&w=1400&q=85',
      source: 'Public Affairs Photography',
    },
    {
      title: 'Ống kính phóng viên hiện trường tác nghiệp trực tiếp',
      url: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1400&q=85',
      source: 'Press Photojournalism',
    },
  ],
  finance: [
    {
      title: 'Bảng điện tử Giao dịch Chứng khoán & Tài chính Quốc tế',
      url: 'https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?auto=format&fit=crop&w=1400&q=85',
      source: 'Financial Markets Terminal',
    },
    {
      title: 'Dự trữ Vàng miếng & Tài sản trú ẩn an toàn toàn cầu',
      url: 'https://images.unsplash.com/photo-1610375461246-83df859d849d?auto=format&fit=crop&w=1400&q=85',
      source: 'Bullion & Commodities Vault',
    },
    {
      title: 'Trung tâm Tài chính Ngân hàng & Tòa tháp Phố Wall',
      url: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1400&q=85',
      source: 'Global Banking District',
    },
    {
      title: 'Phân tích dữ liệu vĩ mô, Lãi suất & Dòng vốn đầu tư',
      url: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1400&q=85',
      source: 'Macroeconomic Analytics',
    },
    {
      title: 'Cảng biển Logistics & Chuỗi cung ứng thương mại thế giới',
      url: 'https://images.unsplash.com/photo-1494412574643-ff11b0a5c1c3?auto=format&fit=crop&w=1400&q=85',
      source: 'Global Trade & Shipping',
    },
    {
      title: 'Đồng tiền số & Hạ tầng thanh toán tài chính thế hệ mới',
      url: 'https://images.unsplash.com/photo-1621761191319-c6fb62004040?auto=format&fit=crop&w=1400&q=85',
      source: 'Digital Asset Exchange',
    },
  ],
  science: [
    {
      title: 'Tinh vân Vũ trụ sâu thẳm & Khám phá Thiên văn học',
      url: 'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?auto=format&fit=crop&w=1400&q=85',
      source: 'Deep Space Observatory',
    },
    {
      title: 'Tên lửa đẩy phóng lên quỹ đạo Trái Đất',
      url: 'https://images.unsplash.com/photo-1517976487492-5750f3195933?auto=format&fit=crop&w=1400&q=85',
      source: 'Aerospace Launch Archive',
    },
    {
      title: 'Phòng thí nghiệm Sinh học phân tử & Y học hiện đại',
      url: 'https://images.unsplash.com/photo-1532187863486-abf9dbad1b69?auto=format&fit=crop&w=1400&q=85',
      source: 'Biomedical Research Lab',
    },
    {
      title: 'Trạm Vũ trụ & Góc nhìn đường chân trời Trái Đất',
      url: 'https://images.unsplash.com/photo-1446776811953-b23d57bd21aa?auto=format&fit=crop&w=1400&q=85',
      source: 'Orbital Science Division',
    },
    {
      title: 'Mô phỏng Mạng thần kinh lượng tử & Khoa học dữ liệu',
      url: 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=1400&q=85',
      source: 'Quantum Physics Visuals',
    },
    {
      title: 'Năng lượng sạch & Công nghệ bền vững tương lai',
      url: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?auto=format&fit=crop&w=1400&q=85',
      source: 'Clean Energy Engineering',
    },
  ],
  history: [
    {
      title: 'Di sản Kiến trúc Cổ đại & Dấu ấn Văn minh Nhân loại',
      url: 'https://images.unsplash.com/photo-1503177119275-0aa32b3a9368?auto=format&fit=crop&w=1400&q=85',
      source: 'World Heritage Documentary',
    },
    {
      title: 'Bản đồ Cổ & Tư liệu Lịch sử lưu trữ qua nhiều thế kỷ',
      url: 'https://images.unsplash.com/photo-1524661135-423995f22d0b?auto=format&fit=crop&w=1400&q=85',
      source: 'Historical Cartography Archive',
    },
    {
      title: 'Công trình Thành cổ & Chứng nhân Lịch sử hào hùng',
      url: 'https://images.unsplash.com/photo-1548013146-72479768bada?auto=format&fit=crop&w=1400&q=85',
      source: 'Cultural Monument Archive',
    },
    {
      title: 'Thư viện Cổ điển & Kho tàng Tri thức Nhân loại',
      url: 'https://images.unsplash.com/photo-1507842217343-583bb7270b66?auto=format&fit=crop&w=1400&q=85',
      source: 'Grand Archival Library',
    },
    {
      title: 'Bình minh trên Vùng đất Di sản Thiên nhiên & Lịch sử',
      url: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1400&q=85',
      source: 'Epic Documentary Cinema',
    },
    {
      title: 'Hiện vật Khảo cổ & Nghệ thuật Điêu khắc Cổ đại',
      url: 'https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=1400&q=85',
      source: 'Museum Antiquities Collection',
    },
  ],
  food: [
    {
      title: 'Nghệ thuật Ẩm thực truyền thống & Hương vị đặc sắc',
      url: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1400&q=85',
      source: 'Culinary Cinema HD',
    },
    {
      title: 'Món ngon Đường phố nóng hổi chế biến trực tiếp trên bếp lửa',
      url: 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1400&q=85',
      source: 'Street Food Gastronomy',
    },
    {
      title: 'Tinh hoa Phở & Ẩm thực Á Đông đậm đà bản sắc',
      url: 'https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?auto=format&fit=crop&w=1400&q=85',
      source: 'Asian Heritage Cuisine',
    },
    {
      title: 'Nguyên liệu tươi ngon tuyển chọn trong gian bếp nghệ nhân',
      url: 'https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=1400&q=85',
      source: 'Fresh Harvest Kitchen',
    },
    {
      title: 'Không gian Thưởng thức Cà phê & Tráng miệng tinh tế',
      url: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1400&q=85',
      source: 'Artisan Roastery & Cafe',
    },
    {
      title: 'Trình bày Bàn tiệc Ẩm thực cao cấp chuẩn nhà hàng',
      url: 'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1400&q=85',
      source: 'Fine Dining Showcase',
    },
  ],
  travel: [
    {
      title: 'Toàn cảnh Núi non & Vịnh biển kỳ vĩ nhìn từ Flycam',
      url: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1400&q=85',
      source: 'Aerial Travel Cinematography',
    },
    {
      title: 'Ruộng bậc thang & Sương sớm vùng cao nguyên hùng vĩ',
      url: 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1400&q=85',
      source: 'Vietnam & Asia Scenic',
    },
    {
      title: 'Bờ biển xanh ngọc bích dưới ánh nắng vàng rực rỡ',
      url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1400&q=85',
      source: 'Coastal Paradise HD',
    },
    {
      title: 'Phố cổ lung linh ánh đèn lồng khi màn đêm buông xuống',
      url: 'https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?auto=format&fit=crop&w=1400&q=85',
      source: 'Cultural Nightlife Travel',
    },
    {
      title: 'Cung đường khám phá xuyên rừng thông mờ sương',
      url: 'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1400&q=85',
      source: 'Adventure Roadtrip',
    },
    {
      title: 'Hoàng hôn tráng lệ trên đỉnh đèo nhìn ra đại dương',
      url: 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1400&q=85',
      source: 'Wanderlust Cinema',
    },
  ],
  sports: [
    {
      title: 'Sân vận động rực sáng dưới dàn đèn pha đêm chung kết',
      url: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?auto=format&fit=crop&w=1400&q=85',
      source: 'Championship Stadium Press',
    },
    {
      title: 'Khoảnh khắc bứt tốc đỉnh cao trên đường đua thể thao',
      url: 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=1400&q=85',
      source: 'Athletic Performance HD',
    },
    {
      title: 'Trận cầu tâm điểm & Sức nóng cuồng nhiệt trên khán đài',
      url: 'https://images.unsplash.com/photo-1574629810360-7efbbe195018?auto=format&fit=crop&w=1400&q=85',
      source: 'Football Broadcast Live',
    },
    {
      title: 'Rèn luyện thể lực & Chăm sóc sức khỏe toàn diện',
      url: 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=1400&q=85',
      source: 'Health & Fitness Studio',
    },
  ],
  'ai-cyber': [
    {
      title: 'Trung tâm Siêu máy tính AI & Hệ thống GPU Data Center',
      url: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1400&q=85',
      source: 'AI Infrastructure Cloud',
    },
    {
      title: 'Vi mạch bán dẫn Silicon tiến trình nanomet thế hệ mới',
      url: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=85',
      source: 'Semiconductor Engineering',
    },
    {
      title: 'Robot tự hành & Trí tuệ nhân tạo vật lý tương lai',
      url: 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=1400&q=85',
      source: 'Robotics Innovation Lab',
    },
    {
      title: 'Không gian lập trình & An ninh mạng không gian số',
      url: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?auto=format&fit=crop&w=1400&q=85',
      source: 'Cybersecurity Operations',
    },
  ],
  hardware: [
    {
      title: 'Flagship Titanium Studio Reveal (Apple Hardware)',
      url: 'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=1400&q=85',
      source: 'Flagship Hardware Studio',
    },
    {
      title: 'Super Retina XDR Zero-Bezel 120Hz OLED Display',
      url: 'https://images.unsplash.com/photo-1510557880182-3d4d3cba35a5?auto=format&fit=crop&w=1400&q=85',
      source: 'OLED Display Showcase',
    },
    {
      title: '2nm Silicon Neural Processor Wafer Architecture',
      url: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=85',
      source: 'Silicon Macro Lab',
    },
    {
      title: 'Triple 48MP Periscope Telephoto Camera Optics',
      url: 'https://images.unsplash.com/photo-1592750475338-74b7b21085ab?auto=format&fit=crop&w=1400&q=85',
      source: 'Optical Engineering',
    },
    {
      title: 'Silicon-Carbon Battery & MagSafe Fast Charge',
      url: 'https://images.unsplash.com/photo-1585060544812-6b45742d762f?auto=format&fit=crop&w=1400&q=85',
      source: 'Hardware Architecture',
    },
    {
      title: 'Flagship Lineup Showcase on Dark Studio Pedestal',
      url: 'https://images.unsplash.com/photo-1678685888221-cda773a3dcdb?auto=format&fit=crop&w=1400&q=85',
      source: 'Keynote Finale Studio',
    },
  ],
  'animation-3d': [
    {
      title: 'Pixar 3D Cozy Nursery Clinic Stage',
      url: '/3d_dialogue_clinic_stage.jpg',
      source: 'SYNAPES 3D Dialogue Stage Plate',
    },
    {
      title: 'Pixar 3D Sunny Flower Garden Stage',
      url: '/3d_dialogue_garden_stage.jpg',
      source: 'SYNAPES 3D Dialogue Stage Plate',
    },
    {
      title: 'Pixar 3D Enchanted Forest Stage Plate',
      url: '/3d_forest_stage_1.jpg',
      source: 'SYNAPES 3D Animation Studio',
    },
    {
      title: 'Pixar 3D Rainbow Festival Clearing Stage',
      url: '/3d_forest_stage_2.jpg',
      source: 'SYNAPES 3D Animation Studio',
    },
    {
      title: '3D Insects Morning Exercise in Meadow',
      url: '/3d_insect_scene_1.jpg',
      source: 'SYNAPES 3D Animation Studio',
    },
    {
      title: '3D Insects Flying & Dancing in Sunlight',
      url: '/3d_insect_scene_2.jpg',
      source: 'SYNAPES 3D Animation Studio',
    },
  ],
};

// ============================================================================
// 1B. CURATED MULTI-DOMAIN INTERNET VIDEO B-ROLL POOLS (.webm/.mp4 verified)
// ============================================================================
export const DOMAIN_VIDEO_BROLL_POOLS = {
  'ai-cyber': [
    {
      title: 'Semiconductor Chip Assembly at NXP Cleanroom Facility',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/cf/Ouderen_maken_chips_bij_NXP.webm/Ouderen_maken_chips_bij_NXP.webm.480p.vp9.webm',
      source: 'NXP / Wikimedia Commons Video',
    },
    {
      title: 'Modern AI Infrastructure & Smart Metropolis 4K Skyline',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/7/75/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm.480p.vp9.webm',
      source: 'Wikimedia Commons 4K Timelapse',
    },
    {
      title: 'Autonomous Photovoltaic Micro Robot',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/1/12/Photovoltaic_bug_mini_robot.webm/Photovoltaic_bug_mini_robot.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Video',
    },
    {
      title: 'Robotics Fire-Fighting Automated Platform',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/d/d0/The_Iris_Robot_of_the_Bureau_of_Fire_Protection.webm/The_Iris_Robot_of_the_Bureau_of_Fire_Protection.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Video',
    },
  ],
  science: [
    {
      title: 'Pillars of Creation — Eagle Nebula Deep Space Observation',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/f/f6/PIA25433-PillarsOfCreation-EagleNebula.webm/PIA25433-PillarsOfCreation-EagleNebula.webm.480p.vp9.webm',
      source: 'NASA / Wikimedia Commons',
    },
    {
      title: 'Hubble Space Telescope Carina Nebula Flythrough',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/1/19/Hubble_Carina_Nebula_Video.ogv/Hubble_Carina_Nebula_Video.ogv.480p.vp9.webm',
      source: 'NASA / Wikimedia Commons',
    },
    {
      title: 'Planetary Earth Flyby Rotation Sequence',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm.480p.vp9.webm',
      source: 'NASA Galileo Archive',
    },
    {
      title: 'Helix Nebula Multi-Wavelength Astronomical Visualization',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/5/58/Helix_nebula.ogg/Helix_nebula.ogg.480p.vp9.webm',
      source: 'NASA / ESA Commons',
    },
  ],
  finance: [
    {
      title: 'Urban Financial District Timelapse Footage',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/7/75/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm.480p.vp9.webm',
      source: 'Wikimedia Commons 4K Timelapse',
    },
    {
      title: 'Semiconductor Industrial Production & Global Tech Supply Chain',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/cf/Ouderen_maken_chips_bij_NXP.webm/Ouderen_maken_chips_bij_NXP.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Archive',
    },
    {
      title: 'Global Macroeconomic Trade Routes & Orbital Earth View',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm.480p.vp9.webm',
      source: 'NASA Galileo Archive',
    },
  ],
  news: [
    {
      title: 'Global Metropolis Architectural Timelapse',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/7/75/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Timelapse',
    },
    {
      title: 'Planetary Earth Telemetry View from Orbit',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm.480p.vp9.webm',
      source: 'NASA Earth Archive',
    },
    {
      title: 'Cleanroom High-Tech Semiconductor Manufacturing Hub',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/cf/Ouderen_maken_chips_bij_NXP.webm/Ouderen_maken_chips_bij_NXP.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Industrial',
    },
  ],
  geopolitics: [
    {
      title: 'Global Orbital Telemetry & Geostrategic View',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm.480p.vp9.webm',
      source: 'NASA / Wikimedia Commons',
    },
    {
      title: 'Metropolitan Infrastructure & Global Trade Panorama',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/7/75/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm.480p.vp9.webm',
      source: 'Wikimedia Commons 4K Timelapse',
    },
  ],
  hardware: [
    {
      title: 'Cleanroom Silicon Fabrication & Assembly',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/cf/Ouderen_maken_chips_bij_NXP.webm/Ouderen_maken_chips_bij_NXP.webm.480p.vp9.webm',
      source: 'NXP / Wikimedia Commons',
    },
    {
      title: 'Autonomous Robotics Hardware Platform',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/d/d0/The_Iris_Robot_of_the_Bureau_of_Fire_Protection.webm/The_Iris_Robot_of_the_Bureau_of_Fire_Protection.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Hardware',
    },
    {
      title: 'Photovoltaic Micro Hardware Prototype',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/1/12/Photovoltaic_bug_mini_robot.webm/Photovoltaic_bug_mini_robot.webm.480p.vp9.webm',
      source: 'Wikimedia Commons Hardware',
    },
  ],
  history: [
    {
      title: 'Planetary History & Global Civilization Overview',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm.480p.vp9.webm',
      source: 'Historical Orbital Archive',
    },
    {
      title: 'Architectural Heritage Time-Lapse Chronicle',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/7/75/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm.480p.vp9.webm',
      source: 'Wikimedia Commons',
    },
  ],
  travel: [
    {
      title: 'Scenic Mountain & Skyline Time-Lapse Panorama',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/7/75/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm/2160p_Demo_-_3840x2160_pixel_4k_Video_-_a_timelapse_project_by_Florian_Friedrich.webm.480p.vp9.webm',
      source: 'Wikimedia Commons 4K Timelapse',
    },
    {
      title: 'Blue Marble Earth Horizon Panorama',
      url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm/Earth_rotation_during_Galileo_flyby_%28ap070514%29.webm.480p.vp9.webm',
      source: 'NASA Archive',
    },
  ],
};

/**
 * Phân loại lĩnh vực chủ đề (Domain Classification) từ câu truy vấn Tiếng Việt / Tiếng Anh
 */
export function classifyTopicDomain(query = '') {
  const q = String(query || '').toLowerCase();

  if (
    /hoạt hình|3d|pixar|disney|thiếu nhi|đếm số|nhảy múa|côn trùng|cào cào|châu chấu|bọ rùa|ong vàng|bướm|kiến|chú thỏ|đàn thỏ|thỏ con|thỏ bông|bị ốm|bác sĩ|nói chuyện|đối thoại|hội thoại|dialogue|nhiều giọng|nhiều kiểu giọng|bài hát thiếu nhi|nursery rhyme|counting song|cartoon|animation|insect|grasshopper|rabbit|bunny/.test(
      q
    )
  ) {
    return 'animation-3d';
  }

  if (
    /(?<![\p{L}\p{N}])(?:bán dẫn|vi mạch|tiến trình 2nm|2nm|siêu chip|chip|trí tuệ nhân tạo|ai|chatgpt|gemini|claude|deepseek|nvidia|robot|siêu máy tính|trung tâm dữ liệu|data center|supercomputer|semiconductor|microchip|cyber|phần mềm)(?![\p{L}\p{N}])/iu.test(
      q
    )
  ) {
    return 'ai-cyber';
  }

  if (
    /(?<![\p{L}\p{N}])(?:năng lượng hạt nhân|điện hạt nhân|lò phản ứng|smr|vũ trụ|sao hỏa|hố đen|thiên hà|nasa|spacex|khoa học|vật lý|lượng tử|y học|sinh học|dna|ung thư|sức khỏe|giấc ngủ|space|universe|mars|science|quantum|medical)(?![\p{L}\p{N}])/iu.test(
      q
    )
  ) {
    return 'science';
  }

  if (
    /chiến sự|chiến tranh|quân sự|iran|israel|ukraine|nato|tên lửa|(?:vũ khí|đầu đạn|tên lửa|chiến tranh|thử)\s+hạt nhân|biển đông|biển đỏ|biên giới|xung đột|hạm đội|tàu sân bay|không kích|cấm vận|ngoại giao|địa chính trị|lầu năm góc|trung đông|triều tiên|đài loan|war|military|missile|conflict|pentagon|navy/.test(
      q
    )
  ) {
    return 'geopolitics';
  }

  if (
    /giá vàng|chứng khoán|cổ phiếu|bitcoin|crypto|lãi suất|lạm phát|fed|ngân hàng|tỷ giá|usd|bất động sản|nhà đất|kinh tế|tài chính|thuế|thương mại|xuất khẩu|gdp|gold|stock|market|finance|economy/.test(
      q
    )
  ) {
    return 'finance';
  }

  if (
    /bản tin|thời sự|tin tức|tin nóng|điểm tin|24h|báo chí|xã hội|pháp luật|chính sách|bão|lũ|thời tiết|breaking news|news/.test(
      q
    )
  ) {
    return 'news';
  }

  if (
    /lịch sử|cổ đại|triều đại|chiến dịch|điện biên phủ|kim tự tháp|ai cập|đế chế|la mã|khảo cổ|di sản|tài liệu lịch sử|văn minh|history|ancient|empire|pyramid|documentary/.test(
      q
    )
  ) {
    return 'history';
  }

  if (
    /ẩm thực|món ăn|nấu ăn|phở|bún|cà phê|nhà hàng|đường phố|đặc sản|công thức|bếp|food|cooking|cuisine|coffee|recipe/.test(
      q
    )
  ) {
    return 'food';
  }

  if (
    /du lịch|khám phá|đà lạt|hạ long|sapa|phú quốc|hội an|nhật bản|châu âu|thiên nhiên|biển|núi|travel|nature|resort|landscape/.test(
      q
    )
  ) {
    return 'travel';
  }

  if (
    /bóng đá|thể thao|world cup|ngoại hạng anh|champions league|u23|tập gym|chạy bộ|marathon|football|soccer|sports|fitness/.test(
      q
    )
  ) {
    return 'sports';
  }

  if (
    /iphone|ipad|macbook|samsung|galaxy|xiaomi|pixel|oppo|smartphone|điện thoại|laptop|tai nghe|camera|apple/.test(
      q
    )
  ) {
    return 'hardware';
  }

  return 'news';
}

export function extractSearchKeywords(rawQuery = '') {
  let cleaned = String(rawQuery || '')
    .replace(/^\/[a-z0-9-_]+:\s*/i, '')
    .replace(
      /^(?:một\s+|1\s+)?(?:dự\s+án\s+)?(?:kịch\s+bản\s+)?(?:phim\s+tài\s+liệu(?:\s+khoa\s+học|\s+công\s+nghệ|\s+lịch\s+sử)?|phóng\s+sự|bản\s+tin(?:\s+thời\s+sự)?|chương\s+trình|video|clip)(?:\s+(?:năm\s+)?20\d\d)?\s*:?\s*/iu,
      ''
    )
    .replace(
      /(?<![\p{L}\p{N}])(?:sẽ\s+tập\s+trung\s+vào\s+việc|tập\s+trung\s+vào\s+việc|tập\s+trung\s+vào|xoay\s+quanh\s+việc|nói\s+về\s+việc|phim\s+tài\s+liệu|tài\s+liệu|tạo|làm|xây\s+dựng|viết|dựng|bản\s+tin|thời\s+sự|tin\s+tức|video|kịch\s+bản|phân\s+tích|tình\s+hình|diễn\s+biến|toàn\s+cảnh|chi\s+tiết|mới\s+nhất|hiện\s+nay|hôm\s+nay|cũng\s+như|đột\s+phá|cuộc\s+đua|cung\s+cấp|toàn\s+cầu|thế\s+hệ\s+mới|về|của|cho|vào|việc|sẽ|đang|và|với)(?![\p{L}\p{N}])/giu,
      ' '
    )
    .replace(/["'“”\-–—():,;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) {
    return String(rawQuery || 'Thời sự quốc tế').trim();
  }
  return cleaned;
}

export const OFF_DOMAIN_TECH_NOISE_REGEX =
  /đô\s*vật|wrestler|wwe|adam\s+(?:joseph\s+)?copeland|rated-r\s+superstar|tên\s+lửa|pac-3|patriot|chiến\s+hào|bouresches|trench|machine\s+guns|wwi|world\s+war/i;

/**
 * Ánh xạ từ khóa Tiếng Việt -> Tiếng Anh chuyên ngành (Unicode boundary chuẩn cho Tiếng Việt) để tìm nguồn ảnh/video chính xác từ Wikimedia & NASA.
 */
const VI_TO_EN_TOPIC_MAP = [
  [/edge\s*ai|trí\s*tuệ\s*nhân\s*tạo\s*(?:tại\s*)?biên/iu, 'edge computing artificial intelligence NPU'],
  [/\bnpu\b|neural\s*processing|chip\s*silicon|silicon\s*npu/iu, 'neural processing unit semiconductor microchip'],
  [/nhân\s*vật\s*3d|hoạt\s*hình\s*3d|3d\s*character|three\.?js|sadtalker/iu, '3D character animation rendering'],
  [/edit\s*video|dựng\s*video|hậu\s*kỳ\s*video/iu, 'video editing timeline compositing'],
  [/(?<![\p{L}\p{N}])(?:bán dẫn|vi mạch|tiến trình 2nm|wafer|quang khắc|chip)(?![\p{L}\p{N}])/iu, 'semiconductor microchip wafer'],
  [/(?<![\p{L}\p{N}])(?:năng lượng hạt nhân|điện hạt nhân|lò phản ứng|hạt nhân sạch|smr)(?![\p{L}\p{N}])/iu, 'nuclear reactor clean energy'],
  [/(?<![\p{L}\p{N}])(?:trung tâm dữ liệu|siêu máy tính|server|data center|supercomputer)(?![\p{L}\p{N}])/iu, 'data center supercomputer'],
  [/(?<![\p{L}\p{N}])(?:trí tuệ nhân tạo|ai|chatgpt|gemini|deepseek)(?![\p{L}\p{N}])/iu, 'artificial intelligence'],
  [/(?<![\p{L}\p{N}])(?:người máy|robot)(?![\p{L}\p{N}])/iu, 'robotics robot'],
  [/(?<![\p{L}\p{N}])(?:năng lượng mặt trời|điện mặt trời)(?![\p{L}\p{N}])/iu, 'solar energy panel'],
  [/(?<![\p{L}\p{N}])(?:điện gió|tuabin gió)(?![\p{L}\p{N}])/iu, 'wind turbine renewable energy'],
  [/(?<![\p{L}\p{N}])(?:năng lượng xanh|năng lượng sạch|năng lượng tái tạo|cung cấp điện|lưới điện)(?![\p{L}\p{N}])/iu, 'clean energy power grid'],
  [/(?<![\p{L}\p{N}])(?:sao hỏa|hành tinh đỏ)(?![\p{L}\p{N}])/iu, 'mars rover'],
  [/(?<![\p{L}\p{N}])(?:vũ trụ|thiên hà|tên lửa|phi thuyền|nasa)(?![\p{L}\p{N}])/iu, 'spacecraft rocket nebula'],
  [/(?<![\p{L}\p{N}])(?:xe điện|ô tô điện|pin)(?![\p{L}\p{N}])/iu, 'electric vehicle battery'],
  [/(?<![\p{L}\p{N}])(?:chứng khoán|tài chính|kinh tế|ngân hàng)(?![\p{L}\p{N}])/iu, 'stock market finance'],
  [/(?<![\p{L}\p{N}])(?:giá vàng|vàng sjc)(?![\p{L}\p{N}])/iu, 'gold bullion finance'],
  [/(?<![\p{L}\p{N}])(?:y tế|y học|bệnh viện|tế bào|vaccine)(?![\p{L}\p{N}])/iu, 'medical laboratory'],
  [/(?<![\p{L}\p{N}])(?:việt nam|hà nội|hồ chí minh|đà nẵng)(?![\p{L}\p{N}])/iu, 'vietnam'],
  [/(?<![\p{L}\p{N}])(?:quân sự|tàu sân bay|hạm đội)(?![\p{L}\p{N}])/iu, 'aircraft carrier naval'],
  [/(?<![\p{L}\p{N}])(?:lịch sử|di sản|cổ đại)(?![\p{L}\p{N}])/iu, 'ancient architecture heritage'],
];

export const NON_TOPIC_MEDIA_TITLE_REGEX =
  /screw|anchor|toy|cartoon|game|icon|logo|flag|pronunciation|spoken|wikipedia|album|song|romance|drama|meme|triều nguyễn|châu bản|tự điển|lệ làng|hương lệ|khải định|bảo đại|trung-kỳ|nam-kỳ|bắc-kỳ|htnb|tạp chí|newspaper|gazette|manuscript|calligraphy|sapèque|djvu|certificate|herbarium|specimen|streetcar|tramway|leica|comet|cheetah|viadukt|universidad|university|college|lebanese|hofstadter|bouresches|trench|machine_guns|wrestler|copeland|textbook|bookcover|book_cover|flowchart|schematic|diagram|signature|coat_of_arms|seal_of|crest|emblem|screenshot|map_of|frequency|allocation|relative_phase|histogram|plot|waveform|spectrum|chart|graph|geforce|gt218|8400gs|quadro|radeon|spec|specs|specification|datasheet|infobox|comparison|benchmark|table|slide|presentation|pinout|die_shot|list_of|timeline_of|unicode|font|typeface|text_only|transcript|subtitles|black_screen|zoom_into_a_microchip|cynhadledd|sonification/i;

export const PHOTO_REALISM_BOOST_REGEX =
  /photo|portrait|conference|keynote|headquarters|campus|factory|event|stage|press|launch|interview|server|datacenter|chip|wafer|silicon|cleanroom|robot|laboratory|stadium/i;

export function translateQueryToEnglishKeywords(rawQuery = '') {
  const q = String(rawQuery || '').trim();
  const terms = [];
  for (const [regex, en] of VI_TO_EN_TOPIC_MAP) {
    if (regex.test(q)) {
      terms.push(en);
    }
  }
  // Keep pure ASCII/English words >= 2 chars using Unicode-safe word boundaries (never split Vietnamese words like "phát")
  const asciiMatches = q.match(/(?<![\p{L}\p{N}])[A-Za-z][A-Za-z0-9]{1,}(?![\p{L}\p{N}])/gu) || [];
  const noiseEn = new Set([
    'and', 'the', 'for', 'with', 'video', 'clip', 'news', 'phim', 'nam', 'cua', 'cho', 'vao',
    'nay', 'hom', 'ngay', 'thang', 'moi', 'nhat', 'gia', 'tai', 'trong', 'nhu', 'sau', 'truoc', 'khi',
  ]);
  for (const w of asciiMatches) {
    const low = w.toLowerCase();
    if (!noiseEn.has(low) && w.length >= 2) {
      if (!terms.join(' ').toLowerCase().includes(low)) {
        terms.push(w);
      }
    }
  }
  const joined = terms.slice(0, 5).join(' ').trim();
  return joined || extractSearchKeywords(q);
}

export function buildLocalEditorialSvg(title = 'SYNAPES Documentary Plate', domain = 'news') {
  const paletteByDomain = {
    'ai-cyber': { bg1: '#07111e', bg2: '#0f172a', accent: '#38bdf8', label: 'AI & SEMICONDUCTOR TELEMETRY' },
    science: { bg1: '#050816', bg2: '#111827', accent: '#a855f7', label: 'SCIENTIFIC RESEARCH ARCHIVE' },
    finance: { bg1: '#041418', bg2: '#0b222a', accent: '#10b981', label: 'GLOBAL MARKETS & MACRO DATA' },
    geopolitics: { bg1: '#180c0e', bg2: '#1f1624', accent: '#f43f5e', label: 'INTERNATIONAL BRIEFING DESK' },
    history: { bg1: '#1a120b', bg2: '#2c1e12', accent: '#f59e0b', label: 'HISTORICAL ARCHIVE' },
  };
  const pal = paletteByDomain[domain] || { bg1: '#0b0f19', bg2: '#18181b', accent: '#38bdf8', label: 'EDITORIAL BROADCAST' };
  const safeTitle = String(title || 'SYNAPES Broadcast')
    .replace(/[<>&"']/g, ' ')
    .slice(0, 64);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${pal.bg1}"/>
      <stop offset="100%" stop-color="${pal.bg2}"/>
    </linearGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="${pal.accent}" stroke-opacity="0.12" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1280" height="720" fill="url(#g)"/>
  <rect width="1280" height="720" fill="url(#grid)"/>
  <circle cx="960" cy="240" r="220" fill="${pal.accent}" fill-opacity="0.09"/>
  <circle cx="320" cy="520" r="180" fill="${pal.accent}" fill-opacity="0.06"/>
  <rect x="88" y="230" width="1104" height="240" rx="20" fill="#000000" fill-opacity="0.45" stroke="${pal.accent}" stroke-opacity="0.45" stroke-width="2"/>
  <text x="128" y="295" fill="${pal.accent}" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="3">${pal.label}</text>
  <text x="128" y="370" fill="#ffffff" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="800">${safeTitle}</text>
  <rect x="128" y="405" width="320" height="6" rx="3" fill="${pal.accent}"/>
</svg>`;
  return { buffer: Buffer.from(svg, 'utf8'), contentType: 'image/svg+xml; charset=utf-8' };
}
