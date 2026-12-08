import type { ReactNode } from 'react'
import styles from './learn.module.scss'

/**
 * Граница «блоки сайта внутри кабинета». Кабинет живёт на шкале frontend-kit, а плеер урока и
 * упражнения из @averra/blocks — на шкале сайта (--space-6 = 1,5 rem, --text-*): learnThemeCss
 * объявляет её под [data-site-scale]. Обёртка без своей коробки (display: contents), раскладку
 * не меняет
 */
export function SiteScale({ children }: { children: ReactNode }) {
  return (
    <div className={styles.siteScale} data-site-scale="">
      {children}
    </div>
  )
}
