import { StatusPill } from '../ui/StatusPill'

const formatExpiry = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })

export function AccessTerm({
  expiresAt,
  now = Date.now(),
}: {
  expiresAt: string | null
  now?: number
}) {
  if (!expiresAt) return <StatusPill tone="success">Бессрочно</StatusPill>
  const date = <time dateTime={expiresAt}>{formatExpiry.format(new Date(expiresAt))}</time>
  return Date.parse(expiresAt) <= now ? (
    <StatusPill tone="neutral">Истёк {date}</StatusPill>
  ) : (
    <StatusPill tone="success">До {date}</StatusPill>
  )
}
