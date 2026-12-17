import { learnPageTitle } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Icon } from '../ui/Icon'
import { ProgressBar, type ProgressSize, type ProgressTone } from '../ui/ProgressBar'
import { LearnRequestError, LearnVersionError, learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { refreshLearnCabinet } from './worker-update'

export function usePageTitle(title: string) {
  const { data } = useQuery(learnQueries.theme)
  const name = data?.name
  useEffect(() => {
    document.title = learnPageTitle(title, name)
  }, [name, title])
}

export function NotFound() {
  usePageTitle('Страница не найдена')
  return (
    <Card as="section">
      <h1>Страница не найдена</h1>
      <LearnLink to="/courses">К списку курсов</LearnLink>
    </Card>
  )
}

export function LoadFailure({ error, retry }: { error: Error; retry: () => void }) {
  if (error instanceof LearnRequestError && error.status === 404) return <NotFound />
  if (error instanceof LearnVersionError) return <CabinetUpdate />
  return (
    <Card as="section">
      <h1>Материалы не загрузились</h1>
      <p role="alert">Проверь подключение к интернету и попробуй ещё раз.</p>
      <Button className={styles.fitAction} onClick={retry}>
        Повторить загрузку
      </Button>
    </Card>
  )
}

export function CabinetUpdate() {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  function update() {
    setBusy(true)
    setFailed(false)
    void refreshLearnCabinet().catch(() => {
      setBusy(false)
      setFailed(true)
    })
  }
  return (
    <Card as="section">
      <h2>Материалы не открылись</h2>
      <p role="alert">
        {failed
          ? 'Проверь подключение к интернету и попробуй обновить кабинет ещё раз.'
          : 'Обнови кабинет, чтобы загрузить версию, которая работает с сервером.'}
      </p>
      <Button className={styles.fitAction} onClick={update} loading={busy}>
        Обновить кабинет
      </Button>
    </Card>
  )
}

export function LockIcon() {
  return <Icon name="lock" />
}

/** Полоса «X из Y» кабинета: мастер-ProgressBar и счёт рядом */
export function Meter({
  done,
  total,
  label,
  suffix,
  tone,
  size,
}: {
  done: number
  total: number
  label: string
  suffix?: string
  tone?: ProgressTone
  size?: ProgressSize
}) {
  return (
    <div className={styles.meter}>
      <ProgressBar
        aria-label={label}
        value={Math.min(done, total)}
        max={Math.max(1, total)}
        tone={tone}
        size={size}
      />
      <span>
        <span className={styles.shortLabel}>
          {done} из {total}
        </span>
        {suffix && ` ${suffix}`}
      </span>
    </div>
  )
}
