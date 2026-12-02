import { formatLearnPrice, learnTerm } from '@averra/schema'
import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Icon } from '../ui/Icon'
import { type CourseOutline, type CourseProducts, LearnRequestError, learnAccount } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import pay from './PurchasePanel.module.scss'
import { useStudent } from './student-store'
import { useLearnProfile } from './sync'
import { LockIcon } from './View'

type Unit = CourseOutline['units'][number]

export function offersForUnit(products: CourseProducts | undefined, unit: Unit) {
  if (!products?.offerUrl) return []
  return products.items.filter(({ unitKey, moduleId }) =>
    unitKey ? unitKey === unit.id : !moduleId || moduleId === unit.moduleId,
  )
}

export function PurchasePanel({
  course,
  products,
  unit,
  lessonId,
  tutor,
}: {
  course: CourseOutline
  products: CourseProducts
  unit: Unit
  lessonId: string
  tutor?: string
}) {
  const { studentId } = useStudent()
  const profile = useLearnProfile()
  const items = offersForUnit(products, unit)
  const [selected, setSelected] = useState<string>()
  const product = items.find(({ id }) => id === selected) ?? items[0]
  const id = useId()
  const checkout = useMutation({
    mutationFn: learnAccount.checkout,
    onSuccess: ({ confirmationUrl, returnUrl }) =>
      window.location.assign(confirmationUrl ?? returnUrl),
  })
  if (!product || !products.offerUrl) return null
  const units = course.units.filter((unit) =>
    product.unitKey
      ? unit.id === product.unitKey
      : !product.moduleId || unit.moduleId === product.moduleId,
  )
  const lessonCount = units.reduce((sum, unit) => sum + unit.lessons.length, 0)
  const next = `/courses/${course.slug}/lessons/${lessonId}`
  return (
    <div className={pay.layout} data-learn-reload-deferred={checkout.isPending || undefined}>
      <section className={pay.card} aria-labelledby={id}>
        <header className={pay.heading}>
          <span className={pay.lock}>
            <LockIcon />
          </span>
          <h1 id={id}>Открыть доступ</h1>
        </header>
        <p className={styles.muted}>Выбери, к какой части курса открыть доступ.</p>
        {products.test && (
          <p className={pay.testMode}>
            <Icon name="warning" />
            <strong>Тестовый режим оплаты: деньги не спишутся</strong>
          </p>
        )}
        <fieldset className={pay.options}>
          <legend>Варианты доступа</legend>
          {items.map((item) => (
            <label className={pay.option} key={item.id}>
              <input
                name={id}
                type="radio"
                checked={item.id === product.id}
                onChange={() => {
                  checkout.reset()
                  setSelected(item.id)
                }}
                disabled={checkout.isPending}
              />
              <span>
                <strong>{item.title}</strong>
                <small>{learnTerm(item.durationDays)}</small>
              </span>
              <strong>{formatLearnPrice(item.priceKopecks)}</strong>
            </label>
          ))}
        </fieldset>
        {studentId && (
          <p className={pay.account}>
            Доступ откроется{' '}
            {profile?.email ? (
              <>
                для <strong>{profile.email}</strong>
              </>
            ) : (
              'в твоём аккаунте'
            )}{' '}
            после оплаты и будет доступен на других устройствах.
          </p>
        )}
        {checkout.error && (
          <p role="alert">
            {checkout.error instanceof LearnRequestError
              ? checkout.error.message
              : 'Не удалось начать оплату. Попробуй ещё раз.'}
          </p>
        )}
        {studentId ? (
          <button
            className={styles.primary}
            type="button"
            disabled={checkout.isPending}
            onClick={() => checkout.mutate(product.id)}
          >
            {checkout.isPending
              ? 'Открываем оплату…'
              : `Оплатить ${formatLearnPrice(product.priceKopecks)}`}
          </button>
        ) : (
          <LearnLink className={styles.primary} to="/login" search={{ next }}>
            Войти, чтобы оплатить
          </LearnLink>
        )}
        <p className={pay.terms}>
          Чек пришлёт преподаватель на почту. Оплачивая, ты принимаешь{' '}
          <a href={products.offerUrl} target="_blank" rel="noreferrer">
            условия оферты
          </a>
          .
        </p>
      </section>
      <aside className={pay.sidebar}>
        <section className={pay.card} aria-labelledby={`${id}-inside`}>
          <h2 id={`${id}-inside`}>Что входит</h2>
          <p>
            {product.unit ?? product.module ?? course.title} · уроков: {lessonCount}
          </p>
          {units.length > 0 && (
            <ul className={pay.units}>
              {units.slice(0, 3).map((entry) => (
                <li key={entry.id}>{entry.title}</li>
              ))}
            </ul>
          )}
          {units.length > 3 && <p className={styles.muted}>Других юнитов: {units.length - 3}</p>}
        </section>
        {tutor && (
          <section className={pay.card}>
            <h2>Заниматься с преподавателем</h2>
            <a className={styles.textAction} href={tutor}>
              Записаться на занятие <Icon name="external" size={15} />
            </a>
          </section>
        )}
      </aside>
    </div>
  )
}
