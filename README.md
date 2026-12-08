# Spotifree

Ứng dụng nghe nhạc theo phong cách Spotify, **một bộ code chạy trên Web, Windows và iOS**.
Viết bằng Vite + React + TypeScript + Tailwind CSS + Zustand.

| Nền tảng | Công nghệ | Lệnh | Kết quả |
| --- | --- | --- | --- |
| Web | PWA | `npm run build` | thư mục `dist/` |
| Windows | Electron | `npm run desktop:dist` | `release/Spotifree Setup x.y.z.exe` |
| iOS | Capacitor | `npm run ios:sync` rồi build bằng Xcode trên Mac | project Xcode trong `ios/` |

Giao diện tự chuyển sang bố cục điện thoại (tab dưới, mini player, trình phát toàn màn hình) khi màn hình hẹp hơn 768px.

## Phát triển

```bash
npm install
npm run dev            # web: http://localhost:5173
npm run desktop:dev    # cửa sổ Windows, tự tải lại khi sửa code
```

## Web

```bash
npm run build          # ra dist/
npm run preview        # xem thử bản build
```

Đang chạy tại **https://spotifreevn.github.io/** (GitHub Pages, repo `spotifreevn/spotifreevn.github.io`).
Mỗi lần `git push` lên nhánh `main`, workflow `.github/workflows/pages.yml` tự build và cập nhật web
(xem tiến trình ở tab **Actions** của repo). Repo tên `<owner>.github.io` nên web chạy ở gốc `/`; nếu đổi tên repo khác, workflow tự build với `BASE_PATH=/<repo>/`.

GitHub Pages không hỗ trợ chuyển hướng, nên workflow chép `index.html` thành `404.html` để mọi đường dẫn
con (ví dụ `/album/...`) vẫn mở được app.

Web là một PWA: trên Chrome/Edge có nút "Cài đặt ứng dụng"; trên iPhone mở bằng Safari →
Chia sẻ → **Thêm vào MH chính** để dùng như app, không cần App Store.
PWA chỉ cài được khi web chạy trên HTTPS.

## Windows

Tải bộ cài (tải thẳng file .exe): **https://github.com/spotifreevn/spotifreevn.github.io/releases/latest/download/Spotifree-Setup.exe**

Các bản cũ và ghi chú thay đổi: https://github.com/spotifreevn/spotifreevn.github.io/releases

Mỗi lần phát hành, ngoài `Spotifree Setup x.y.z.exe` nhớ tải lên thêm một bản tên cố định `Spotifree-Setup.exe` để link trên luôn trỏ tới bản mới nhất.

```bash
npm run desktop:start  # build rồi mở app
npm run desktop:dist   # tạo bộ cài release/Spotifree Setup 0.10.1.exe
```

- `electron/main.cjs`: cửa sổ, thanh tiêu đề tối, chặn mở link lạ trong app
- `electron/preload.cjs`: báo cho web biết đang chạy trong app Windows
- Phím media trên bàn phím và bảng điều khiển media của Windows hoạt động sẵn
- Bộ cài chưa ký số (code signing), nên Windows SmartScreen sẽ cảnh báo "Unknown publisher".
  Muốn hết cảnh báo cần mua chứng chỉ ký mã.

## iOS

Build app iOS **bắt buộc dùng macOS + Xcode** (giới hạn của Apple).

```bash
npm run ios:sync       # build web và chép vào ios/App/App/public
npm run ios:open       # mở Xcode (chỉ trên Mac)
```

Trong Xcode: chọn Team (tài khoản Apple), cắm iPhone rồi bấm ▶ Run.
Đã cấu hình sẵn: phát nhạc nền khi khóa màn hình (`UIBackgroundModes: audio`), thanh trạng thái chữ trắng,
icon và màn hình khởi động.

Không có Mac thì có thể:

- Dùng bản **PWA** (xem phần Web), hoặc
- Build trên cloud có máy Mac: Codemagic, GitHub Actions (`macos` runner), Ionic Appflow.

Đưa lên App Store cần tài khoản Apple Developer (99 USD/năm).

## Tính năng

- Trình phát: phát/tạm dừng, bài trước/sau, tua, âm lượng, trộn bài, lặp lại (tất cả / một bài)
- Danh sách chờ, Bài hát đã thích, danh sách phát (tạo/sửa/xóa), lưu album, theo dõi nghệ sĩ
- Trang chủ, Tìm kiếm (không phân biệt dấu), Album, Nghệ sĩ, Thể loại
- Tệp cục bộ: thêm nhạc từ máy, lưu trong IndexedDB
- Nhớ bài đang nghe, hàng đợi, âm lượng; điều khiển bằng phím media (Media Session API)
- Lời bài hát (nút micro ở trình phát): lời thường, hoặc lời chạy theo bài khi nhập dạng LRC; chữ sáng dần theo từng chữ khi lời được canh theo chữ (lời chỉ canh theo câu thì sáng cả câu); tự hiện dấu chấm ở đoạn dạo đầu, dạo nhạc giữa bài và kết bài; bấm một câu để nhảy tới đó
- Hẹn giờ tắt nhạc (nút mặt trăng): 5–60 phút, nhỏ dần rồi dừng; hoặc dừng khi hết bài đang phát
- Cân bằng âm lượng (Cài đặt → Phát nhạc): bài thu âm to được giảm cho đều với bài khác. Cần bài đã được phân tích
  (Studio → Phân tích nhạc; bài phân tích trước đây được phân tích lại để đo độ to)
- Phát nhạc tương tự: từ menu của bài hát, hoặc menu "…" ở trang nghệ sĩ; chỉ dùng nhạc có trên Spotifree
- Hồ sơ công khai (Hồ sơ → Hồ sơ công khai, mặc định tắt): người khác tìm thấy (Tìm kiếm → Người nghe), theo dõi
  được bạn; chỉ hiện tên, không bao giờ hiện email
- Chia sẻ danh sách phát (menu "…" → Chia sẻ): đăng lên hồ sơ, sao chép liên kết (ai có liên kết cũng xem và phát
  được), mời cộng tác (ai mở lời mời và tham gia thì cùng thêm / xóa bài), ngừng chia sẻ. Bài từ máy không được chia sẻ
- Tổng kết năm (menu tài khoản → Tổng kết năm): phút nghe, lượt nghe, bài hát và nghệ sĩ nghe nhiều nhất, thể loại.
  Chỉ người nghe đó xem được; không ghi lúc Nghe riêng tư; tính từ ngày cập nhật này
- Nội dung nhạy cảm: quản trị viên đánh dấu E trong Studio → Sửa bài hát; người nghe tắt "Cho phép nội dung nhạy cảm"
  (Cài đặt → Phát nhạc) để bỏ qua các bài này
- Ngôn ngữ: Tiếng Việt (mặc định), English (US), English (UK). Chọn bằng nút lá cờ trên thanh trên cùng, trong Cài đặt
  nhanh, ở trang Đăng nhập hoặc bảng chào mừng; lựa chọn lưu trên máy (`spotifree-lang`). Studio chỉ có tiếng Việt.
  - Chữ tiếng Việt trong mã là "khóa": viết `t('Câu tiếng Việt {0}', x)`, rồi thêm câu tiếng Anh vào
    `src/i18n/en.ts`; số ít / số nhiều viết `'{0} song|{0} songs'` (chọn theo con số đầu tiên). Bản UK tự đổi chính tả
    từ bản US (`src/lib/i18n.ts`). Thiếu câu nào thì hiện tiếng Việt.
  - `node scripts/check-i18n.mjs` liệt kê câu chưa dịch và câu có `{0}` không khớp.

### Phím tắt (máy tính)

| Phím | Chức năng |
| --- | --- |
| `Space` | Phát / tạm dừng |
| `Ctrl + →` / `Ctrl + ←` | Bài tiếp / bài trước |
| `Ctrl + ↑` / `Ctrl + ↓` | Tăng / giảm âm lượng |
| `Shift + →` / `Shift + ←` | Tua tới / lùi 5 giây |

## Cấu trúc

```
supabase/setup.sql     Bảng dữ liệu, kho file và quyền (chạy một lần trên Supabase)
supabase/stats.sql     Studio → Thống kê, sửa / xóa tài khoản (chạy sau setup.sql)
supabase/features.sql  Tính năng cho người nghe: tự xóa tài khoản, quên mật khẩu, lời bài hát, hồ sơ công khai,
                       chia sẻ và cộng tác danh sách phát… (chạy sau stats.sql)
supabase/security.sql  Xác minh 2 lớp cho quản trị viên, khóa đổi email / mật khẩu quản trị từ Studio
                       (chạy sau cùng; chạy lại được)
src/
  pages/Admin.tsx      Trang quản trị: đăng nhập, thêm bài hát, thêm album
  pages/Auth.tsx       Đăng nhập / đăng ký thành viên
  store/auth.ts        Tài khoản thành viên, đồng bộ thư viện lên Supabase
  lib/remoteCatalog.ts Nạp nhạc đã tải lên từ Supabase vào danh mục
  data/catalog.json    Nhạc quốc tế tự do (Jamendo, Creative Commons)
  data/catalog.ts      Đọc danh mục, tra cứu album/nghệ sĩ/thể loại
  store/               Trình phát, thư viện, bài hát, trạng thái UI
  lib/platform.ts      Nhận biết Web / Windows / iOS, bố cục điện thoại
  lib/localFiles.ts    Tệp nhạc cục bộ (IndexedDB)
  lib/color.ts         Lấy màu chủ đạo từ ảnh bìa để tô nền
  components/          Sidebar, PlayerBar, Mobile (tab, mini player, trình phát toàn màn hình), ...
  pages/               Các trang
electron/              App Windows
ios/                   Project Xcode (Capacitor)
public/                Icon, manifest PWA, service worker
```

## Nội dung nhạc

### Nhạc Việt (trang quản trị)

Nhạc Việt do quản trị viên tự tải lên ở **https://spotifreevn.github.io/admin**. Dữ liệu và file nhạc lưu trên
[Supabase](https://supabase.com) (gói miễn phí: 1 GB lưu trữ, mỗi file tối đa 50 MB; dự án tạm dừng nếu 1 tuần
không có ai truy cập).

Trang quản trị có 2 mục:

- **Thêm bài hát:** tên bài hát, nghệ sĩ / nhóm nhạc / ban nhạc, album (có sẵn, tạo mới, hoặc đĩa đơn), hình bài
  hát, hình album, file nhạc, năm phát hành, thể loại.
- **Thêm album:** tên album, nghệ sĩ hoặc nhóm nhạc / ban nhạc, hình album, năm phát hành, thể loại.

Cho cả thư viện một lần: ở đầu Studio, khung **Lời bài hát cho cả thư viện** → **Tìm lời cho … bài**. Studio tìm từng bài,
so với lời đang có rồi chia nhóm: chưa có lời và tìm được bản khớp (chọn sẵn), lời đang có bị lệch giờ, đang là lời thường,
độ dài bài khác, đã khớp, và không tìm được (tự canh nhịp). Lời bạn đã nhập chỉ bị thay khi bạn tick. Bấm **Lưu lời cho … bài**.

Lời bài hát nhập ở **Sửa bài hát → Lời bài hát** (cần chạy `supabase/features.sql`). Từng bài: bấm **Tìm lời tự động**:
Studio tìm lời đã canh giờ theo câu trên [LRCLIB](https://lrclib.net) (kho lời bài hát miễn phí do người dùng đóng góp; chỉ lấy lời,
không lấy nhạc) theo tên bài, nghệ sĩ và độ dài bài, rồi bạn chọn bản, bấm **Nghe thử & chỉnh lệch** để dời cả bài sớm hoặc trễ
nếu cần, và bấm Lưu. Lời thuộc về tác giả bài hát. Hoặc dán lời thường, hoặc lời dạng
LRC (`[00:12.30] Câu hát`) để lời chạy theo bài hát. Hoặc dán lời thường rồi bấm **Canh nhịp**: nghe bài và bấm Space
mỗi khi ca sĩ hát câu (hoặc chữ) tiếp theo, Enter khi ca sĩ ngừng hát để nhạc dạo, Backspace để lùi; có thể giảm tốc độ phát
xuống 0,75× hoặc 0,5×. Kết quả lưu dạng LRC mở rộng (`<00:12.80>chữ`).

Cài đặt một lần:

1. Tạo dự án trên supabase.com, mở **SQL Editor**, dán và chạy `supabase/setup.sql`.
2. **Authentication → Users → Add user**: tạo tài khoản quản trị, rồi chạy dòng `insert into public.admins …`
   ở cuối `setup.sql` với email đó.
   **Authentication → Sign In / Providers**: bật **Allow new users to sign up** (cho thành viên đăng ký), tắt
   **Confirm email** (trừ khi bạn tự cài SMTP gửi mail).
3. Ghi URL dự án và anon key vào `.env`: `VITE_SUPABASE_URL=…` và `VITE_SUPABASE_ANON_KEY=…` (hai giá trị này
   công khai được; quyền ghi do `setup.sql` kiểm soát).

### Thành viên

Người nghe đăng ký / đăng nhập ở nút góc trên bên phải (`/signup`, `/login`). Bài hát đã thích, danh sách phát,
album đã lưu và nghệ sĩ đang theo dõi được lưu vào tài khoản (bảng `user_libraries`), mở trên máy nào cũng thấy.
Khách chưa đăng nhập vẫn nghe và lưu thư viện trên máy như trước; khi đăng nhập, thư viện đó được gộp vào tài khoản.
Thành viên không sửa được nhạc: chỉ tài khoản trong `public.admins` mới thêm / xóa bài hát và album. Thành viên
mở `/admin` bị đưa về trang chủ; database cũng từ chối mọi thao tác ghi của họ (RLS).

Mở đăng ký: Supabase → **Authentication → Sign In / Providers** → bật **Allow new users to sign up**, tắt
**Confirm email** (bộ gửi mail có sẵn của Supabase chỉ gửi tới email trong nhóm của bạn).

#### Đăng nhập bằng Google

Nút "Đăng nhập / Đăng ký bằng Google" tự hiện trên web khi Google được bật trong Supabase (chưa có trong ứng
dụng Windows và iOS). Cài đặt, miễn phí:

1. [console.cloud.google.com](https://console.cloud.google.com/) → **APIs & Services → OAuth consent screen**
   (Google Auth Platform → Branding): tên ứng dụng `Spotifree`, email hỗ trợ, đối tượng **External**, rồi
   **Audience → Publish app** để ai cũng đăng nhập được.
2. **Clients → Create client** → loại **Web application** →
   - Authorized JavaScript origins: `https://spotifreevn.github.io`
   - Authorized redirect URIs: `https://<mã dự án>.supabase.co/auth/v1/callback`
   → Create, chép **Client ID** và **Client secret**.
3. Supabase → **Authentication → Sign In / Providers → Google** → bật, dán Client ID và Client secret → Save.
4. Supabase → **Authentication → URL Configuration**: Site URL `https://spotifreevn.github.io`; thêm
   `https://spotifreevn.github.io/**` vào Redirect URLs.

Google chỉ gửi tên, email và ảnh đại diện; Spotifree không thấy mật khẩu Google.

#### Quên mật khẩu, xóa tài khoản

Chạy `supabase/features.sql`. Người nghe tự xóa tài khoản ở **Tài khoản → Xóa tài khoản** (tài khoản quản trị viên
thì không). "Quên mật khẩu?" ở trang Đăng nhập gửi email đặt lại mật khẩu nếu Supabase có bộ gửi mail (SMTP, ở
**Authentication → Emails → SMTP Settings**); chưa có thì yêu cầu hiện trong Studio → Thống kê → Tài khoản người
nghe, quản trị viên đặt mật khẩu mới rồi tự gửi cho người đó.

Nút Google ở trang **Đăng nhập** chỉ mở tài khoản đã có. Email Google chưa đăng ký thì được chuyển sang trang
**Đăng ký** (Google luôn tạo tài khoản ở lần đầu, nên app gọi `cancel_google_signup` trong `stats.sql` để hủy tài
khoản vừa tạo đó). Nút "Đăng ký bằng Google" ở trang Đăng ký tạo tài khoản như bình thường.

#### Thống kê (Studio → Thống kê)

Chạy `supabase/stats.sql` một lần trong SQL Editor (chỉ thêm bảng và hàm mới). Studio → **Thống kê** cho quản trị
viên xem: tổng tài khoản (bao nhiêu qua Google), tài khoản mới, thành viên hoạt động, người vào / lượt truy cập /
lượt xem trang / lượt nghe theo ngày, bài và nghệ sĩ được nghe nhiều nhất, danh sách tài khoản (tìm theo email
hoặc tên). Lượt truy cập được đếm ẩn danh bằng mã ngẫu nhiên trên thiết bị (và mã tài khoản khi đã đăng nhập),
không lưu IP hay thông tin trình duyệt; chỉ quản trị viên đọc được.

Trong danh sách tài khoản, quản trị viên có thể **sửa** (tên hiển thị; email và đặt mật khẩu mới cho tài khoản đăng
nhập bằng email, ví dụ khi người nghe quên mật khẩu) và **xóa** tài khoản (xóa luôn thư viện của họ). Tài khoản
quản trị viên không xóa được: database từ chối, kể cả khi gọi thẳng API. Người bị xóa đang mở Spotifree sẽ tự
đăng xuất trong vòng 1 phút (ngay lập tức khi họ quay lại tab), kèm thông báo "Tài khoản đã bị xóa".

Chỉ tải lên nhạc bạn có quyền phát hành (nhạc của bạn, nhạc được cấp phép, nhạc Creative Commons…): đăng nhạc
có bản quyền của người khác lên web công khai là vi phạm bản quyền.

#### Bảo mật

- **Xác minh 2 lớp (Studio → Bảo mật):** quét mã QR bằng Google Authenticator / Microsoft Authenticator. Sau khi
  chạy `supabase/security.sql`, database chỉ coi một tài khoản là quản trị viên khi lần đăng nhập đó đã nhập mã,
  nên lộ mật khẩu thôi thì không sửa được nhạc hay tài khoản ai. Mất điện thoại: chạy lệnh khôi phục ở đầu file
  `security.sql` trong SQL Editor.
- Mật khẩu do Supabase lưu dạng băm (bcrypt): không ai đọc lại được, kể cả quản trị viên. Mật khẩu mới cần ít nhất
  8 ký tự. Đổi email hay mật khẩu của người nghe từ Studio sẽ đăng xuất họ trên mọi thiết bị; email / mật khẩu của
  tài khoản quản trị viên không đổi được từ Studio.
- Trang web chỉ chạy mã của chính Spotifree (Content-Security-Policy), chỉ kết nối tới Supabase, LRCLIB và Jamendo,
  và không hiện khi bị nhúng vào trang khác.
- Spotifree không thu thập số tài khoản ngân hàng, thẻ hay căn cước: đừng thêm ô nhập những thông tin đó.

### Nhạc quốc tế tự do

Nhạc thật của các nghệ sĩ độc lập trên [Jamendo](https://www.jamendo.com), phát hành theo
giấy phép **Creative Commons**, tìm qua [Openverse API](https://api.openverse.org) (không cần API key).
Nghe trọn bài, cả khi khóa màn hình. Mỗi bài lưu kèm giấy phép và link nguồn.

Danh mục nằm trong `src/data/catalog.json`, được tạo bởi:

```bash
node scripts/fetch-catalog.mjs   # lấy lại danh mục (thể loại, số nghệ sĩ… chỉnh ở đầu file)
```

Script ưu tiên giấy phép cho phép dùng rộng rãi (CC BY, CC BY-SA, CC0) và loại bỏ các bản cover/remix
bài hát có bản quyền của người khác.

Đổi màu chủ đạo: sửa `--color-accent` trong `src/index.css`.
