import { t } from './i18n'
/**
 * The browser's own "Please fill out this field." bubbles follow the browser's language, which is often
 * English. Every form on Spotifree gets them in Vietnamese instead.
 */

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

function message(el: Field): string {
  const v = el.validity
  const input = el instanceof HTMLInputElement ? el : null
  if (v.valueMissing) {
    if (input?.type === 'file') return t('Hãy chọn một file.')
    if (input?.type === 'checkbox' || input?.type === 'radio') return t('Hãy chọn mục này.')
    if (el instanceof HTMLSelectElement) return t('Hãy chọn một mục trong danh sách.')
    return t('Hãy điền vào ô này.')
  }
  if (v.typeMismatch) {
    if (input?.type === 'email') return t('Email không hợp lệ (ví dụ: ten@email.com).')
    if (input?.type === 'url') return t('Đường dẫn không hợp lệ (cần bắt đầu bằng https://).')
    return t('Giá trị không hợp lệ.')
  }
  if (v.tooShort && input) return t('Cần ít nhất {0} ký tự (bạn đang nhập {1}).', input.minLength, input.value.length)
  if (v.tooLong && input) return t('Tối đa {0} ký tự.', input.maxLength)
  if (v.rangeUnderflow && input) return t('Giá trị nhỏ nhất là {0}.', input.min)
  if (v.rangeOverflow && input) return t('Giá trị lớn nhất là {0}.', input.max)
  if (v.badInput) return t('Hãy nhập một số.')
  if (v.patternMismatch) return el.title || t('Giá trị chưa đúng định dạng.')
  if (v.stepMismatch) return t('Giá trị không hợp lệ.')
  return ''
}

const isField = (tk: EventTarget | null): tk is Field =>
  tk instanceof HTMLInputElement || tk instanceof HTMLSelectElement || tk instanceof HTMLTextAreaElement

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
