import type { PageCrumb } from '@averra/schema'
import styles from './Breadcrumbs.module.css'

/**
 * Хлебные крошки вложенной страницы (pageCrumbs): над первым блоком, одинаково на сайте и в
 * предпросмотре. Без JS. Отступ первого блока под ними — в Section.module.css по data-crumbs.
 * centered — под ними колонка текста по центру, и крошки встают вровень с ней
 */
export function Breadcrumbs({
  crumbs,
  centered = false,
}: {
  crumbs: readonly PageCrumb[]
  centered?: boolean
}) {
  return (
    <nav
      className={styles.crumbs}
      aria-label="Хлебные крошки"
      data-crumbs=""
      data-column={centered ? 'center' : undefined}
    >
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list */}
      <ol role="list" className={styles.list}>
        {crumbs.map((crumb, index) => (
          <li key={crumb.href} className={styles.item}>
            {index > 0 && <Separator />}
            {crumb.current ? (
              <span className={styles.current} aria-current="page">
                {crumb.label}
              </span>
            ) : (
              <a className={styles.link} href={crumb.href}>
                {crumb.label}
              </a>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

const Separator = () => (
  <svg
    className={styles.separator}
    width="12"
    height="12"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M7 4.5 11.5 9 7 13.5" />
  </svg>
)
