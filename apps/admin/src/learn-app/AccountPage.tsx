import type { LearnCabinetAccess } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Disclosure } from '../ui/Disclosure'
import { Icon } from '../ui/Icon'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { accountProblem, LearnRequestError, learnAccount, learnQueries } from './api'
import { dayKey } from './dates'
import { downloadFile } from './download'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { syncStudent, useLearnProfileState } from './sync'
import { usePageTitle } from './View'

const accessDate = new Intl.DateTimeFormat('ru', { dateStyle: 'long' })

function CourseAccess({ course }: { course: LearnCabinetAccess[number] }) {
  return (
    <li className={styles.accessCourse}>
      <strong>{course.title}</strong>
      {course.grants.length > 0 ? (
        <ul className={styles.accessTerms}>
          {course.grants.map(({ id, module, unit, lesson, expiresAt }) => (
            <li key={id}>
              <Icon name="check" size={16} />
              <span>
                {lesson ?? unit ?? module ?? 'Весь курс'} ·{' '}
                {expiresAt ? (
                  <>
                    до <time dateTime={expiresAt}>{accessDate.format(new Date(expiresAt))}</time>
                  </>
                ) : (
                  'бессрочно'
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <span className={styles.muted}>
          {course.hasFreeLessons ? 'Бесплатные уроки' : 'Доступ пока не открыт'}
        </span>
      )}
    </li>
  )
}

export function ProfilePage() {
  usePageTitle('Мой аккаунт')
  const { studentId, state, pending } = useStudent()
  const { profile, loading: profileLoading, unavailable } = useLearnProfileState()
  const access = useQuery(learnQueries.access(studentId))
  const navigate = useNavigate<LearnRouter>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deleteToggle = useRef<HTMLButtonElement>(null)

  if (!studentId)
    return (
      <section className={styles.panel}>
        <h1>Мой аккаунт</h1>
        <LearnLink to="/login">Войти</LearnLink>
      </section>
    )

  async function perform(action: 'export' | 'logout' | 'delete', id: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action !== 'delete') {
        const student = await syncStudent()
        if (student?.id !== id) throw new LearnRequestError(401, 'Войдите в аккаунт ещё раз')
      }
      if (action === 'export') {
        const data = await learnAccount.export()
        downloadFile(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
          `averra-learn-${dayKey()}.json`,
        )
      } else {
        if (action === 'delete') await learnAccount.delete(id)
        else await learnAccount.logout(id)
        studentStore.close(id, true)
        await navigate({ to: '/' })
      }
    } catch (error) {
      setError(accountProblem(error))
    } finally {
      setBusy(false)
    }
  }

  const currentProfile = profile?.id === studentId ? profile : undefined
  const name = state.name || currentProfile?.name
  const initial = Array.from(name || currentProfile?.email || '')[0]?.toLocaleUpperCase('ru')

  return (
    <div className={styles.profile} data-learn-reload-deferred={busy || undefined}>
      <header className={styles.profileHeader}>
        {initial && (
          <span className={styles.profileMark} aria-hidden="true">
            {initial}
          </span>
        )}
        <div>
          <h1>{name || 'Мой аккаунт'}</h1>
          {profileLoading ? (
            <Skeleton label="Загружаем профиль ученика">
              <SkeletonBar width="medium" />
            </Skeleton>
          ) : (
            currentProfile && <p className={styles.muted}>{currentProfile.email}</p>
          )}
        </div>
      </header>
      <section className={styles.panel} aria-labelledby="learn-profile-access">
        <h2 id="learn-profile-access">Мой доступ</h2>
        {access.isPending ? (
          <Skeleton label="Загружаем доступ к курсам">
            <SkeletonBar width="medium" />
          </Skeleton>
        ) : access.isError ? (
          <p className={styles.muted}>Не удалось загрузить доступ. Он обновится при подключении.</p>
        ) : access.data.length ? (
          <ul className={styles.accessList}>
            {access.data.map((course) => (
              <CourseAccess key={course.slug} course={course} />
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>Опубликованных курсов пока нет.</p>
        )}
        <LearnLink className={styles.textAction} to="/courses">
          К курсам <Icon name="arrow-right" size={16} />
        </LearnLink>
      </section>
      <p className={styles.profileSync} role="status">
        <Icon name="sync" />
        {unavailable || !navigator.onLine
          ? 'Изменения в браузере синхронизируются после восстановления связи'
          : pending || profileLoading
            ? 'Синхронизируем прогресс'
            : 'Прогресс сохраняется и виден на других устройствах'}
      </p>
      <button
        className={`${styles.button} ${styles.profileLogout}`}
        type="button"
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onClick={() => void perform('logout', studentId)}
      >
        Выйти
      </button>
      <Disclosure
        className={styles.profileData}
        summary="Мои данные и удаление аккаунта"
        onToggle={(event) => {
          if (!event.currentTarget.open) setConfirm(false)
        }}
      >
        <div className={styles.stack}>
          <p>Храним почту, имя, прогресс, словарь, покупки и дату согласия.</p>
          <a
            className={styles.textAction}
            href="/api/learn/app/me/export"
            aria-disabled={busy || undefined}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              if (!busy) void perform('export', studentId)
            }}
          >
            Скачать мои данные
          </a>
          <p id="learn-delete-warning">
            Удаление завершит все сессии и удалит прогресс, словарь и выданные доступы. Восстановить
            их нельзя.
          </p>
          <button
            ref={deleteToggle}
            className={`${styles.linkButton} ${styles.dangerAction}`}
            type="button"
            aria-disabled={busy || undefined}
            aria-describedby="learn-delete-warning"
            aria-expanded={confirm}
            onClick={() => {
              if (!busy) setConfirm(!confirm)
            }}
          >
            Удалить аккаунт…
          </button>
          {confirm && (
            <div className={styles.row}>
              <button
                className={`${styles.button} ${styles.dangerAction}`}
                type="button"
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
                onClick={() => void perform('delete', studentId)}
              >
                Да, удалить аккаунт
              </button>
              <button
                className={styles.button}
                type="button"
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (busy) return
                  // «Отмена» уходит вместе со строкой: фокус — на кнопку, которая её открыла
                  setConfirm(false)
                  deleteToggle.current?.focus()
                }}
              >
                Отмена
              </button>
            </div>
          )}
        </div>
      </Disclosure>
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
