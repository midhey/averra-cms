import { learnConsentText } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { LearnRequestError, learnAccount, learnQueries } from './api'
import { dayKey } from './dates'
import { downloadFile } from './download'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { syncStudent, useLearnProfile, useProfileLoading } from './sync'
import { usePageTitle } from './View'

const problem = (error: unknown) =>
  error instanceof LearnRequestError
    ? error.message
    : 'Не удалось связаться с кабинетом. Проверьте подключение и повторите попытку.'

export function LoginPage({ next }: { next?: string }) {
  usePageTitle('Вход в кабинет')
  const { data, isPending, isError } = useQuery(learnQueries.theme)
  const { studentId } = useStudent()
  const navigate = useNavigate<LearnRouter>()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [consent, setConsent] = useState(false)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const returnPath =
    next && (import.meta.env.DEV && !next.startsWith('/pay/') ? `/learn.html${next}` : next)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (!sent) {
        await learnAccount.requestCode(email)
        setSent(true)
      } else {
        const profile = await learnAccount.verifyCode({ email, code, name, consent })
        studentStore.open(profile.id)
        if (returnPath) window.location.assign(returnPath)
        else await navigate({ to: '/profile' })
      }
    } catch (error) {
      setError(problem(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className={styles.panel}
      data-learn-reload-deferred={Boolean(email || sent || busy) || undefined}
    >
      <h1>Вход в кабинет</h1>
      {studentId ? (
        returnPath ? (
          <a href={returnPath}>Продолжить</a>
        ) : (
          <LearnLink to="/profile">Открыть аккаунт</LearnLink>
        )
      ) : isPending ? (
        <Skeleton className={styles.stack} label="Загружаем форму входа">
          <div className={styles.field}>
            <SkeletonBar width="short" />
            <SkeletonBar shape="control" />
          </div>
          <SkeletonBar shape="control" width="short" />
        </Skeleton>
      ) : isError || !data?.account ? (
        <p>Вход сейчас недоступен.</p>
      ) : (
        <form className={styles.stack} onSubmit={submit}>
          {sent ? (
            <>
              <p>Отправили код на {email}.</p>
              <label className={styles.field}>
                Код из письма
                <input
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Имя при регистрации (необязательно)
                <input
                  autoComplete="name"
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              {data.account.policyUrl && (
                <div className={styles.stack}>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                    />
                    {learnConsentText} (при первом входе)
                  </label>
                  <a href={data.account.policyUrl} target="_blank" rel="noreferrer">
                    Политика обработки персональных данных
                  </a>
                </div>
              )}
            </>
          ) : (
            <label className={styles.field}>
              Электронная почта
              <input
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
          )}
          {error && (
            <p className={styles.notice} role="alert">
              {error}
            </p>
          )}
          <div className={styles.row}>
            <button type="submit" className={styles.primary} disabled={busy}>
              {sent ? 'Войти по коду' : 'Получить код'}
            </button>
            {sent && (
              <button
                type="button"
                className={styles.button}
                disabled={busy}
                onClick={() => {
                  setSent(false)
                  setCode('')
                  setError('')
                }}
              >
                Запросить новый код
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

export function ProfilePage() {
  usePageTitle('Мой аккаунт')
  const { studentId, state } = useStudent()
  const profile = useLearnProfile()
  const profileLoading = useProfileLoading()
  const navigate = useNavigate<LearnRouter>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!studentId)
    return (
      <section className={styles.panel}>
        <h1>Мой аккаунт</h1>
        <LearnLink to="/login">Войти</LearnLink>
      </section>
    )

  async function perform(action: 'export' | 'logout' | 'delete', id: string) {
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
      setError(problem(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.panel} data-learn-reload-deferred={busy || undefined}>
      <h1>Мой аккаунт</h1>
      {state.name && <p>{state.name}</p>}
      {profileLoading ? (
        <Skeleton label="Загружаем профиль ученика">
          <SkeletonBar width="medium" />
        </Skeleton>
      ) : (
        profile?.id === studentId && <p>{profile.email}</p>
      )}
      <div className={styles.row}>
        <button
          className={styles.primary}
          type="button"
          disabled={busy}
          onClick={() => void perform('export', studentId)}
        >
          Скачать мои данные
        </button>
        <button
          className={styles.button}
          type="button"
          disabled={busy}
          onClick={() => void perform('logout', studentId)}
        >
          Выйти
        </button>
        {!confirm && (
          <button
            className={styles.button}
            type="button"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            Удалить аккаунт
          </button>
        )}
      </div>
      {confirm && (
        <div className={styles.notice}>
          <p>
            Удалить аккаунт, прогресс, словарь и выданные доступы? Восстановить их не получится.
          </p>
          <div className={styles.row}>
            <button
              className={styles.button}
              type="button"
              disabled={busy}
              onClick={() => void perform('delete', studentId)}
            >
              Да, удалить аккаунт
            </button>
            <button
              className={styles.button}
              type="button"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Отмена
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
