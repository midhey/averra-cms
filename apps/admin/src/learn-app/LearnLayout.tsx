import { telHref } from '@averra/schema'
import { learnBrowserColor, learnNeutralCss } from '@averra/tokens/learn-theme'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useMatchRoute } from '@tanstack/react-router'
import { useLayoutEffect, useState } from 'react'
import { learnThemeCss } from '../theme/learn-theme'
import { Icon } from '../ui/Icon'
import { SkeletonBar } from '../ui/Skeleton'
import { LearnVersionError, learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { courseHasVocabulary } from './progress'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { LearnProfile, useLearnSync } from './sync'
import { CabinetUpdate } from './View'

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
  const { data, error } = useQuery(learnQueries.theme)
  const theme = data?.theme
  const contacts = data?.contacts
  const { volatile, studentId, pending, importPrompt } = useStudent()
  const { profile, unavailable, incompatible } = useLearnSync(Boolean(data?.account || studentId))
  const profileLoading = Boolean(
    studentId && profile?.id !== studentId && !unavailable && navigator.onLine,
  )
  const match = useMatchRoute<LearnRouter>()
  const course = match({ to: '/courses/$slug', fuzzy: true })
  const inAuth = Boolean(match({ to: '/login' }) || match({ to: '/register' }))
  const { data: catalog } = useQuery({ ...learnQueries.courses, enabled: !course && !inAuth })
  const { data: outline } = useQuery({
    ...learnQueries.course(course ? course.slug : ''),
    enabled: Boolean(course),
  })
  const hasVocabulary = course
    ? Boolean(outline && courseHasVocabulary(outline))
    : Boolean(catalog?.some(courseHasVocabulary))
  const accountRoute = studentId ? '/profile' : '/login'
  useLayoutEffect(() => {
    let style = document.getElementById('learn-site-theme')
    if (!style) {
      style = document.createElement('style')
      style.id = 'learn-site-theme'
      document.head.append(style)
    }
    // Добавляем файлы выбранных шрифтов из Vite и сохраняем начальные цвета до отрисовки React.
    style.textContent = `${theme ? learnThemeCss(theme) : learnNeutralCss}:root{background:var(--color-background)}`
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) meta.content = theme ? learnBrowserColor(theme) : ''
  }, [theme])

  return (
    <div className={styles.shell} data-learn-auth={inAuth || undefined}>
      <a className={styles.skipLink} href="#learn-content">
        Перейти к содержанию
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          {data ? (
            <Brand
              key={data.brand?.logoUrl ?? ''}
              text={data.brand?.text ?? data.name}
              mark={data.brand?.mark}
              logo={data.brand?.logoUrl}
            />
          ) : (
            !error && <SkeletonBar shape="control" width="short" />
          )}
          {!inAuth && (
            <nav className={styles.nav} aria-label="Кабинет ученика">
              <LearnLink
                to="/"
                activeOptions={{ exact: true }}
                data-section-current={Boolean(course) || undefined}
                aria-current={course ? 'location' : undefined}
              >
                <Icon name="book" size={22} className={styles.mobileIcon} /> Курсы
              </LearnLink>
              {hasVocabulary && (
                <LearnLink to="/vocab">
                  <Icon name="menu" size={22} className={styles.mobileIcon} /> Словарь
                </LearnLink>
              )}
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
          )}
          {!inAuth && (studentId || data?.account) && (
            <LearnLink to={accountRoute} className={`${styles.button} ${styles.accountAction}`}>
              {studentId ? 'Аккаунт' : 'Войти'}
            </LearnLink>
          )}
        </div>
      </header>
      <main className={styles.main} id="learn-content" tabIndex={-1}>
        {(error instanceof LearnVersionError || incompatible) && <CabinetUpdate />}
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
              В аккаунте уже есть прогресс. Можно объединить его с учебными данными из этого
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
        <LearnProfile.Provider value={{ profile, loading: profileLoading, unavailable }}>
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
