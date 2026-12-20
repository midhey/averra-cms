import { learnPageTitle } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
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

// Экраны состояний кабинета — мастера: «не найдено» — EmptyState (заголовок первого уровня, его
// берёт фокус после перехода), ошибка — InlineAlert danger с действием. role="alert" — только у
// ошибки, его ставит сам InlineAlert
export function NotFound() {
  usePageTitle('Страница не найдена')
  return (
    <EmptyState
      icon="search"
      title="Страница не найдена"
      headingLevel={1}
      action={
        <LearnLink className={buttonClassName()} to="/courses">
          К списку курсов
        </LearnLink>
      }
    />
  )
}

export function LoadFailure({ error, retry }: { error: Error; retry: () => void }) {
  if (error instanceof LearnRequestError && error.status === 404) return <NotFound />
  if (error instanceof LearnVersionError) return <CabinetUpdate />
  return (
    <section className={styles.stack} aria-labelledby="learn-load-failure">
      <h1 id="learn-load-failure">Материалы не загрузились</h1>
      <InlineAlert tone="danger" action={<Button onClick={retry}>Повторить загрузку</Button>}>
        Проверь подключение к интернету и попробуй ещё раз.
      </InlineAlert>
    </section>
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
    <InlineAlert
      tone="danger"
      title="Материалы не открылись"
      action={
        <Button onClick={update} loading={busy}>
          Обновить кабинет
        </Button>
      }
    >
      {failed
        ? 'Проверь подключение к интернету и попробуй обновить кабинет ещё раз.'
        : 'Обнови кабинет, чтобы загрузить версию, которая работает с сервером.'}
    </InlineAlert>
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
