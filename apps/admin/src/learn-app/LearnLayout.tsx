import fontUrls from 'virtual:averra/font-files'
import { type Theme, telHref } from '@averra/schema'
import { defaultTheme, themeFontCss, themeToCss } from '@averra/tokens'
import { useQuery } from '@tanstack/react-query'
import { Outlet } from '@tanstack/react-router'
import { useLayoutEffect } from 'react'
import { learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { studentStore, useStudent } from './student-store'
import { LearnProfile, useLearnSync } from './sync'

function applyTheme(theme: Theme) {
  const css = document.createElement('style')
  css.textContent = themeFontCss(theme, fontUrls) + themeToCss(theme)
  document.head.append(css)
  return () => css.remove()
}

export function LearnLayout() {
  const { data } = useQuery(learnQueries.theme)
  const theme = data?.theme ?? defaultTheme
  const contacts = data?.contacts
  const { volatile, studentId, pending, importPrompt } = useStudent()
  const { profile, unavailable } = useLearnSync(Boolean(data?.account || studentId))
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
            {data?.siteUrl && <a href={data.siteUrl}>На сайт</a>}
            {studentId ? (
              <LearnLink to="/profile">Аккаунт</LearnLink>
            ) : (
              data?.account && <LearnLink to="/login">Войти</LearnLink>
            )}
          </nav>
        </div>
      </header>
      <main className={styles.main} id="learn-content" tabIndex={-1}>
        {volatile && (
          <p role="status" className={styles.notice}>
            Сейчас прогресс хранится только в этой вкладке. Его можно скачать в разделе «Прогресс».
          </p>
        )}
        {studentId && pending > 0 && (
          <p role="status" className={styles.notice}>
            {unavailable
              ? 'Синхронизация пока недоступна. Изменения сохранены в браузере.'
              : 'Есть изменения для синхронизации.'}
          </p>
        )}
        {importPrompt && (
          <section className={styles.notice} aria-labelledby="learn-import-prompt">
            <h2 id="learn-import-prompt">Перенести прогресс из браузера?</h2>
            <p>
              В аккаунте уже есть прогресс. Можно объединить его с уроками и словарём из этого
              браузера.
            </p>
            <div className={styles.row}>
              <button
                className={styles.primary}
                type="button"
                onClick={() => studentStore.migrate(true)}
              >
                Объединить прогресс
              </button>
              <button
                className={styles.button}
                type="button"
                onClick={() => studentStore.migrate(false)}
              >
                Оставить в браузере
              </button>
            </div>
          </section>
        )}
        <LearnProfile.Provider value={profile}>
          <Outlet />
        </LearnProfile.Provider>
      </main>
      {contacts &&
        (contacts.phone || contacts.email || contacts.address || contacts.socials.length > 0) && (
          <footer className={styles.contacts}>
            <address className={styles.row} aria-label="Контакты">
              {contacts.phone && <a href={telHref(contacts.phone)}>{contacts.phone}</a>}
              {contacts.email && <a href={`mailto:${contacts.email}`}>{contacts.email}</a>}
              {contacts.address && <span>{contacts.address}</span>}
              {contacts.socials.map(({ href, label }) => (
                <a key={href} href={href}>
                  {label}
                </a>
              ))}
            </address>
          </footer>
        )}
    </div>
  )
}
