import {
  type LearnCabinetTheme,
  learnReferenceCoursePath,
  learnReferencePath,
  telHref,
} from '@averra/schema'
import { learnBrowserColor, learnNeutralCss } from '@averra/tokens/learn-theme'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useMatchRoute } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useState } from 'react'
import { learnThemeCss } from '../theme/learn-theme'
import { Icon } from '../ui/Icon'
import { SkeletonBar } from '../ui/Skeleton'
import { LearnVersionError, learnQueries } from './api'
import { dayKey } from './dates'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { achievementDefinitions, courseHasVocabulary, unlockAchievements } from './progress'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { LearnProfile, useLearnSync } from './sync'
import { CabinetUpdate } from './View'

// Знак сайта («V» в плашке) кабинет не рисует: рядом с названием он выглядит заглушкой.
// Есть картинка логотипа — показываем её, иначе название шрифтом заголовков.
function Brand({ text, logo }: { text: string; logo?: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <LearnLink to="/" className={styles.brand}>
      {logo && !failed && (
        <img className={styles.brandImage} src={logo} alt="" onError={() => setFailed(true)} />
      )}
      <span className={styles.brandName}>{text}</span>
    </LearnLink>
  )
}

/** Контакты в подвале — значками: звонок, почта, соцсети. Номер и адрес слышит диктор */
function ContactIcons({ contacts }: { contacts: NonNullable<LearnCabinetTheme['contacts']> }) {
  const links = [
    contacts.phone && {
      href: telHref(contacts.phone),
      label: `Позвонить: ${contacts.phone}`,
      icon: <Icon name="phone" size={20} />,
    },
    contacts.email && {
      href: `mailto:${contacts.email}`,
      label: `Написать на почту: ${contacts.email}`,
      icon: <Icon name="mail" size={20} />,
    },
    ...contacts.socials.map(({ href, label, short }) => ({
      href,
      label,
      icon:
        label === 'Telegram' ? (
          <Icon name="send" size={20} />
        ) : (
          <span className={styles.socialShort} aria-hidden="true">
            {short ?? label.slice(0, 2)}
          </span>
        ),
    })),
  ].filter((link) => typeof link === 'object')
  if (links.length === 0) return null
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
    <ul role="list" className={styles.contactIcons} aria-label="Контакты">
      {links.map(({ href, label, icon }) => (
        <li key={href}>
          <a href={href} aria-label={label} title={label}>
            {icon}
          </a>
        </li>
      ))}
    </ul>
  )
}

export function LearnLayout() {
  const { data, error } = useQuery(learnQueries.theme)
  const theme = data?.theme
  const contacts = data?.contacts
  const { state, volatile, studentId, pending, importPrompt } = useStudent()
  const { profile, unavailable, incompatible } = useLearnSync(Boolean(data?.account || studentId))
  const profileLoading = Boolean(
    studentId && profile?.id !== studentId && !unavailable && navigator.onLine,
  )
  const match = useMatchRoute<LearnRouter>()
  const inHome = Boolean(match({ to: '/' }))
  const course = match({ to: '/courses/$slug', fuzzy: true })
  const inLesson = Boolean(match({ to: '/courses/$slug/lessons/$id' }))
  const inAuth = Boolean(match({ to: '/login' }) || match({ to: '/register' }))
  const { data: catalog } = useQuery({ ...learnQueries.courses, enabled: !course && !inAuth })
  const { data: outline } = useQuery({
    ...learnQueries.course(course ? course.slug : ''),
    enabled: Boolean(course),
  })
  const hasVocabulary = course
    ? Boolean(outline && courseHasVocabulary(outline))
    : Boolean(catalog?.some(courseHasVocabulary))
  const reference = course
    ? outline?.hasReference && learnReferenceCoursePath(course.slug)
    : catalog?.some(({ hasReference }) => hasReference) && learnReferencePath
  const accountRoute = studentId ? '/profile' : '/login'
  useEffect(() => {
    if (!data || profileLoading) return
    const today = dayKey()
    const badges = achievementDefinitions(data).filter((item) => 'condition' in item)
    if (!badges.length) return
    const outlines = outline
      ? [...(catalog ?? []).filter(({ slug }) => slug !== outline.slug), outline]
      : catalog
    // Свои достижения учитывают сохранённый прогресс после синхронизации и правок настроек.
    const award = (current: typeof state) => unlockAchievements(current, today, badges, outlines)
    if (award(state) !== state) studentStore.update(award)
  }, [catalog, data, outline, profileLoading, state])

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
    <div
      className={styles.shell}
      data-learn-auth={inAuth || undefined}
      data-learn-lesson={inLesson || undefined}
    >
      <a className={styles.skipLink} href="#learn-content">
        Перейти к содержанию
      </a>
      {!inLesson && (
        <header className={styles.header} data-sticky={data?.stickyHeader !== false || undefined}>
          <div className={styles.headerInner}>
            {data ? (
              <Brand
                key={data.brand?.logoUrl ?? ''}
                text={data.brand?.text ?? data.name}
                logo={data.brand?.logoUrl}
              />
            ) : (
              !error && <SkeletonBar shape="control" width="short" />
            )}
            {!inAuth && (
              <nav className={styles.nav} aria-label="Кабинет ученика">
                <LearnLink to="/" activeOptions={{ exact: true }}>
                  <Icon name="home" size={22} className={styles.mobileIcon} /> Главная
                </LearnLink>
                <LearnLink
                  to="/courses"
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
                {reference && (
                  <a href={reference}>
                    <Icon name="pages" size={22} className={styles.mobileIcon} /> Справочник
                  </a>
                )}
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
      )}
      <main
        className={styles.main}
        data-home={inHome || undefined}
        data-lesson={inLesson || undefined}
        id="learn-content"
        tabIndex={-1}
      >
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
          {inHome ? (
            <div className={styles.homeOutlet}>
              <Outlet />
            </div>
          ) : (
            <Outlet />
          )}
        </LearnProfile.Provider>
      </main>
      {data && !inLesson && (
        <footer className={styles.footer}>
          <div className={styles.footerInner}>
            <div className={styles.footerBrand}>
              <p>{data.brand?.text ?? data.name}</p>
              {contacts?.address && <address>{contacts.address}</address>}
            </div>
            {contacts && <ContactIcons contacts={contacts} />}
          </div>
          <div className={styles.footerLegal}>
            <span>
              © {new Date().getFullYear()} {data.name}
            </span>
            {data.siteUrl && (
              <a href={data.siteUrl} className={styles.footerSite}>
                На сайт <Icon name="external" size={15} />
              </a>
            )}
            {data.account?.policyUrl && (
              <a href={data.account.policyUrl}>Политика конфиденциальности</a>
            )}
          </div>
        </footer>
      )}
    </div>
  )
}
