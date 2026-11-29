import { useEffect } from 'react'
import { LearnRequestError } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'

export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} — Averra Learn`
  }, [title])
}

export function Pending() {
  return <p role="status">Загружаем материалы…</p>
}

export function NotFound() {
  usePageTitle('Страница не найдена')
  return (
    <section className={styles.panel}>
      <h1>Страница не найдена</h1>
      <LearnLink to="/">К списку курсов</LearnLink>
    </section>
  )
}

export function LoadFailure({ error, retry }: { error: Error; retry: () => void }) {
  if (error instanceof LearnRequestError && error.status === 404) return <NotFound />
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

export function LockIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <rect x="4" y="9" width="12" height="8" rx="2" />
      <path d="M7 9V6a3 3 0 1 1 6 0v3m-3 3v2" strokeLinecap="round" />
    </svg>
  )
}

export function Meter({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div className={styles.meter}>
      <progress aria-label={label} value={Math.min(done, total)} max={Math.max(1, total)} />
      <span>
        {done} из {total}
      </span>
    </div>
  )
}
