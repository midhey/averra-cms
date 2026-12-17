import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Icon } from '../ui/Icon'
import { LearnRequestError, LearnVersionError, learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { refreshLearnCabinet } from './worker-update'

export function usePageTitle(title: string) {
  const { data } = useQuery(learnQueries.theme)
  const name = data?.name
  useEffect(() => {
    document.title = name ? `${title} — ${name}` : title
  }, [name, title])
}

export function NotFound() {
  usePageTitle('Страница не найдена')
  return (
    <section className={styles.panel}>
      <h1>Страница не найдена</h1>
      <LearnLink to="/courses">К списку курсов</LearnLink>
    </section>
  )
}

export function LoadFailure({ error, retry }: { error: Error; retry: () => void }) {
  if (error instanceof LearnRequestError && error.status === 404) return <NotFound />
  if (error instanceof LearnVersionError) return <CabinetUpdate />
  return (
    <section className={styles.panel}>
      <h1>Материалы не загрузились</h1>
      <p role="alert">Проверь подключение к интернету и попробуй ещё раз.</p>
      <button className={styles.button} type="button" onClick={retry}>
        Повторить загрузку
      </button>
    </section>
  )
}

export function CabinetUpdate() {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  function update() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    void refreshLearnCabinet().catch(() => {
      setBusy(false)
      setFailed(true)
    })
  }
  return (
    <section className={styles.panel}>
      <h2>Материалы не открылись</h2>
      <p role="alert">
        {failed
          ? 'Проверь подключение к интернету и попробуй обновить кабинет ещё раз.'
          : 'Обнови кабинет, чтобы загрузить версию, которая работает с сервером.'}
      </p>
      <button
        className={styles.button}
        type="button"
        onClick={update}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
      >
        Обновить кабинет
      </button>
    </section>
  )
}

export function LockIcon() {
  return <Icon name="lock" />
}

export function Meter({
  done,
  total,
  label,
  suffix,
}: {
  done: number
  total: number
  label: string
  suffix?: string
}) {
  return (
    <div className={styles.meter}>
      <progress aria-label={label} value={Math.min(done, total)} max={Math.max(1, total)} />
      <span>
        <span className={styles.shortLabel}>
          {done} из {total}
        </span>
        {suffix && ` ${suffix}`}
      </span>
    </div>
  )
}
