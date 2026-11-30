import { telHref } from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useMatchRoute } from '@tanstack/react-router'
import { useLayoutEffect, useState } from 'react'
import { learnThemeCss } from '../theme/learn-theme'
import { Icon } from '../ui/Icon'
import { learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { LearnProfile, useLearnSync } from './sync'

function Brand({ text, mark, logo }: { text: string; mark?: string; logo?: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <LearnLink to="/" className={styles.brand}>
      {logo && !failed ? (
        <img className={styles.brandImage} src={logo} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className={styles.brandMark} aria-hidden="true">
          {mark || Array.from(text)[0]?.toLocaleUpperCase('ru')}
        </span>
      )}
      <span className={styles.brandName}>{text}</span>
    </LearnLink>
  )
}

export function LearnLayout() {
  const { data } = useQuery(learnQueries.theme)
  const theme = data?.theme ?? defaultTheme
  const contacts = data?.contacts
  const { volatile, studentId, pending, importPrompt } = useStudent()
  const { profile, unavailable } = useLearnSync(Boolean(data?.account || studentId))
  const match = useMatchRoute<LearnRouter>()
  const inCourse = Boolean(match({ to: '/courses/$slug', fuzzy: true }))
  const accountRoute = studentId ? '/profile' : '/login'
  useLayoutEffect(() => {
    const css = document.createElement('style')
    css.textContent = learnThemeCss(theme)
    document.head.append(css)
    return () => css.remove()
  }, [theme])

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#learn-content">
        Перейти к содержанию
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Brand
            key={data?.brand?.logoUrl ?? ''}
            text={data?.brand?.text ?? data?.name ?? 'Кабинет ученика'}
            mark={data?.brand?.mark}
            logo={data?.brand?.logoUrl}
          />
          <nav className={styles.nav} aria-label="Кабинет ученика">
            <LearnLink
              to="/"
              activeOptions={{ exact: true }}
              data-section-current={inCourse || undefined}
              aria-current={inCourse ? 'location' : undefined}
            >
              <Icon name="book" size={22} className={styles.mobileIcon} /> Курсы
            </LearnLink>
            <LearnLink to="/vocab">
              <Icon name="menu" size={22} className={styles.mobileIcon} /> Словарь
            </LearnLink>
            <LearnLink to="/progress">
              <Icon name="status" size={22} className={styles.mobileIcon} /> Прогресс
            </LearnLink>
            {data?.siteUrl && (
              <a href={data.siteUrl} className={styles.siteNav}>
                На сайт <Icon name="external" size={15} />
              </a>
            )}
            <LearnLink to={accountRoute} className={styles.mobileAccount}>
              <Icon name="user" size={22} /> Аккаунт
            </LearnLink>
          </nav>
          {(studentId || data?.account) && (
            <LearnLink to={accountRoute} className={`${styles.button} ${styles.accountAction}`}>
              {studentId ? 'Аккаунт' : 'Войти'}
            </LearnLink>
          )}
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
      {(data?.siteUrl || contacts || data?.account?.policyUrl) && (
        <footer className={styles.contacts}>
          {contacts && (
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
          )}
          {data?.siteUrl && (
            <a href={data.siteUrl} className={styles.footerSite}>
              На сайт <Icon name="external" size={15} />
            </a>
          )}
          {data?.account?.policyUrl && (
            <a href={data.account.policyUrl}>Политика конфиденциальности</a>
          )}
        </footer>
      )}
    </div>
  )
}
