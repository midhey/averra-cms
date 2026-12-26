import type { ReactNode, Ref } from 'react'
import { cx } from './cx'
import { Icon, type IconName } from './Icon'
import styles from './InlineAlert.module.scss'

export type AlertTone = 'info' | 'success' | 'warning' | 'danger'

const toneIcons: Record<AlertTone, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'warning',
  danger: 'warning',
}

type InlineAlertProps = {
  tone: AlertTone
  title?: ReactNode
  children?: ReactNode
  /** false — без значка и плотнее: пояснение внутри окна, где значок спорил бы с полями формы */
  icon?: boolean
  /** Кнопка рядом: «Повторить», «Открыть настройки» */
  action?: ReactNode
  /**
   * Сообщение появилось в ответ на действие человека: итог нажатия («Сохранено») или
   * предупреждение, которое выросло из выбора в форме («Владелец может всё» после выбора роли).
   * role="status": диктор прочитает его, не прерывая. Без live такое появление он пропустит
   */
  live?: boolean
  /**
   * Ошибка-состояние, которая есть на экране с самого открытия и не связана с действием
   * («Приглашения не уйдут: почта выключена»): без role="alert", иначе диктор перебивал бы ею
   * каждый заход на экран. Только для danger — остальные тоны и так без роли
   */
  static?: boolean
  /**
   * Перевести на плашку фокус после действия, когда форма под ней поменялась или ушла
   * («Пароль изменён»): tabIndex=-1 — фокус ставится из кода, в порядок Tab она не попадает
   */
  focusable?: boolean
  /** Для фокуса из кода вместе с focusable */
  ref?: Ref<HTMLDivElement>
  className?: string | undefined
}

/** Какая роль у плашки: от неё зависит, прочитает ли диктор её появление и перебьёт ли ради неё */
export function alertRole({
  tone,
  live,
  static: isStatic,
}: Pick<InlineAlertProps, 'tone' | 'live' | 'static'>) {
  if (tone === 'danger' && !isStatic) return 'alert'
  return live ? 'status' : undefined
}

/**
 * Сообщение внутри экрана. Ошибка — role="alert": диктор прочитает её сразу, как она появилась
 * (общая ошибка формы, соглашения), кроме постоянной (`static`). Остальные тоны — обычный текст
 * или, с live, role="status"
 */
export function InlineAlert({
  tone,
  title,
  children,
  icon = true,
  action,
  live,
  static: isStatic,
  focusable,
  ref,
  className,
}: InlineAlertProps) {
  return (
    <div
      ref={ref}
      className={cx(styles.alert, styles[tone], !icon && styles.plain, className)}
      role={alertRole({ tone, live, static: isStatic })}
      tabIndex={focusable ? -1 : undefined}
    >
      {icon && <Icon name={toneIcons[tone]} className={styles.icon} />}
      <div className={styles.body}>
        {title && <p className={styles.title}>{title}</p>}
        {children && <div>{children}</div>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}
