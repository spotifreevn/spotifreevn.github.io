/**
 * The browser's own "Please fill out this field." bubbles follow the browser's language, which is often
 * English. Every form on Spotifree gets them in Vietnamese instead.
 */

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

function message(el: Field): string {
  const v = el.validity
  const input = el instanceof HTMLInputElement ? el : null
  if (v.valueMissing) {
    if (input?.type === 'file') return 'Hãy chọn một file.'
    if (input?.type === 'checkbox' || input?.type === 'radio') return 'Hãy chọn mục này.'
    if (el instanceof HTMLSelectElement) return 'Hãy chọn một mục trong danh sách.'
    return 'Hãy điền vào ô này.'
  }
  if (v.typeMismatch) {
    if (input?.type === 'email') return 'Email không hợp lệ (ví dụ: ten@email.com).'
    if (input?.type === 'url') return 'Đường dẫn không hợp lệ (cần bắt đầu bằng https://).'
    return 'Giá trị không hợp lệ.'
  }
  if (v.tooShort && input) return `Cần ít nhất ${input.minLength} ký tự (bạn đang nhập ${input.value.length}).`
  if (v.tooLong && input) return `Tối đa ${input.maxLength} ký tự.`
  if (v.rangeUnderflow && input) return `Giá trị nhỏ nhất là ${input.min}.`
  if (v.rangeOverflow && input) return `Giá trị lớn nhất là ${input.max}.`
  if (v.badInput) return 'Hãy nhập một số.'
  if (v.patternMismatch) return el.title || 'Giá trị chưa đúng định dạng.'
  if (v.stepMismatch) return 'Giá trị không hợp lệ.'
  return ''
}

const isField = (t: EventTarget | null): t is Field =>
  t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement

export function startVietnameseFormMessages() {
  // The bubble shows the message set during the "invalid" event.
  document.addEventListener(
    'invalid',
    (e) => {
      if (!isField(e.target)) return
      e.target.setCustomValidity('')
      const text = message(e.target)
      if (text) e.target.setCustomValidity(text)
    },
    true,
  )
  // Typing or picking again clears it, so the field is checked afresh.
  const reset = (e: Event) => {
    if (isField(e.target)) e.target.setCustomValidity('')
  }
  document.addEventListener('input', reset, true)
  document.addEventListener('change', reset, true)
}
