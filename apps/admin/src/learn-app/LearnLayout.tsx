import fontUrls from 'virtual:averra/font-files'
import type { Theme } from '@averra/schema'
import { defaultTheme, themeFontCss, themeToCss } from '@averra/tokens'
import { useQuery } from '@tanstack/react-query'
import { Outlet } from '@tanstack/react-router'
import { useLayoutEffect } from 'react'
import { learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { useStudent } from './student-store'

function applyTheme(theme: Theme) {
  const css = document.createElement('style')
  css.textContent = themeFontCss(theme, fontUrls) + themeToCss(theme)
  document.head.append(css)
  return () => css.remove()
}

export function LearnLayout() {
  const { data } = useQuery(learnQueries.theme)
  const theme = data?.theme ?? defaultTheme
  const { volatile } = useStudent()
  useLayoutEffect(() => applyTheme(theme), [theme])

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#learn-content">
        Перейти к содержанию
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <LearnLink to="/" className={styles.brand}>
            <svg
              className={styles.brandMark}
              viewBox="0 0 32 32"
              width="36"
              height="36"
              aria-hidden="true"
            >
              <path
                d="M6 8c4 0 7 1 10 3 3-2 6-3 10-3v15c-4 0-7 1-10 3-3-2-6-3-10-3zm10 3v15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <span>{data?.name ?? 'Averra Learn'}</span>
          </LearnLink>
          <nav className={styles.nav} aria-label="Кабинет ученика">
            <LearnLink to="/" activeOptions={{ exact: true }}>
              Курсы
            </LearnLink>
            <LearnLink to="/vocab">Словарь</LearnLink>
            <LearnLink to="/progress">Прогресс</LearnLink>
          </nav>
        </div>
      </header>
      <main className={styles.main} id="learn-content" tabIndex={-1}>
        {volatile && (
          <p role="status" className={styles.notice}>
            Сейчас прогресс хранится только в этой вкладке. Его можно скачать в разделе «Прогресс».
          </p>
        )}
        <Outlet />
      </main>
    </div>
  )
}
