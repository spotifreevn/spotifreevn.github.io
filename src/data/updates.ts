/** "Tin cập nhật": what's new in Spotifree, newest first. */
export interface Update {
  version: string
  date: string
  title: string
  items: string[]
}

export const UPDATES: Update[] = [
  {
    version: '1.3.0',
    date: '2026-12-07',
    title: 'Nghe cả bài miễn phí từ video chính thức',
    items: [
      'Bài trên bảng xếp hạng, album và trang nghệ sĩ giờ nghe được cả bài ngay trong trình phát Spotifree, miễn phí: phát từ video chính thức trên YouTube (kênh của nghệ sĩ, VEVO hoặc kênh "Topic" của hãng đĩa), có thanh thời gian, tua, hàng đợi và tự sang bài kế.',
      'Video hiện trong khung Đang phát theo điều khoản của YouTube; YouTube có thể chèn quảng cáo. Khung "Nguồn" ghi rõ bài đang phát từ kênh nào.',
      'Chỉ nhận video chính chủ, đúng bài: không lấy bản cover, karaoke, remix, live hay video đăng lại. Bài chưa có video chính thức vẫn là nghe thử 30 giây và được ghi rõ.',
      'Bài đã tải lên Studio vẫn phát từ bản của Spotifree trước tiên.',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-07',
    title: 'Phát cả bài từ bảng xếp hạng',
    items: [
      'Bài trên bảng xếp hạng mà Spotifree đã có (tải lên ở Studio) giờ phát cả bài ngay trong trình phát, có thanh thời gian, hàng đợi và lượt nghe; nút phát màu cam. Bài chưa có vẫn là nghe thử 30 giây.',
      'Bấm ảnh bìa một bài để mở album; bấm tên bài để xem trang bài hát, bấm tên nghệ sĩ để xem nghệ sĩ và toàn bộ album.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-07',
    title: 'Kho nhạc tự cập nhật',
    items: [
      'Spotifree tự bổ sung nghệ sĩ, album, EP, đĩa đơn và bài hát mới từ iTunes và Apple Music theo lịch: nhạc mới mỗi 12 giờ, nghệ sĩ, album và thông tin bài hát mỗi 24 giờ. Không cần nhập tay.',
      'Mỗi bài hát có trang riêng: album, nghệ sĩ, thời lượng, phiên bản (Remix, Live, Acoustic, Không lời, Remaster) và các phiên bản khác của cùng bài.',
      'Khám phá có thêm "Vừa thêm vào kho nhạc", "Nghệ sĩ trong kho nhạc" và trang duyệt toàn bộ nghệ sĩ, album, bài hát.',
      'Album và nghệ sĩ đã có trong thư viện Spotifree hiện nút mở thẳng bản trên Spotifree.',
      'Studio → Nguồn dữ liệu: đồng bộ tất cả hoặc từng phần, chạy lại khi lỗi, tìm và nhập nghệ sĩ / album / bài từ iTunes, theo dõi nghệ sĩ, danh sách "Cần xác minh" cho mục có thể trùng, lịch riêng cho từng việc.',
      'Bỏ Last.fm (khóa API hiện cần gói trả phí). Thông tin bổ sung lấy từ MusicBrainz, miễn phí.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-07',
    title: 'Bảng xếp hạng tự động',
    items: [
      'Trang chủ có thêm "Thịnh hành tại Việt Nam", "Album mới ra mắt", "Nghệ sĩ đang nổi bật" và bảng xếp hạng quốc tế, lấy từ bảng xếp hạng Apple Music và tự cập nhật theo lịch.',
      'Trang Khám phá mới: bảng xếp hạng theo khu vực, lọc theo thể loại, album mới phát hành, nghệ sĩ nổi bật; mỗi album và nghệ sĩ có trang riêng với danh sách bài hát đầy đủ.',
      'Tìm kiếm có thêm mục "Trên Apple Music" cho bài hát chưa có trong thư viện Spotifree.',
      'Những bài này chỉ có thông tin và đoạn nghe thử 30 giây do Apple cung cấp; bấm huy hiệu Apple Music để nghe bản đầy đủ ở Apple Music.',
      'Studio → Nguồn dữ liệu: xem trạng thái từng nguồn, lịch sử đồng bộ, chạy đồng bộ thủ công và chọn khu vực, số bài, lịch cập nhật.',
    ],
  },
  {
    version: '1.0.4',
    date: '2026-12-07',
    title: 'Sửa tiêu đề bảng Đang phát',
    items: [
      'Bảng Đang phát (cả Kính lỏng và Cổ điển): dòng "Đang phát từ" đứng yên, chỉ phần bên dưới cuộn, nên ảnh và chữ không còn trôi lẫn sau tiêu đề; dải tiêu đề không còn bị hụt một khoảng bên phải.',
    ],
  },
  {
    version: '1.0.3',
    date: '2026-12-07',
    title: 'Kính lỏng đồng bộ',
    items: [
      'Mọi khung trong Kính lỏng giờ là cùng một loại kính: đầu trang chủ, album, nghệ sĩ, danh sách phát, thể loại, hồ sơ và thẻ "Nghệ sĩ nổi bật" chỉ còn một lớp màu mỏng, không còn mảng màu đặc che kính.',
      'Ảnh lớn ở đầu trang tan dần xuống kính, không còn đường cắt ngang.',
      'Tiêu đề "Đang phát từ" trên bảng Đang phát hết viền cứng: nội dung cuộn mờ dần phía sau nó.',
    ],
  },
  {
    version: '1.0.2',
    date: '2026-12-07',
    title: 'Kính trong suốt hơn',
    items: [
      'Kính lỏng trong hơn: khung thanh bên, trang và bảng Đang phát gần như không phủ màu, ánh sáng phía sau hiện xuyên qua; độ dày của kính nằm ở viền sáng và bóng đổ nhiều lớp.',
      'Viền kính bắt sáng theo con trỏ, mặt kính có vệt phản chiếu dịu chạy theo.',
      'Núm âm lượng và núm thanh tua là giọt kính, phồng lên khi kéo rồi nảy lại.',
      'Kính ngả nhẹ theo màu chủ đạo của bài đang phát (chỉ một màu, không có ảnh bìa phía sau).',
      'Thêm "Giảm độ trong suốt" trong Cài đặt nhanh → Hiển thị (giao diện Kính lỏng): khung đặc, viền rõ, chữ dễ đọc hơn.',
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-07',
    title: 'Bỏ hình nền từ ảnh bìa',
    items: [
      'Kính lỏng: bỏ hình nền lấy từ ảnh bìa bài hát; phía sau các khung kính chỉ còn nền tối với ánh sáng màu dịu, trôi chậm, không hiện ảnh bìa hay hình nghệ sĩ.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-07',
    title: 'Spotifree 1.0',
    items: [
      'Phiên bản 1.0 trên web và app Windows: giao diện Kính lỏng, Hòa trộn thông minh, chế độ Toàn màn hình mượt mà, thanh cuộn mới.',
      'App Windows 1.0.0: tải từ nút "Tải app cho Windows"; vùng nút thu nhỏ, phóng to, đóng cửa sổ giờ trong suốt, hình nền chạy tới tận mép cửa sổ.',
    ],
  },
  {
    version: '0.22.1',
    date: '2026-12-07',
    title: 'Sửa lỗi hiển thị',
    items: [
      'Tên nghệ sĩ, tên album và danh sách phát không còn bị gãy chữ (như "Thăn" + "g") khi cửa sổ nhỏ hoặc mở bảng Đang phát: cỡ chữ theo độ rộng khung, không theo cửa sổ.',
      'Danh sách bài hát trong khung hẹp ẩn cột Album để tiêu đề, nghệ sĩ và lượt nghe hiện đủ, không bị cắt.',
      'Điện thoại: hàng nút trên trang nghệ sĩ nằm gọn một hàng, "Theo dõi" không còn xuống dòng; thanh cuộn nổi trên trang như cũ, không chiếm chỗ.',
    ],
  },
  {
    version: '0.22.0',
    date: '2026-12-07',
    title: 'Thanh cuộn mới',
    items: [
      'Thanh cuộn tự vẽ, không còn mũi tên và màu xám của Windows; nằm gọn bên trong góc bo của khung.',
      'Lúc đọc chỉ là một vạch mảnh; rê chuột vào khung thì hiện rõ, rê lên thanh thì to ra, đang cuộn thì sáng lên.',
      'Cổ điển: giọt sơn mài đổi màu từ vàng hổ phách sang cam san hô rồi hồng khi cuộn xuống cuối trang.',
      'Kính lỏng: viên kính trong có viền sáng, bắt ánh sáng theo con trỏ như các nút kính.',
    ],
  },
  {
    version: '0.21.3',
    date: '2026-12-07',
    title: 'Kính lỏng trong thật sự',
    items: [
      'Các khung kính giờ trong suốt: nhìn rõ ảnh bìa bài đang phát ở phía sau, chỉ hơi dịu đi, không còn bị phủ đục một màu.',
      'Ảnh bìa làm hình nền được cắt vuông ở giữa như ảnh bìa thật, không còn hai sọc đen hai bên; mép màn hình tối dần để chữ vẫn dễ đọc.',
    ],
  },
  {
    version: '0.21.2',
    date: '2026-12-07',
    title: 'Toàn màn hình mượt hơn',
    items: [
      'Mở chế độ Toàn màn hình không còn giật: nền phủ lên trước, trình duyệt chuyển toàn màn hình phía sau, rồi ảnh bìa, tên bài và nút điều khiển mới trồi lên.',
      'Thoát cũng vậy: trở về cửa sổ trước, rồi màn hình mờ dần đi, không khựng giữa chừng.',
      'Trình phát thu nhỏ hiện đúng giao diện, không còn trắng trơn.',
    ],
  },
  {
    version: '0.21.1',
    date: '2026-12-07',
    title: 'Trang chủ tự cập nhật',
    items: [
      'Mọi nghệ sĩ có bài hát đều tự lên trang chủ, không cần chọn hay xác minh: nghệ sĩ vừa có bài mới được đưa lên trước, thứ tự đổi mới mỗi ngày.',
      'Trang thể loại và mục nghệ sĩ liên quan cũng hiện đủ mọi nghệ sĩ; dấu xác minh chỉ còn là dấu tích cạnh tên.',
    ],
  },
  {
    version: '0.21.0',
    date: '2026-12-07',
    title: 'Kính lỏng: khúc xạ, ánh sáng, chuyển động lỏng',
    items: [
      'Nút, ô tìm kiếm và thanh phát nhạc là những viên kính trong: mép kính bẻ cong hình phía sau như thấu kính thật (Chrome, Edge và app Windows).',
      'Viền kính bắt sáng theo con trỏ chuột hoặc ngón tay; nền ánh sáng trôi chậm theo màu bài đang phát.',
      'Chuyển động lỏng: nút phồng lên khi rê chuột, lún xuống khi bấm rồi nảy lại; menu mọc ra từ nút; giọt kính trượt sang trang bạn chọn.',
      'Thanh trên cùng nổi trên trang, nội dung cuộn bên dưới mờ dần ở mép.',
      'Điện thoại: thanh tab và trình phát nổi trên trang, thanh tab thu gọn khi cuộn xuống.',
      'Kính trong hơn hẳn: ảnh bìa bài đang phát làm hình nền phía sau, các khung chỉ phủ một lớp kính mỏng.',
    ],
  },
  {
    version: '0.20.0',
    date: '2026-12-07',
    title: 'Giao diện Kính lỏng (thử nghiệm)',
    items: [
      'Giao diện mới Kính lỏng: các khung trong suốt như kính mờ, nền ánh sáng rực hơn theo màu ảnh bìa bài đang phát, viền bắt sáng, nút bóng bẩy.',
      'Đổi lại giao diện cũ trong Cài đặt nhanh → Hiển thị → Giao diện → Cổ điển.',
    ],
  },
  {
    version: '0.19.0',
    date: '2026-12-07',
    title: 'Hòa trộn thông minh',
    items: [
      'Tự động phát chọn bài hợp tông, cùng nhịp, giữ năng lượng và hợp gu bạn: dựa trên bài bạn thích, nghệ sĩ bạn theo dõi, bài bạn nghe hết hay bỏ qua.',
      'Hòa trộn đúng lúc bài hát kết thúc: bỏ qua khoảng lặng ở đầu và cuối bài, kéo dài theo đoạn nhạc nhỏ dần, rút ngắn khi hai bài lệch tông.',
      'Hiệu ứng chuyển bài: ảnh bìa bài cũ lùi lại, bài mới tiến lên, dòng ánh sáng chảy theo làn sóng âm nối hai bài, kèm tông và nhịp (BPM).',
      'Studio phân tích nhịp, tông và năng lượng của từng bài; bài mới tải lên được phân tích tự động.',
      'Studio: Nhập hàng loạt, thả nhiều file nhạc và ảnh một lần, tự đọc tên bài, nghệ sĩ, album, năm, ảnh bìa; tự tạo nghệ sĩ, album còn thiếu.',
      'Trang album có ảnh bìa làm nền, danh sách bài hiện ảnh và tên album; Studio trên điện thoại có nút quay lại trang nghe nhạc.',
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-07',
    title: 'Thanh thời gian sóng âm, trang đăng nhập mới',
    items: [
      'Thanh thời gian dạng sóng âm: phần đã nghe chuyển sắc hổ phách → cam, vệt sáng lướt nhẹ khi đang phát, rê chuột xem trước giờ, kéo để tua.',
      'Trang Đăng nhập và Đăng ký làm mới: ảnh nghệ sĩ, nút chuyển nhanh, báo Caps Lock, thanh đo độ mạnh mật khẩu.',
      'Bảng chào mừng khi mở Spotifree và trang Bản quyền & gỡ bỏ.',
      'Menu tài khoản và Cài đặt nhanh không còn bị che chữ, ở mọi cỡ chữ.',
      'Tiêu đề tiếng Việt thoáng hơn: chữ không dính, dấu không chạm dòng trên.',
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-06',
    title: 'Diện mạo mới: Hổ phách & Son',
    items: [
      'Bộ nhận diện riêng của Spotifree: màu hổ phách chuyển sang đỏ son trên nền đen ấm, lấy cảm hứng từ tranh sơn mài Việt.',
      'Logo mới: chữ "S" vẽ bằng một làn sóng âm, có trên web, ứng dụng Windows và iPhone.',
      'Trình phát nổi bo tròn ở cuối màn hình, thanh tiến trình chạy dọc mép trên.',
      'Trang chủ và Khám phá thành một nút chuyển hai phần; Studio cũng mang màu mới.',
      'Tự báo khi có bản Spotifree mới, bấm "Tải lại" là dùng ngay.',
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-06',
    title: 'Chuyển bài mượt, Tự động phát và nút thông báo',
    items: [
      'Lướt nghe: nghe nhanh 15 giây đoạn hay nhất của từng bài trong album, lướt như xem video ngắn.',
      'Chuyển tiếp bài hát: bài sau được tải sẵn rồi hòa trộn với bài trước (1–12 giây), hoặc vào ngay không khoảng lặng (phát liền mạch).',
      'Tự động phát: hết danh sách thì nhạc không dừng mà phát tiếp các bài tương tự (tắt được trong Cài đặt).',
      'Sắp xếp danh sách bài hát theo tên A→Z / Z→A, nghệ sĩ, lượt nghe, độ dài…',
      'Bản phát hành chung và khách mời (feat.): đĩa đơn của nhiều nghệ sĩ hiện trong danh sách đĩa nhạc của từng người, khách mời thấy bài ở mục Có sự góp mặt.',
      'Chuông ở thanh trên cùng: báo ngay khi nghệ sĩ bạn theo dõi ra bài mới.',
      'Trang Có gì mới: nhạc mới trên Spotifree và tin cập nhật của ứng dụng, lưu hoặc phát ngay.',
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-06',
    title: 'Menu tài khoản mới',
    items: [
      'Hồ sơ, Tài khoản, Gần đây, Cài đặt và Hỗ trợ ngay trong menu tài khoản.',
      'Chế độ nghe riêng tư: nghe mà không lưu vào lịch sử.',
      'Đổi tên hiển thị và mật khẩu ngay trong app.',
    ],
  },
  {
    version: '0.14.0',
    date: '2026-12-06',
    title: 'Tài khoản thành viên',
    items: ['Đăng ký miễn phí để nghe nhạc; khách vẫn xem được mọi trang.', 'Đăng xuất thì nhạc dừng ngay.'],
  },
  {
    version: '0.13.3',
    date: '2026-12-06',
    title: 'Kéo giãn hai bên',
    items: ['Kéo cạnh thư viện và bảng Đang phát để đổi độ rộng, bấm đúp để về mặc định.'],
  },
  {
    version: '0.13.0',
    date: '2026-12-06',
    title: 'Giai điệu chung',
    items: ['Mời bạn bè cùng tạo một danh sách phát trộn gu nghe nhạc của mọi người.', 'Xóa danh sách phát có thể hoàn tác.'],
  },
  {
    version: '0.12.0',
    date: '2026-12-06',
    title: 'Trang nghệ sĩ mới',
    items: ['Ảnh bìa, dấu xác minh, người nghe hằng tháng, danh sách đĩa nhạc và mục Giới thiệu.'],
  },
]

export const LATEST_UPDATE = UPDATES[0]
const SEEN_KEY = 'spotifree-updates-seen'

export const updatesSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === LATEST_UPDATE.version
  } catch {
    return true
  }
}
export const markUpdatesSeen = () => {
  try {
    localStorage.setItem(SEEN_KEY, LATEST_UPDATE.version)
  } catch {
    /* storage blocked */
  }
}
