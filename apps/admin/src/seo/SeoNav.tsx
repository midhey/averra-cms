import { Link } from '@tanstack/react-router'
import styles from './SeoNav.module.scss'

/**
 * Подразделы «SEO и аналитика». Раньше всё было одной длинной стеной карточек — поиск, аналитика,
 * реквизиты и редиректы вперемешку. Теперь у каждой темы свой экран, а между ними — эти вкладки.
 * Это ссылки, а не role="tab": каждая ведёт на свой адрес, и назад работает как у страниц
 */
export const seoTabs = [
  { to: '/seo', label: 'Поиск и соцсети' },
  { to: '/seo/markup', label: 'Разметка для поиска' },
  { to: '/seo/analytics', label: 'Аналитика' },
  { to: '/seo/organization', label: 'Организация' },
  { to: '/seo/redirects', label: 'Редиректы' },
  { to: '/seo/cookies', label: 'Cookie и согласие' },
] as const

export function SeoNav() {
  return (
    <nav aria-label="Разделы SEO" className={styles.nav}>
      <ul className={styles.list}>
        {seoTabs.map((tab) => (
          <li key={tab.to}>
            <Link to={tab.to} activeOptions={{ exact: true }} className={styles.link}>
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
