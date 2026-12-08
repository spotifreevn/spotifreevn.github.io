import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { t } from '../lib/i18n'

export default function NotFound() {
  return (
    <div className="flex flex-col items-center px-6 pt-40 text-center">
      <Logo withText={false} />
      <h1 className="mt-6 text-4xl font-bold">{t('Không tìm thấy trang')}</h1>
      <p className="mt-3 text-subdued">{t('Có thể nội dung này đã bị xóa hoặc đường dẫn không đúng.')}</p>
      <Link to="/" className="mt-8 rounded-full bg-white px-8 py-3 font-bold text-black transition hover:scale-105">
        {t('Về trang chủ')}
      </Link>
    </div>
  )
}
