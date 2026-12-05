// Vietnamese genres and artists for `node scripts/fetch-vn.mjs`.
//
// `seeds` are YouTube video IDs of official music videos (found by searching
// "<artist> official music video"). The script checks each one with YouTube's
// oEmbed endpoint, works out the artist's official channel from them, adds the
// latest uploads of that channel, and matches every video to the song on Apple
// Music for the title, album, artwork and length.
//
// To add an artist: add an entry with a few video IDs from their official channel.

export const genres = [
  // Filled from the artists marked `genz: true`, across genres.
  { id: 'genz', name: 'Gen Z Việt', color: '#8c1932' },
  { id: 'vpop', name: 'V-Pop', color: '#e8115b' },
  { id: 'rap', name: 'Rap Việt', color: '#ba5d07' },
  { id: 'indie', name: 'Indie Việt', color: '#477d95' },
  { id: 'ballad', name: 'Ballad', color: '#8d67ab' },
  { id: 'rnb', name: 'R&B & Soul', color: '#1e3264' },
  { id: 'chill', name: 'Chill & Lo-fi', color: '#27856a' },
  { id: 'folk', name: 'Dân gian đương đại', color: '#e13300' },
  { id: 'bolero', name: 'Bolero & Trữ tình', color: '#a56752' },
  { id: 'trinh', name: 'Nhạc Trịnh', color: '#503750' },
  { id: 'edm', name: 'EDM Việt', color: '#0d73ec' },
  { id: 'rock', name: 'Rock Việt', color: '#e91429' },
  // Filled from every genre by song title (Tết, Xuân, Năm mới).
  { id: 'tet', name: 'Nhạc Tết', color: '#d84000' },
]

/** @type {{id: string, name: string, genre: string, seeds: string[], playlists?: string[], channel?: string, genz?: boolean}[]} */
export const artists = [
  // V-Pop
  { id: 'son-tung-m-tp', name: 'Sơn Tùng M-TP', genre: 'vpop', seeds: ['SlQR9iu09bQ', 'abPmZCZZrFA', 'zoEtcR5EW08', 'niPkap1ozUA', 'FN7ALfpGxiI', '32sYGCOYJUM', 'qGRU3sRbaYw', '6t-MjBazs3o', 'LCyo565N_5w', '30KI5SuECuc'] },
  { id: 'mono', genz: true, name: 'MONO', genre: 'vpop', seeds: ['okz5RIZRT0U', 'CHw1b_1LVBA', '_FITNiYXvO8'] },
  { id: 'duc-phuc', name: 'Đức Phúc', genre: 'vpop', seeds: ['WP9j_S955UE', 'rIXhXaQ8tiM', 'DZDYZ9nRHfU', 'p72xEagHcnI', 'Sgnvq0fhGHA', '__kGJZ-kPno', '2YoIKPOUwIM', 'I49Ul7ttrxE', '_VGm6brq1aI'] },
  { id: 'amee', genz: true, name: 'AMEE', genre: 'vpop', seeds: ['TaJqxfMZMWs', 'ZwDxaM5VBJM', '09Mh7GgUFFA', 'YXkp77tR9vw', 'dob5B007QLQ', 'nqoKRfTHS8A'] },
  { id: 'soobin', genz: true, name: 'SOOBIN', genre: 'vpop', seeds: ['d44UTUSTYKU', 'AiKmVpT_I3o', 'YBNR6iXd0sg', 'CaVc16htVxU', '7mi4rf4xrCE'] },
  { id: 'tang-duy-tan', genz: true, name: 'Tăng Duy Tân', genre: 'vpop', seeds: ['IDksv0Z-dTk', '1So7VBehCQg', 'GpmOn4RyzZI', 'Zj5kEvNIEOs', 'eqTyfoJB074', 'ek6hFhgSMM0'] },
  { id: 'duong-domic', genz: true, name: 'Dương Domic', genre: 'vpop', seeds: ['e-ntR9RqW54', 'AOgFqjeeAGA', 'iYbPndhmLVA', 'VAFjCKxgKvk', 'QGa6FL98h-c', 'r_kefAftC8M'] },
  { id: 'quang-hung-masterd', genz: true, name: 'Quang Hùng MasterD', genre: 'vpop', seeds: ['Ue-91XiLU5w', 'Dh0GtUR0zKY', 'NmO2joWVbGk', 'S0MRfzKaM9E', '-rWEFecV8iw', 'MsD9jh3p1Mg', 'omacvKrg-ys', 'YV_U70X1Rsk'] },
  { id: 'my-anh', genz: true, name: 'Mỹ Anh', genre: 'vpop', seeds: ['Dry527qc6pw', 'lxWIim5Qn10', 'vbqiy6dmn0A', 'gMk4ene3lR4', '964kaJKxiTM', 'mcCRR-E2ZtU', '_gN4EtXLbgQ'] },
  { id: 'phuong-ly', name: 'Phương Ly', genre: 'vpop', seeds: ['3bJkVSMs4dw', '8iX5XtfqwHU', '6jEw-WCjMCk', 'PR_yVho1Txc', 'OqdA6DKV1Fs', 'q2YUtZum9wc', 'h4WX3B3hj4k'] },
  { id: 'bich-phuong', name: 'Bích Phương', genre: 'vpop', seeds: ['-yW8lZHMp8E', 'qJn0uACPdG0', 'sU8G7Q4rUA4', 'ZF3b1nK-TjM', 'JBHTIy3-02Y', '9Q61TZd6gxc'] },
  { id: 'orange', name: 'Orange', genre: 'vpop', seeds: ['g20t_K9dlhU'] },

  // Rap Việt
  { id: 'hieuthuhai', genz: true, name: 'HIEUTHUHAI', genre: 'rap', seeds: ['8sVtL0o-v7U', 'zaYS8tiD0Og', 'NpI4TSgBVTw', 'OLaYISTt65E', 'bfKKVGYMKgs', 'aEAbCjFPtjY', 'MgOZfEPh1vI'] },
  { id: 'den', name: 'Đen', genre: 'rap', seeds: ['JxBnLmCOEJ8', 'UVbv-PJXm14', 'Hqmbo0ROBQw'], playlists: ['PLH_v4r_pvudV5ZrNx9HldKLICIjUSCRLb'] },
  { id: 'binz', name: 'Binz', genre: 'rap', seeds: ['SNES5Y-tYxM', 'Ob2NQwoHKTI', 'j3drE-hlgqE', 'eLKLn5FN70I', 'CU2PtRKBkuw'] },
  { id: 'mck', genz: true, name: 'RPT MCK', genre: 'rap', seeds: ['U0Vr1zotKIo', 'OM_6-e33gaE', 'pXr1XTP7X6o', 'yvYiafklSik', 'jEVf4Iljobc', 'cMVEPqlNH-c'] },
  { id: 'low-g', genz: true, name: 'Low G', genre: 'rap', seeds: ['cI5b71ZBAn0', '3mvIhUZt8hE', 'IGHBSyXKZ8Y', '2nFfVsSy0JU', 'SutaE3lW_8E', 'qzK5je4-pNc', '4kd6YJ1ak4M'] },
  { id: 'negav', genz: true, name: 'Negav', genre: 'rap', seeds: ['7DokoNmzAng', 'GwM-PL9opNY', '8E9CUCVIHWI', 'f6vPOF6-ls8', 'pdEnLlqOCNk', 'PGBUV-t5eu4'] },
  { id: 'rhyder', genz: true, name: 'RHYDER', genre: 'rap', seeds: ['r0woopGUeZg', 'U8VQmgHMngk', 'RWxhmKGmfEo', 'ViFMvUnAn-o', 'HTpP9LVVoNs'], playlists: ['PLruww4rhc1eDdRtBvrmjg6cwXaHBiHwJR'] },
  { id: 'wxrdie', genz: true, name: 'Wxrdie', genre: 'rap', seeds: ['cVm7H5X7urg', 'soRyLP5uSk0', '4k2verGRZNw', '62rg4Gf1Ooo', 'MAxdSC64BP0'] },
  { id: 'phap-kieu', genz: true, name: 'Pháp Kiều', genre: 'rap', seeds: ['UamN4zQDgPY', 'SPxvyDcKzMs', 't845C-x8cN0', 'aJCniGObA4c', 'ZJpld2yleYo'] },
  { id: 'captain-boy', genz: true, name: 'Captain Boy', genre: 'rap', seeds: ['ntF3kNK4rMw', 'b7rh-f36jrE', 'ZNVVMlZbzVk'] },
  { id: 'andree-right-hand', name: 'Andree Right Hand', genre: 'rap', seeds: ['3Zh6aSA0Nl0', 'A-tX5PI3V0o', 'uNrXNkI0EUY'], playlists: ['PLZ_Tvwx-HKrxeol4pBFIfsIK3lpPoV91H'] },
  { id: 'justatee', name: 'JustaTee', genre: 'rap', seeds: ['FfUeTzwYUJk', 'iE5tuFbJUX4', 'SKl-tK82I8Q', 'ijSIz1xpeVk', '0Zn-efVbcAs', 'jfu_X_Ytcg8'] },

  // Indie
  { id: 'ngot', name: 'Ngọt', genre: 'indie', seeds: ['-6s_eRHYqVM', 'BwuLJf9gHSo'] },
  { id: 'vu', genz: true, name: 'Vũ.', genre: 'indie', seeds: ['jv7WQeIPGjY', 'Yhq8Qb9UzDs', 'F5tS5m86bOI'], channel: 'UCePWSQHSdXqzQlzyJfwY1Jg' },
  { id: 'ca-hoi-hoang', name: 'Cá Hồi Hoang', genre: 'indie', seeds: ['nHxXzMDmSEQ', 'dmHAZwx47IA', 'R27CK4fYVZo', 'vYy-HwJ4JYw', 'zg-RS9i9WaU', 'DHeVGhNZqaw', 'NgFX5wxjGUo', '58IkVCh3hWU'] },
  { id: 'chillies', name: 'Chillies', genre: 'indie', seeds: ['T0sHaz4H9MQ', 'wvcSGGdnnII'] },
  { id: 'da-lab', name: 'Da LAB', genre: 'indie', seeds: ['nBzcgnkMBhc', 'gi3l8zbF0Bw', 'ED_arGt3TQY', '0HK1BGoDzdY', 'AmvA-XJF0j8', 'BcgswlniO4U', 'Z1D26z9l8y8'] },

  // Ballad
  { id: 'my-tam', name: 'Mỹ Tâm', genre: 'ballad', seeds: ['zl59c_ALHdI', 'IJheEMB7dJU', 'MgepsNOFwjg', 'RlVJj23JRyE', 'StVsD1gGxhs', 'AFKi9rfYToE', 'V2z7Z5bCuuQ', 'knmJNd29A5E', 'fOUAG4isyyQ', 'Qr0W2tNTbi4'] },
  { id: 'ha-anh-tuan', name: 'Hà Anh Tuấn', genre: 'ballad', seeds: ['Z4w6vJNDkrE', 'XOyVW4i-jrI', 'RNw1WAJlbPg', 'O-9_sIDFAPY', 'NJuNJ8Xs_00', 'CNYgKBaZ1dQ', 'mBFh-3aewYM'] },
  { id: 'erik', genz: true, name: 'ERIK', genre: 'ballad', seeds: ['iwGuiSnr2Qc', 'vsxGKRrxgHk'] },
  { id: 'van-mai-huong', name: 'Văn Mai Hương', genre: 'ballad', seeds: ['wz3lePk6VI8', 'S2xKZnK82D8', 'DgrlQ9srGLA', 'TSLzo72ifB4', 'nnv23VeLXxk', '-mlQsFCE448'] },
  { id: 'thuy-chi', name: 'Thùy Chi', genre: 'ballad', seeds: ['R7Bf4l5VgO8', 'ECuDkFNyXUQ', 'r5qUa0-nMhU', '_1hWFvCxe6M', 'o6LLw41bn3s'] },
  { id: 'quoc-thien', name: 'Quốc Thiên', genre: 'ballad', seeds: ['UAYA8DxU3uM', 'vX2bGdQ1Eo4', '0Q3f6BIS3SM', 'VlWFSVX4ly4', 'ibnq_3sc1PE', 'c07eusxTlCw', 'hXUrXcB7DYQ', 'N84DHIut-S0', 'So9fgaHyhqc'] },
  { id: 'bui-truong-linh', genz: true, name: 'Bùi Trường Linh', genre: 'ballad', seeds: ['SGlBQR-ftVI', 'tU0zg8VqUpE', '69ZDBWoj5YM', 'NchCq7Z7iLc'] },

  // R&B & Soul
  { id: 'vu-cat-tuong', name: 'Vũ Cát Tường', genre: 'rnb', seeds: ['5QJG2yHBusQ', 'tN4h9ZpM2-Q', 'uNFjr3w94EU', 'BhbETPFyuaY', 'BOFD8x5X_Bo', 'i4qZmKSFYvI'] },
  { id: 'tlinh', genz: true, name: 'tlinh', genre: 'rnb', seeds: ['SMyzXbdGxVY', 'fyMgBQioTLo', 'uToJ3VkXPcY', 'k2oCfQ5QOIk', 'Wmkf6SvJ9M4', '_tbT6FSAhLk', 'ih1ZCm193wM'] },
  { id: 'grey-d', genz: true, name: 'GREY D', genre: 'rnb', seeds: ['yzWeRtg7UVs', '2iidlwQ-NfU', 'xfd4hKlQ0uE', 'T-GmrAkQGS0', '1kCxdmWjac0', 'WKJSIAwkzbc'] },
  { id: 'hoang-dung', genz: true, name: 'Hoàng Dũng', genre: 'rnb', seeds: ['Zzn9-ATB9aU', 'e89-sUH-_Is'] },
  { id: 'wren-evans', genz: true, name: 'Wren Evans', genre: 'rnb', seeds: ['1XBr5BCKoTE', 'WRCoRYtiDDQ', 'hgSdNAGP4VI', 'SGtYOC15s0w', 'DJN4SovWq7Q', 'TOx-4KoxR4w'] },
  { id: 'obito', genz: true, name: 'Obito', genre: 'rnb', seeds: ['xJjOvlXr0Qc', 'f2Q7U10iug8', 'hYU4b-UnCQA'] },
  { id: 'madihu', genz: true, name: 'Madihu', genre: 'rnb', seeds: ['stxI7_VQe-I', 'S_NNAMCFaxo', 'oNS48yhxqVE', '02ODKglDVQs', 'DcCISK3sCYg', '-aIDdR5rbPw'] },

  // Chill & Lo-fi
  { id: 'thinh-suy', genz: true, name: 'Thịnh Suy', genre: 'chill', seeds: ['akgNYX8i9Xs', 'YTQ-n0SgdiY', 'KJ8pMCWxBDo', 'Csuk1Wm5W0E', '_DW7IBSN0rY', 'hxHLgKEw0d0', 'RPQO37npkDY'] },
  { id: 'phung-khanh-linh', genz: true, name: 'Phùng Khánh Linh', genre: 'chill', seeds: ['HsMFcQlxwKs', 'TBhoo0Qzmxg', '4mtpDkVUE8w', 'bXxHBUtOFyw', 'f8ch9CR3JWA', 'yBneGSLxAnE', '9RqYTF5M72c'] },
  { id: 'thang', genz: true, name: 'Thắng', genre: 'chill', seeds: [], channel: 'UC0BN9N2jPRI_1_SjhXxnQ2g' },
  { id: 'wala', genz: true, name: 'Wala', genre: 'chill', seeds: [], channel: 'UC1Msw8Jp3i3INYiGpxbwS-w' },
  { id: 'kai-dinh', name: 'Kai Đinh', genre: 'chill', seeds: ['XmTLFtbv0Oo', 'XqgyD0yadH0', '327_OFjUOfo', '-sLUTCuFf88', 'Dapx1t7S-ok', 'BRBVU1Vy7H4'] },

  // Dân gian đương đại
  { id: 'hoa-minzy', genz: true, name: 'Hòa Minzy', genre: 'folk', seeds: ['CL13X-8o4h0', '0yHtYPeK2Jg'] },
  { id: 'hoang-thuy-linh', name: 'Hoàng Thùy Linh', genre: 'folk', seeds: ['gJHSDZfJrRY', 'gtarw6wgJfI'] },
  { id: 'phuong-my-chi', genz: true, name: 'Phương Mỹ Chi', genre: 'folk', seeds: ['V1ah6tmNUz8', 'jNSIPFaz8VE', '2XqSH945RC8', 'K3AgOF4LMVU', 'knmewkZC2E0', '97fqcEOz-KU', 'zs1CJNEMpSU', 'DGeiGGyWDRA'] },

  // Bolero & Trữ tình
  { id: 'quang-le', name: 'Quang Lê', genre: 'bolero', seeds: ['loAIu4eVzEQ'], channel: 'UCdW9arh-ckZrMW_wHu4xPYA' },
  { id: 'nhu-quynh', name: 'Như Quỳnh', genre: 'bolero', seeds: ['z8DLkLnemFY'], channel: 'UCpjwWCn-jlqPU3sCDs4ngpQ' },
  { id: 'dan-nguyen', name: 'Đan Nguyên', genre: 'bolero', seeds: ['nTLqImb-Ip4', 'll8-9rCIUM4', '8Ay0fQVLrH0', 'n7m4Dyxxcww', 'D4alUgkzlDc', 'oNkL9Rm87CQ', 'v4-K7hUVujA', '4f-EUE6xF3U', 'XzWW4k3Q2Cc'] },
  { id: 'phi-nhung', name: 'Phi Nhung', genre: 'bolero', seeds: ['Km-9O_SBDLs', '2xemOZyOCNw', 'SLpw5HVTvBk', '_umoOiHdbPU', 'Yoxt5Xnd1HE', 'ps7eaIWNKqo', '6gL3WCAxID4', 'KSnAWdIwe4s', 'Ujm0dD8TXEU'] },
  { id: 'huong-lan', name: 'Hương Lan', genre: 'bolero', seeds: ['2fq2gz_0Qgs', 'roauR4JsR9E', 'DQgGh_3W_DY', 'S59kqYf83zE', '2USdPD88mL8', 'SiLqXlVBR4Q'], channel: 'UCZ2wZTErXdRtmZe8HtAy9TQ' },

  // Nhạc Trịnh
  { id: 'khanh-ly', name: 'Khánh Ly', genre: 'trinh', seeds: ['dge42TqVnYw', 'wDiK3tio8uM', 'md_IVuZ3i2k', 'K5Ndl9w6VXU', 'VL1hwBxMomA', 'uNGsrbcfJb8', '0gKg6iUGCLk', 'QiIwyXAM0W8'] },
  { id: 'hong-nhung', name: 'Hồng Nhung', genre: 'trinh', seeds: ['6aWMfu4_z50', 'CwtzeF0g7IU', 'Cjzn25lXuio', 'Z52RZ4JVPvE', 'wuPbablkXX8'] },

  // EDM
  { id: 'masew', name: 'Masew', genre: 'edm', seeds: ['addfbs0kQDE', 'K_3X_LYbMQQ', 'jAgsyC-kKls', 'XMnPvCcwVpk', 'l2Ha2-2ArsA', 'SS3rNCdt4q0', 'klsTk1lMDjo'] },
  { id: 'k-icm', name: 'K-ICM', genre: 'edm', seeds: ['x39UAhVm0AY', 'n99MBvWME8I', 'gZKkD3edFaE', 'CN9UYQ9WUco', '5_NuGWsgfOg', 'JevZA0FdYM0'] },
  { id: 'hoaprox', name: 'Hoaprox', genre: 'edm', seeds: ['5NHNI4_xgLw', '0nMHvRmR15w', 'iLQo9a1rhvA', 'LOMew8sDaT8', 'O7HRM1flpRo', 'h-NM0xsZinU'] },

  // Rock
  { id: 'buc-tuong', name: 'Bức Tường', genre: 'rock', seeds: ['VnVTO6Q1DzI', 'Lt8Ra9324l4', 'CB2vAeQ0pDg', 'X6zSntE8jjw', 'YuauqkAGu6g', 'VioTZBzwRIQ', '4RgCllKvJuc'] },
  { id: 'microwave', name: 'Microwave', genre: 'rock', seeds: ['Yy4CZAj0soI', 'O5XIRse4WjU', 'hKCYIYmKEBc', '_5Uba_scLXk', 'uqJcIe-CpLI'] },
  { id: 'ngu-cung', name: 'Ngũ Cung', genre: 'rock', seeds: ['CvCc57CgKh0', 'aeZdDSknLW0', 'Z0VSX2W9MyA', 'qDmjtUR1RDI', 'SxIjEKdL5d8', 'T_xEvqTDbTM', 'HRSJ_7_KYFQ', 'e2kBncQu-CY', 'o6uuNSqtJeU'] },
]
