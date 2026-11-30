import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Icon } from '../ui/Icon'
import { LearnRequestError, learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'

export function usePageTitle(title: string) {
  const { data } = useQuery(learnQueries.theme)
  const name = data?.name
  useEffect(() => {
    document.title = name ? `${title} — ${name}` : title
  }, [name, title])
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
        {done} из {total}
        {suffix && ` ${suffix}`}
      </span>
    </div>
  )
}
