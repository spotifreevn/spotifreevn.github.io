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

Tải bộ cài: **https://github.com/spotifreevn/spotifreevn.github.io/releases/latest** (tệp `Spotifree Setup x.y.z.exe`).

```bash
npm run desktop:start  # build rồi mở app
npm run desktop:dist   # tạo bộ cài release/Spotifree Setup 0.3.0.exe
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
src/
  data/catalog-vn.json Nhạc Việt (Apple Music: thông tin bài hát + đoạn nghe thử 30 giây)
  data/catalog.json    Nhạc quốc tế tự do (Jamendo, Creative Commons)
  data/catalog.ts      Đọc danh mục, tra cứu album/nghệ sĩ/thể loại
  lib/spotify.ts       Kết nối Spotify Premium: đăng nhập, tìm bài, phát trọn bài (Web Playback SDK)
  components/Spotify.tsx  Nút / hộp "Kết nối Spotify", nút "Nghe trọn bài"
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

### Nhạc Việt

V-Pop, Rap Việt, Gen Z Việt, Indie, Ballad, R&B, Chill & Lo-fi, Dân gian đương đại, Bolero & Trữ tình, Nhạc Trịnh,
EDM, Rock và Nhạc Tết (64 nghệ sĩ, gần 1.000 bài). Tên bài, album, ảnh bìa, thời lượng và **đoạn nghe thử 30 giây chính
thức** lấy từ Apple Music (iTunes Search API); ảnh nghệ sĩ từ Deezer. Spotifree không lưu hay sao chép file nhạc.

**Nghe trọn bài:** bấm **Kết nối Spotify** (cần Spotify Premium). Spotifree trở thành một thiết bị Spotify Connect và phát
bài hát đầy đủ, chỉ âm thanh, qua Spotify Web Playback SDK (`src/lib/spotify.ts`). Lần đầu cần tạo một app miễn phí trên
[developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) (hộp "Kết nối Spotify" hướng dẫn từng bước):

- Redirect URI: `https://spotifreevn.github.io/` (chạy trên máy: `http://127.0.0.1:5173/`)
- Chọn **Web API** và **Web Playback SDK**
- Chế độ phát triển của Spotify cho tối đa **5 người dùng**, thêm email ở *Settings → User Management*
- Muốn mọi người khỏi phải dán Client ID: build với `VITE_SPOTIFY_CLIENT_ID=<client id>`

Spotify chỉ cho phát trọn bài trong trình duyệt máy tính (Chrome, Edge, Firefox, Safari). Trên điện thoại và app Windows,
Spotifree phát đoạn 30 giây, kèm nút **Mở trong Spotify** cho từng bài.

Thêm nghệ sĩ: thêm một dòng vào `scripts/vn-sources.mjs`, rồi chạy:

```bash
node scripts/fetch-vn.mjs        # tạo lại src/data/catalog-vn.json
```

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
