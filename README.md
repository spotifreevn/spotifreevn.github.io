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
supabase/music-catalog.sql  Kho nhạc tự động: bảng, quyền, lịch chạy (chạy sau setup.sql)
supabase/functions/music-sync/  Edge Function đồng bộ kho nhạc (iTunes, Apple Music, MusicBrainz)
src/
  pages/Admin.tsx      Trang quản trị: đăng nhập, thêm bài hát, thêm album
  pages/Auth.tsx       Đăng nhập / đăng ký thành viên
  store/auth.ts        Tài khoản thành viên, đồng bộ thư viện lên Supabase
  lib/remoteCatalog.ts Nạp nhạc đã tải lên từ Supabase vào danh mục
  data/catalog.json    Nhạc quốc tế tự do (Jamendo, Creative Commons)
  data/catalog.ts      Đọc danh mục, tra cứu album/nghệ sĩ/thể loại
  lib/youtube.ts       Trình phát YouTube nhúng (không còn dùng cho danh mục hiện tại)
  components/Video.tsx Đặt khung video vào khung "Đang phát" hoặc cửa sổ nổi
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
Thành viên không sửa được nhạc: chỉ tài khoản trong `public.admins` mới thêm / xóa bài hát và album.

Chỉ tải lên nhạc bạn có quyền phát hành (nhạc của bạn, nhạc được cấp phép, nhạc Creative Commons…): đăng nhạc
có bản quyền của người khác lên web công khai là vi phạm bản quyền.

### Kho nhạc tự động

Spotifree tự bổ sung nghệ sĩ, album, bài hát, ảnh bìa và bảng xếp hạng, không cần nhập tay. Chỉ dùng nguồn miễn
phí, không cần khóa API:

| Nguồn | Dùng cho |
| --- | --- |
| Bảng xếp hạng Apple Music (RSS), iTunes Search và iTunes Lookup | Bảng xếp hạng theo khu vực (Việt Nam trước), nghệ sĩ, toàn bộ album / EP / đĩa đơn của nghệ sĩ, danh sách bài, ảnh bìa, đoạn nghe thử 30 giây |
| MusicBrainz (1 yêu cầu/giây) | Mã MusicBrainz, ISRC, quốc gia, bí danh nghệ sĩ, loại bản phát hành, khi khớp chắc chắn |

Không dùng Last.fm (khóa API hiện cần gói Pro trả phí) và không dùng Spotify làm nguồn nhạc.

Đây là **thông tin bài hát** (metadata), không phải nguồn âm thanh: các API này chỉ cho đoạn nghe thử 30 giây,
luôn kèm huy hiệu Apple Music. Nghe cả bài: xem "Nghe cả bài qua Apple Music" bên dưới. Không tải, không lưu âm thanh
từ các nguồn này.

Cách hoạt động:

- Bốn việc, mỗi việc có lịch riêng (chỉnh ở **Studio → Nguồn dữ liệu**): **Nhạc mới & bảng xếp hạng** mỗi 12 giờ;
  **Nghệ sĩ**, **Album**, **Bài hát & metadata** mỗi 24 giờ. pg_cron gọi `music_tick()` mỗi 10 phút; hàm này
  chỉ gọi Edge Function khi có việc đến hạn. Mỗi lượt chạy tối đa khoảng 2 phút (giới hạn gói miễn phí); việc
  còn dở tự chạy tiếp ở lượt sau.
- Chống trùng: mã của nguồn → ISRC → mã MusicBrainz → nghệ sĩ / album → tên và phiên bản. Remix, Live,
  Acoustic, Không lời, Remaster không bao giờ bị gộp với bản gốc. Trường hợp không chắc chắn vào danh sách
  **Cần xác minh**.
- Dữ liệu từ API nằm ở bảng riêng (`music_*`). Bài hát, album, nghệ sĩ tải lên Studio **chỉ được đọc**: mục
  trùng được liên kết tới bản ghi Studio (`local_*_id`), không sửa, không xóa, không đổi ID.
- **Studio → Nguồn dữ liệu**: số liệu, mục mới trong 24 giờ, lịch và trạng thái từng việc, nút đồng bộ, chạy lại
  khi lỗi, tìm và nhập nghệ sĩ / album / bài từ iTunes, theo dõi nghệ sĩ (lấy toàn bộ album), lịch sử và lỗi.

Giới hạn của API miễn phí: không có ảnh nghệ sĩ và tiểu sử; iTunes trả tối đa 200 album mỗi nghệ sĩ; MusicBrainz
có ít dữ liệu nhạc Việt; không có lượt nghe thật nên không có mục "gợi ý theo lượt nghe".

Cài đặt (chạy lại được nhiều lần, giữ nguyên dữ liệu):

1. **SQL Editor**: dán và chạy `supabase/music-catalog.sql` (sau `setup.sql`). File tạo / cập nhật bảng, quyền
   và lịch chạy; không xóa, không reset bảng nào của Studio.
2. Triển khai Edge Function (cần Node, đăng nhập Supabase trong trình duyệt khi được hỏi):
   ```bash
   npx supabase login
   npx supabase functions deploy music-sync --project-ref <mã dự án> --no-verify-jwt
   ```
   (`--no-verify-jwt` vì lịch chạy gửi token riêng; function tự kiểm tra token đó hoặc tài khoản quản trị.)
3. **Studio → Nguồn dữ liệu** → **Đồng bộ tất cả**.

Thử đồng bộ trên máy, không cần Supabase (gọi API thật, lưu trong bộ nhớ, đọc dữ liệu Studio chỉ để liên kết,
chạy 2 lần để kiểm tra trùng lặp):

```bash
node scripts/music-sync-check.ts vn,us 50 "Tên nghệ sĩ"
```

### Nghe cả bài: Studio, Apple Music, video YouTube chính thức

Bài trong kho nhạc tự động phát cả bài ngay trong trình phát Spotifree, theo thứ tự:

1. **Bài đã tải lên Studio** (cùng tên, cùng nghệ sĩ): phát file của Spotifree.
2. **Apple Music** qua [MusicKit on the Web](https://developer.apple.com/musickit/) chính thức: cho người nghe đã
   kết nối tài khoản Apple Music **có gói đang hoạt động** (Cài đặt → Apple Music). Apple phát nhạc (DRM, bản
   quyền); Spotifree chỉ báo cho MusicKit bài nào, không tải, không lưu âm thanh.
3. **Video chính thức trên YouTube** (miễn phí, cho mọi người nghe): phát bằng trình phát nhúng chính thức của
   YouTube (IFrame Player API). Theo điều khoản của YouTube, video luôn hiện (khung Đang phát hoặc cửa sổ nhỏ) và
   quảng cáo của YouTube (nếu có) không bị chặn. Spotifree không tải, không lưu âm thanh.
4. Không có nguồn nào ở trên: chỉ có đoạn nghe thử 30 giây, ghi rõ là nghe thử, không bao giờ đưa vào hàng đợi
   như bài đầy đủ.

#### Video YouTube chính thức (miễn phí)

Edge Function `youtube-match` tìm video của từng bài bằng [YouTube Data API v3](https://developers.google.com/youtube/v3)
(miễn phí, 10.000 đơn vị/ngày; mỗi lần tìm 100 đơn vị). Chỉ nhận video của kênh **chính chủ**: kênh "… - Topic"
do YouTube tạo từ bản thu hãng đĩa gửi, kênh riêng của nghệ sĩ hoặc kênh VEVO; tên bài phải khớp, thời lượng phải
gần đúng; loại bản cover, karaoke, remix, live, sped up…, video reup, video không cho nhúng, giới hạn tuổi hoặc
bị chặn ở Việt Nam. Bài chỉ được tìm khi có người phát lần đầu; kết quả lưu vào `music_tracks.youtube_id`
nên mỗi bài chỉ tìm một lần (không thấy thì 30 ngày sau tìm lại). Khoảng 50–100 bài mới mỗi ngày; hết hạn mức
thì bài chưa tìm phát đoạn nghe thử và tìm lại hôm sau.

Cài đặt (không mất phí, không cần thẻ):

1. [console.cloud.google.com](https://console.cloud.google.com/) → tạo dự án (ví dụ `Spotifree`) →
   **APIs & Services → Library** → **YouTube Data API v3** → **Enable**.
2. **APIs & Services → Credentials → Create credentials → API key**. Sửa khóa: **API restrictions → Restrict
   key → YouTube Data API v3** → Save. (Không đặt giới hạn website: khóa chỉ dùng trên máy chủ Supabase.)
3. Supabase → **Edge Functions → Secrets**: thêm `YOUTUBE_API_KEY` (dán khóa). Tùy chọn `YOUTUBE_REGION`
   (mặc định `VN`: video phải phát được ở Việt Nam). Không đưa khóa vào mã nguồn.
4. Supabase → **SQL Editor**: chạy lại `supabase/music-catalog.sql` (thêm cột `youtube_id`, `youtube_channel`,
   `youtube_checked_at`; không xóa, không đổi dữ liệu nào).
5. Triển khai: `npx supabase functions deploy youtube-match --project-ref <mã dự án> --no-verify-jwt`.

Chưa làm các bước trên thì mọi thứ như cũ (bài chỉ có nghe thử). Ứng dụng iOS chưa dùng nguồn này (trình phát
YouTube không phát nhúng trong ứng dụng iOS).

#### Apple Music

Mã bài Apple Music lấy đúng từ iTunes (`?i=` trong liên kết bài), nên không ghép nhầm bản Remix / Live.
Tài khoản không có gói: Apple chỉ cho 30 giây, Spotifree phát hiện, dừng và báo, không giả vờ phát cả bài.
Hiện chỉ có trên web (ứng dụng Windows và iOS chưa hỗ trợ MusicKit on the Web).

Cài đặt (cần [Apple Developer Program](https://developer.apple.com/programs/), 99 USD/năm):

1. developer.apple.com → **Certificates, Identifiers & Profiles → Identifiers → +** → **Media IDs** → mô tả
   `Spotifree`, identifier ví dụ `media.io.github.spotifreevn` → bật **MusicKit** → Register.
2. **Keys → +** → tên `Spotifree MusicKit` → bật **Media Services (MusicKit, ShazamKit, Apple Music Feed)** →
   Configure → chọn Media ID ở bước 1 → Register → **Download** file `AuthKey_XXXXXXXXXX.p8` (chỉ tải được
   một lần) và ghi lại **Key ID**.
3. **Team ID**: developer.apple.com → Account → Membership details.
4. Supabase → **Edge Functions → Secrets** (Dashboard): thêm
   `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID` và `APPLE_MUSIC_PRIVATE_KEY` (dán toàn bộ nội dung file .p8, kể cả
   dòng `-----BEGIN PRIVATE KEY-----`). Tùy chọn `APPLE_MUSIC_ORIGINS`: các trang được dùng token, cách nhau
   bằng dấu phẩy (mặc định `https://spotifreevn.github.io` và localhost). Không đưa file .p8 vào GitHub
   (`.gitignore` đã chặn `*.p8`).
5. Triển khai: `npx supabase functions deploy apple-music-token --project-ref <mã dự án> --no-verify-jwt`.
   Function ký Developer Token (ES256, 12 giờ, chỉ dùng được trên các trang ở bước 4); khóa .p8 không rời máy chủ.

Người nghe: **Cài đặt → Apple Music → Kết nối Apple Music** (cửa sổ đăng nhập của Apple). Music User Token do
MusicKit giữ trong trình duyệt, không lưu vào database Spotifree. Có nút Kiểm tra kết nối và Ngắt kết nối.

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
