import type { ReactNode } from 'react'
import { cx } from './cx'
import styles from './FolderCard.module.scss'
import { type CardLink, type StickerTone, type Tilt, tiltAttribute } from './notebook'
import { TextLink } from './TextLink'

type FolderCardProps = {
  /** Надпись папки прописными: «Словарь», «Серия» */
  label: string
  /** Живая цифра крупно: «12», «0 XP» */
  value: ReactNode
  /** Рукописная пометка под цифрой: «слов к повтору сегодня» */
  note?: ReactNode
  /** Подпись ссылки: «Открыть словарь». Стрелка добавляется сама */
  action?: string | undefined
  /** Ссылка — Link роутера или <a>; растягивается на всю папку */
  link?: CardLink | undefined
  /** Адрес, если ссылка — обычная <a> */
  href?: string | undefined
  tone?: StickerTone | undefined
  tilt?: Tilt | undefined
  /** false — без язычка (стикер колонки «сегодня» в каталоге) */
  tab?: boolean | undefined
  /** inline — пометка в строку справа от цифры («5 дней не прерывайте!») */
  layout?: 'stack' | 'inline' | undefined
  className?: string | undefined
  children?: ReactNode
}

/**
 * Карточка-папка с язычком сверху: надпись, живая цифра, рукописная пометка и действие. Вся
 * папка — одна ссылка, под курсором приподнимается. На телефоне — строка «цифра · подпись · →»
 */
export function FolderCard({
  label,
  value,
  note,
  action,
  link,
  href,
  tone = 1,
  tilt = 'none',
  tab = true,
  layout = 'stack',
  className,
  children,
}: FolderCardProps) {
  const text = (
    <>
      <span data-part="action-text">{action}</span> <span aria-hidden="true">→</span>
    </>
  )
  return (
    <article
      className={cx(styles.root, className)}
      data-tone={tone}
      data-tilt={tiltAttribute(tilt)}
      data-static={!action || undefined}
      data-tabless={tab ? undefined : ''}
      data-layout={layout === 'inline' ? 'inline' : undefined}
    >
      <p data-part="label">{label}</p>
      {layout === 'inline' ? (
        <p data-part="line">
          {value != null && <span data-part="value">{value}</span>}
          {note && <span data-part="note">{note}</span>}
        </p>
      ) : (
        <>
          {value != null && <p data-part="value">{value}</p>}
          {note && <p data-part="note">{note}</p>}
        </>
      )}
      {children}
      {action && (link ? link({ children: text }) : <TextLink href={href}>{text}</TextLink>)}
    </article>
  )
}
