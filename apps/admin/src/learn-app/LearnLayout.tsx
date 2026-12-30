import {
  type LearnCabinetTheme,
  learnReferenceCoursePath,
  learnReferencePath,
  telHref,
} from '@averra/schema'
import { learnBrowserColor, learnNeutralCss } from '@averra/tokens/learn-theme'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useLocation, useMatchRoute } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useState } from 'react'
import { learnThemeCss } from '../theme/learn-theme'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { focusScreenHeading } from '../ui/route-focus'
import { TextLink } from '../ui/TextLink'
import { LearnVersionError, learnQueries } from './api'
import { dayKey } from './dates'
import { LearnBrand, LearnHeader } from './LearnHeader'
import styles from './learn.module.scss'
import {
  achievementDefinitions,
  awardCertificates,
  courseHasVocabulary,
  unlockAchievements,
} from './progress'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { LearnProfile, unsavedNote, useLearnSync } from './sync'
import { CabinetUpdate } from './View'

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
          <span aria-hidden="true">{short ?? label.slice(0, 2)}</span>
        ),
    })),
  ].filter((link) => typeof link === 'object')
  if (links.length === 0) return null
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
    <ul role="list" data-part="contacts" aria-label="Контакты">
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

const volatileNote =
  'Сейчас прогресс хранится только в этой вкладке. Его можно скачать в разделе «Прогресс».'

export function LearnLayout() {
  const { data, error } = useQuery(learnQueries.theme)
  const theme = data?.theme
  const contacts = data?.contacts
  const { state, volatile, studentId, pending, unsaved, importPrompt } = useStudent()
  // Итог выбора в плашке переноса: плашка уходит вместе с нажатой кнопкой — фокус на заголовок
  // экрана, а что сделано, диктор прочтёт из области статуса
  const [importNote, setImportNote] = useState<string>()
  function answerImport(merge: boolean) {
    studentStore.migrate(merge)
    setImportNote(
      merge ? 'Прогресс из браузера объединён с аккаунтом' : 'Прогресс оставлен в этом браузере',
    )
    window.setTimeout(() => focusScreenHeading(document.getElementById('learn-content')), 0)
  }
  const { profile, unavailable, incompatible, serverError } = useLearnSync(
    Boolean(data?.account || studentId),
  )
  const profileLoading = Boolean(
    studentId && profile?.id !== studentId && !unavailable && navigator.onLine,
  )
  const match = useMatchRoute<LearnRouter>()
  const inHome = Boolean(match({ to: '/' }))
  const inVocab = Boolean(match({ to: '/vocab' }))
  const review = useLocation<LearnRouter, boolean>({
    select: ({ search }) => search.review === true,
  })
  const inReview = inVocab && review
  const fullWidth =
    inHome ||
    inVocab ||
    match({ to: '/courses' }) ||
    match({ to: '/courses/$slug' }) ||
    match({ to: '/progress' })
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
  const studentName = studentId
    ? state.name.trim() || (profile?.id === studentId && profile.name.trim()) || 'Аккаунт'
    : undefined
  useEffect(() => {
    if (!data || profileLoading) return
    const today = dayKey()
    const badges = achievementDefinitions(data)
    const custom = badges.filter((item) => 'condition' in item)
    const outlines = outline
      ? [...(catalog ?? []).filter(({ slug }) => slug !== outline.slug), outline]
      : catalog
    // Сертификаты уровней и свои достижения учитывают сохранённый прогресс после синхронизации и
    // правок настроек. Встроенные достижения выдают действия ученика, а «уровень» — сертификат
    const award = (current: typeof state) => {
      const certified = awardCertificates(current, outlines)
      return unlockAchievements(certified, today, certified === current ? custom : badges, outlines)
    }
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
    <div className={styles.shell} data-learn-lesson={inLesson || undefined}>
      <TextLink className={styles.skipLink} href="#learn-content">
        Перейти к содержанию
      </TextLink>
      {!inLesson && !inReview && (
        <LearnHeader
          site={data}
          loading={!error}
          authPage={inAuth}
          studentName={studentName}
          hasVocabulary={hasVocabulary}
          reference={reference || undefined}
        />
      )}
      <main
        className={styles.main}
        data-cabinet-page={Boolean(fullWidth) || undefined}
        data-lesson={inLesson || undefined}
        id="learn-content"
        tabIndex={-1}
      >
        {(error instanceof LearnVersionError || incompatible) && <CabinetUpdate />}
        {/* Области статуса стоят на странице всегда, пустыми: часть дикторов не читает живую
            область, которая появилась в документе сразу вместе с текстом. Внутри — обычная
            плашка без своей роли */}
        <div role="status" className={styles.liveSlot}>
          {volatile && <InlineAlert tone="info">{volatileNote}</InlineAlert>}
        </div>
        <div role="status" className={styles.liveSlot}>
          {studentId && pending > 0 && (
            <InlineAlert tone={unavailable ? 'warning' : 'info'}>
              {serverError
                ? 'Сервер пока не принимает изменения. Они сохранены в браузере и уйдут позже.'
                : unavailable
                  ? 'Синхронизация пока недоступна. Изменения сохранены в браузере.'
                  : 'Есть изменения для синхронизации.'}
            </InlineAlert>
          )}
        </div>
        <div role="status" className={styles.liveSlot}>
          {studentId && unsaved > 0 && (
            <InlineAlert
              tone="warning"
              action={
                <Button onClick={() => studentStore.dismissUnsaved(studentId)}>Понятно</Button>
              }
            >
              {unsavedNote(unsaved)}
            </InlineAlert>
          )}
        </div>
        <p role="status" className="visually-hidden">
          {!importPrompt && importNote}
        </p>
        {importPrompt && (
          <InlineAlert
            tone="info"
            title="Перенести прогресс из браузера?"
            action={
              <div className={styles.row}>
                <Button variant="primary" onClick={() => answerImport(true)}>
                  Объединить прогресс
                </Button>
                <Button onClick={() => answerImport(false)}>Оставить в браузере</Button>
              </div>
            }
          >
            В аккаунте уже есть прогресс. Можно объединить его с учебными данными из этого браузера.
          </InlineAlert>
        )}
        <LearnProfile.Provider value={{ profile, loading: profileLoading, unavailable }}>
          {fullWidth ? (
            <div className={styles.pageOutlet}>
              <Outlet />
            </div>
          ) : (
            <Outlet />
          )}
        </LearnProfile.Provider>
      </main>
      {data && !inLesson && !inReview && (
        // Разметка миксина learn-footer, общая с подвалом серверного справочника
        <footer className={styles.footer}>
          <div className={styles.footerInner} data-part="main">
            <div>
              <LearnBrand key={data.brand?.logoUrl ?? ''} site={data} small inverse />
              {contacts?.address && <address>{contacts.address}</address>}
            </div>
            {contacts && <ContactIcons contacts={contacts} />}
          </div>
          <div className={styles.footerInner} data-part="legal">
            <span>
              © {new Date().getFullYear()} {data.name}
            </span>
            {data.siteUrl && (
              <TextLink href={data.siteUrl} data-part="site">
                На сайт <Icon name="external" size={15} />
              </TextLink>
            )}
            {data.account?.policyUrl && (
              <TextLink href={data.account.policyUrl}>Политика конфиденциальности</TextLink>
            )}
          </div>
        </footer>
      )}
    </div>
  )
}
