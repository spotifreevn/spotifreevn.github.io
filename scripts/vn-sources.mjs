// Vietnamese genres and artists for `node scripts/fetch-vn.mjs`, which takes
// each artist's songs from the Apple Music catalog (iTunes Search API).
//
// To add an artist: add a line with an id, the name as written on Apple Music,
// a genre, and `genz: true` to include them in "Gen Z Việt".

export const genres = [
  {
    id: 'genz',
    name: 'Gen Z Việt',
    color: '#8c1932'
  },
  {
    id: 'vpop',
    name: 'V-Pop',
    color: '#e8115b'
  },
  {
    id: 'rap',
    name: 'Rap Việt',
    color: '#ba5d07'
  },
  {
    id: 'indie',
    name: 'Indie Việt',
    color: '#477d95'
  },
  {
    id: 'ballad',
    name: 'Ballad',
    color: '#8d67ab'
  },
  {
    id: 'rnb',
    name: 'R&B & Soul',
    color: '#1e3264'
  },
  {
    id: 'chill',
    name: 'Chill & Lo-fi',
    color: '#27856a'
  },
  {
    id: 'folk',
    name: 'Dân gian đương đại',
    color: '#e13300'
  },
  {
    id: 'bolero',
    name: 'Bolero & Trữ tình',
    color: '#a56752'
  },
  {
    id: 'trinh',
    name: 'Nhạc Trịnh',
    color: '#503750'
  },
  {
    id: 'edm',
    name: 'EDM Việt',
    color: '#0d73ec'
  },
  {
    id: 'rock',
    name: 'Rock Việt',
    color: '#e91429'
  },
  {
    id: 'tet',
    name: 'Nhạc Tết',
    color: '#d84000'
  }
]

/** @type {{id: string, name: string, genre: string, genz?: boolean}[]} */
export const artists = [
  // V-Pop
  { id: 'son-tung-m-tp', name: 'Sơn Tùng M-TP', genre: 'vpop' },
  { id: 'mono', name: 'MONO', genre: 'vpop', genz: true },
  { id: 'duc-phuc', name: 'Đức Phúc', genre: 'vpop' },
  { id: 'amee', name: 'AMEE', genre: 'vpop', genz: true },
  { id: 'soobin', name: 'SOOBIN', genre: 'vpop', genz: true },
  { id: 'tang-duy-tan', name: 'Tăng Duy Tân', genre: 'vpop', genz: true },
  { id: 'duong-domic', name: 'Dương Domic', genre: 'vpop', genz: true },
  { id: 'quang-hung-masterd', name: 'Quang Hùng MasterD', genre: 'vpop', genz: true },
  { id: 'my-anh', name: 'Mỹ Anh', genre: 'vpop', genz: true },
  { id: 'phuong-ly', name: 'Phương Ly', genre: 'vpop' },
  { id: 'bich-phuong', name: 'Bích Phương', genre: 'vpop' },
  { id: 'orange', name: 'Orange', genre: 'vpop' },

  // Rap Việt
  { id: 'hieuthuhai', name: 'HIEUTHUHAI', genre: 'rap', genz: true },
  { id: 'den', name: 'Đen', genre: 'rap' },
  { id: 'binz', name: 'Binz', genre: 'rap' },
  { id: 'mck', name: 'RPT MCK', genre: 'rap', genz: true },
  { id: 'low-g', name: 'Low G', genre: 'rap', genz: true },
  { id: 'negav', name: 'Negav', genre: 'rap', genz: true },
  { id: 'rhyder', name: 'RHYDER', genre: 'rap', genz: true },
  { id: 'wxrdie', name: 'Wxrdie', genre: 'rap', genz: true },
  { id: 'phap-kieu', name: 'Pháp Kiều', genre: 'rap', genz: true },
  { id: 'captain-boy', name: 'Captain Boy', genre: 'rap', genz: true },
  { id: 'andree-right-hand', name: 'Andree Right Hand', genre: 'rap' },
  { id: 'justatee', name: 'JustaTee', genre: 'rap' },

  // Indie Việt
  { id: 'ngot', name: 'Ngọt', genre: 'indie' },
  { id: 'vu', name: 'Vũ.', genre: 'indie', genz: true },
  { id: 'ca-hoi-hoang', name: 'Cá Hồi Hoang', genre: 'indie' },
  { id: 'chillies', name: 'Chillies', genre: 'indie' },
  { id: 'da-lab', name: 'Da LAB', genre: 'indie' },

  // Ballad
  { id: 'my-tam', name: 'Mỹ Tâm', genre: 'ballad' },
  { id: 'ha-anh-tuan', name: 'Hà Anh Tuấn', genre: 'ballad' },
  { id: 'erik', name: 'ERIK', genre: 'ballad', genz: true },
  { id: 'van-mai-huong', name: 'Văn Mai Hương', genre: 'ballad' },
  { id: 'thuy-chi', name: 'Thùy Chi', genre: 'ballad' },
  { id: 'quoc-thien', name: 'Quốc Thiên', genre: 'ballad' },
  { id: 'bui-truong-linh', name: 'Bùi Trường Linh', genre: 'ballad', genz: true },

  // R&B & Soul
  { id: 'vu-cat-tuong', name: 'Vũ Cát Tường', genre: 'rnb' },
  { id: 'tlinh', name: 'tlinh', genre: 'rnb', genz: true },
  { id: 'grey-d', name: 'GREY D', genre: 'rnb', genz: true },
  { id: 'hoang-dung', name: 'Hoàng Dũng', genre: 'rnb', genz: true },
  { id: 'wren-evans', name: 'Wren Evans', genre: 'rnb', genz: true },
  { id: 'obito', name: 'Obito', genre: 'rnb', genz: true },
  { id: 'madihu', name: 'Madihu', genre: 'rnb', genz: true },

  // Chill & Lo-fi
  { id: 'thinh-suy', name: 'Thịnh Suy', genre: 'chill', genz: true },
  { id: 'phung-khanh-linh', name: 'Phùng Khánh Linh', genre: 'chill', genz: true },
  { id: 'thang', name: 'Thắng', genre: 'chill', genz: true },
  { id: 'wala', name: 'Wala', genre: 'chill', genz: true },
  { id: 'kai-dinh', name: 'Kai Đinh', genre: 'chill' },

  // Dân gian đương đại
  { id: 'hoa-minzy', name: 'Hòa Minzy', genre: 'folk', genz: true },
  { id: 'hoang-thuy-linh', name: 'Hoàng Thùy Linh', genre: 'folk' },
  { id: 'phuong-my-chi', name: 'Phương Mỹ Chi', genre: 'folk', genz: true },

  // Bolero & Trữ tình
  { id: 'quang-le', name: 'Quang Lê', genre: 'bolero' },
  { id: 'nhu-quynh', name: 'Như Quỳnh', genre: 'bolero' },
  { id: 'dan-nguyen', name: 'Đan Nguyên', genre: 'bolero' },
  { id: 'phi-nhung', name: 'Phi Nhung', genre: 'bolero' },
  { id: 'huong-lan', name: 'Hương Lan', genre: 'bolero' },

  // Nhạc Trịnh
  { id: 'khanh-ly', name: 'Khánh Ly', genre: 'trinh' },
  { id: 'hong-nhung', name: 'Hồng Nhung', genre: 'trinh' },

  // EDM Việt
  { id: 'masew', name: 'Masew', genre: 'edm' },
  { id: 'k-icm', name: 'K-ICM', genre: 'edm' },
  { id: 'hoaprox', name: 'Hoaprox', genre: 'edm' },

  // Rock Việt
  { id: 'buc-tuong', name: 'Bức Tường', genre: 'rock' },
  { id: 'microwave', name: 'Microwave', genre: 'rock' },
  { id: 'ngu-cung', name: 'Ngũ Cung', genre: 'rock' },
]
