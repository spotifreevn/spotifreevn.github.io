import { t } from './i18n'

/**
 * Spotifree is a Vietnamese site: error messages from Supabase, the browser or other services come in
 * English, so they are turned into Vietnamese before anyone sees them. Messages already in Vietnamese
 * (ours, and the database's own `raise exception`) are kept as they are.
 */

const VIETNAMESE = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i

const MESSAGES: [RegExp, string][] = [
  // sign-in, accounts
  [/invalid login credentials/i, 'Sai email hoặc mật khẩu.'],
  [/already registered|already been registered/i, 'Email này đã có tài khoản. Hãy đăng nhập.'],
  [/email not confirmed/i, 'Email chưa được xác nhận. Mở email Spotifree gửi bạn và bấm vào liên kết xác nhận.'],
  [/signups? not allowed|signup.*disabled/i, 'Spotifree đang tạm đóng đăng ký tài khoản mới.'],
  [/different from the old|same_password/i, 'Mật khẩu mới phải khác mật khẩu cũ.'],
  [/known to be weak|easy to guess|pwned|leaked/i, 'Mật khẩu này quá dễ đoán (đã bị lộ ở nơi khác). Hãy chọn mật khẩu khác.'],
  [/at least one character of each|should contain/i, 'Mật khẩu cần có đủ chữ thường, chữ hoa và chữ số.'],
  [/password should be at least|weak.?password|password.*(too short|length)/i, 'Mật khẩu quá ngắn: cần ít nhất 8 ký tự.'],
  // two-step sign-in
  [/friendly name|too many.*factors|maximum.*factors/i, 'Có một lần bật xác minh 2 lớp đang dở. Tải lại trang rồi thử lại.'],
  [/enroll.*(disabled|not enabled)/i, 'Supabase chưa bật xác minh 2 lớp (TOTP).'],
  [/aal2|insufficient_aal|assurance level/i, 'Cần nhập mã xác minh 2 lớp trước. Hãy đăng xuất rồi đăng nhập lại.'],
  [/challenge.*expired/i, 'Mã đã hết hạn. Nhập mã mới đang hiện trên ứng dụng.'],
  [
    /totp|mfa_verification|verification.*failed/i,
    'Mã không đúng hoặc đã hết hạn. Mã đổi mỗi 30 giây, hãy nhập mã đang hiện trên ứng dụng.',
  ],
  [
    /jwt expired|session.*(missing|expired|not found)|refresh token|not authenticated|auth session/i,
    'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
  ],
  [
    /(link|otp|token).*(invalid|expired)|(invalid|expired).*(link|otp|token)|otp_expired/i,
    'Liên kết hoặc mã đã hết hạn hay không hợp lệ. Hãy yêu cầu cái mới.',
  ],
  [/unable to validate email|invalid.*email|email.*invalid/i, 'Email không hợp lệ.'],
  [/reauthenticat/i, 'Cần xác minh lại trước khi đổi mật khẩu. Hãy đăng xuất, đăng nhập lại rồi thử lại.'],
  [/user not found|user_not_found/i, 'Không tìm thấy tài khoản này.'],
  [/error sending.*email|smtp/i, 'Chưa gửi được email. Thử lại sau.'],
  [/provider is not enabled|unsupported provider/i, 'Spotifree chưa bật đăng nhập bằng Google.'],
  [/flow state|code verifier|invalid.*(grant|code)/i, 'Phiên đăng nhập Google đã hết hạn. Thử lại.'],
  // too many tries, network, server
  [/rate limit|too many|security purposes|\b429\b/i, 'Bạn thử quá nhiều lần. Đợi một lát rồi thử lại.'],
  [/failed to fetch|networkerror|network|load failed|err_internet|offline/i, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'],
  [/timeout|timed out|canceling statement/i, 'Máy chủ phản hồi quá lâu. Thử lại.'],
  [/abort/i, 'Đã hủy.'],
  [/internal server error|service unavailable|bad gateway|\b50[0234]\b/i, 'Máy chủ đang gặp sự cố. Thử lại sau ít phút.'],
  // database
  [
    /row-level security|permission denied|not authorized|unauthorized|\b42501\b|\b401\b|\b403\b/i,
    'Bạn không có quyền làm việc này. Nếu bạn là quản trị viên đã bật xác minh 2 lớp, hãy đăng xuất rồi đăng nhập lại và nhập mã.',
  ],
  [/duplicate key|unique constraint|already exists|duplicate/i, 'Mục này đã có rồi.'],
  [/foreign key/i, 'Mục này đang được dùng ở chỗ khác nên chưa sửa hay xóa được.'],
  [/not-null|null value/i, 'Còn thiếu thông tin bắt buộc.'],
  [/value too long|too long/i, 'Nội dung quá dài.'],
  [/invalid input syntax|invalid input value|malformed/i, 'Dữ liệu không hợp lệ.'],
  [
    /schema cache|does not exist|could not find the (function|table)|relation .* does not exist/i,
    'Cơ sở dữ liệu chưa được cập nhật: chạy lại các file trong thư mục supabase/ ở Supabase → SQL Editor.',
  ],
  // files
  [/exceeded the maximum allowed size|payload too large|entity too large|\b413\b|too large/i, 'File quá lớn.'],
  [/mime type|invalid_mime_type|not supported.*type/i, 'Loại file này không được hỗ trợ.'],
  [/bucket not found/i, 'Chưa có kho file trên Supabase: chạy supabase/setup.sql.'],
  [/object not found|not found/i, 'Không tìm thấy.'],
  [/unable to decode|decod/i, 'Không đọc được file âm thanh này.'],
  [/no supported source|notsupported/i, 'Trình duyệt không phát được file này.'],
  [/notallowed|not allowed/i, 'Trình duyệt không cho phép thao tác này.'],
  [/quota/i, 'Bộ nhớ của trình duyệt đã đầy.'],
]

/** The message (or error) in Vietnamese, for showing to people. */
export function viError(error: unknown): string {
  const msg = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error ?? '')
  if (!msg.trim()) return t('Đã có lỗi xảy ra. Thử lại sau.')
  // Ours and the database's own messages are written in Vietnamese: shown in the chosen language.
  if (VIETNAMESE.test(msg)) return t(msg)
  const found = MESSAGES.find(([re]) => re.test(msg))?.[1]
  if (found) return t(found)
  console.warn('Spotifree: lỗi chưa dịch:', msg)
  return t('Đã có lỗi xảy ra. Thử lại sau.')
}
