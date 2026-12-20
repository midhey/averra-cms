import { Link } from '@tanstack/react-router'
import { Icon } from '../ui/Icon'
import { Note } from '../ui/Note'
import { ProgressBar } from '../ui/ProgressBar'
import { mutedClassName, Section } from '../ui/Screen'
import styles from './SetupChecklist.module.scss'

export type SetupItem = {
  key: string
  label: string
  hint: string
  to: '/seo' | '/seo/organization' | '/pages' | '/mail' | '/notifications'
  hash?: string | undefined
  done: boolean
}

type Props = {
  items: readonly SetupItem[]
  /** SMTP — настройка всей установки: ссылку на «Почту» видит только её владелец */
  installationOwner: boolean
}

/**
 * «Что заполнить» перед запуском: прогресс и все пункты — заполненные отмечены, а не исчезают,
 * чтобы было видно, сколько осталось. Всё заполнено — блока нет: обзор не занят тем, что сделано
 */
export function SetupChecklist({ items, installationOwner }: Props) {
  const done = items.filter((item) => item.done).length
  if (items.length === 0 || done === items.length) return null
  // Сначала то, что осталось: глаз сразу находит следующий шаг
  const ordered = [...items].sort((a, b) => Number(a.done) - Number(b.done))
  return (
    <Section
      title="Что заполнить"
      card
      description="Подготовьте сайт к запуску. Пункты отмечаются сами, когда данные заполнены."
    >
      <div className={styles.progress}>
        <span className={styles.progressText}>
          Готово {done} из {items.length}
        </span>
        {/* Полоса — для глаза, число уже сказано текстом выше */}
        <ProgressBar
          tone="success"
          size="thin"
          value={done}
          max={items.length}
          className={styles.bar}
          aria-hidden="true"
        />
      </div>
      <ul className={styles.list}>
        {ordered.map((item) => (
          <li key={item.key} className={item.done ? styles.itemDone : styles.item}>
            <span className={item.done ? styles.markDone : styles.mark} aria-hidden="true">
              {item.done && <Icon name="check" size={14} />}
            </span>
            <span className={styles.text}>
              <span className={styles.label}>
                <span className="visually-hidden">{item.done ? 'Готово: ' : 'Не заполнено: '}</span>
                {item.done ? (
                  item.label
                ) : item.key === 'smtp' && !installationOwner ? (
                  <>
                    {item.label}
                    <span className={mutedClassName}> — настраивает владелец установки</span>
                  </>
                ) : (
                  <Link to={item.to} hash={item.hash} className={styles.link}>
                    {item.label}
                  </Link>
                )}
              </span>
              {!item.done && (
                <Note inline size="small">
                  {item.hint}
                </Note>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
