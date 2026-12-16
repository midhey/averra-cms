import { countRu, formatLearnPrice, learnTerm } from '@averra/schema'
import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Disclosure } from '../ui/Disclosure'
import { Icon } from '../ui/Icon'
import { type CourseOutline, type CourseProducts, LearnRequestError, learnAccount } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import pay from './PurchasePanel.module.scss'
import { isLevel } from './progress'
import { useStudent } from './student-store'
import { useLearnProfile } from './sync'

type Unit = CourseOutline['units'][number]
type Product = CourseProducts['items'][number]

function coversUnit({ unitKey, moduleId }: Product, unit: Unit) {
  return unitKey ? unitKey === unit.id : !moduleId || moduleId === unit.moduleId
}

export function offersForUnit(products: CourseProducts | undefined, unit: Unit) {
  if (!products?.offerUrl) return []
  return products.items.filter((item) => coversUnit(item, unit))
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
  const next = `/courses/${course.slug}/lessons/${lessonId}`
  const price = formatLearnPrice(product.priceKopecks)
  return (
    <div className={pay.layout} data-learn-reload-deferred={checkout.isPending || undefined}>
      {products.test && (
        <p className={pay.testMode} role="note">
          <Icon name="warning" />
          <strong>Тестовый режим оплаты: деньги не спишутся</strong>
        </p>
      )}
      {items.length > 1 && (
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
            </label>
          ))}
        </fieldset>
      )}
      <section className={pay.card} aria-labelledby={id}>
        <h2 id={id}>{product.title}</h2>
        <IncludedMaterials course={course} product={product} unit={unit} />
        <p className={pay.price}>
          <span>Цена</span> <strong>{price}</strong>
        </p>
      </section>
      {checkout.error && (
        <p role="alert">
          {checkout.error instanceof LearnRequestError
            ? checkout.error.message
            : 'Не удалось начать оплату. Попробуй ещё раз.'}
        </p>
      )}
      <div className={pay.checkout}>
        {studentId ? (
          <button
            className={styles.primary}
            type="button"
            aria-disabled={checkout.isPending || undefined}
            aria-busy={checkout.isPending || undefined}
            onClick={() => {
              // Не disabled: при сбое сети кнопка осталась бы без фокуса
              if (!checkout.isPending) checkout.mutate(product.id)
            }}
          >
            {checkout.isPending ? 'Открываем оплату…' : `Оплатить ${price}`}
          </button>
        ) : (
          <LearnLink className={styles.primary} to="/login" search={{ next }}>
            Войти, чтобы оплатить
          </LearnLink>
        )}
        {studentId && (
          <p className={pay.terms}>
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
        <p className={pay.terms}>
          Чек пришлёт продавец на почту. Оплачивая, ты принимаешь{' '}
          <a href={products.offerUrl} target="_blank" rel="noreferrer">
            условия оферты
          </a>
          .
        </p>
      </div>
      {tutor && (
        <a className={styles.textAction} href={tutor}>
          Записаться на занятие <Icon name="external" size={15} />
        </a>
      )}
    </div>
  )
}

function IncludedMaterials({
  course,
  product,
  unit,
}: {
  course: CourseOutline
  product: Product
  unit: Unit
}) {
  const units = course.units.filter((entry) => coversUnit(product, entry))
  const groups = course.modules
    .map((module) => ({ module, entries: units.filter(({ moduleId }) => moduleId === module.id) }))
    .filter(({ entries }) => entries.length > 0)
  const ungrouped = units.filter(
    ({ moduleId }) => !groups.some(({ module }) => module.id === moduleId),
  )
  const levels = groups.filter(({ module }) => isLevel(module)).map(({ module }) => module.level)
  const modules = groups
    .filter(({ module }) => !isLevel(module))
    .map(({ module }) => `«${module.title}»`)
  const lessonCount = units.reduce((sum, entry) => sum + entry.lessons.length, 0)
  const scope = [
    levels.length > 0 && `${levels.length === 1 ? 'Уровень' : 'Уровни'} ${levels.join(', ')}`,
    modules.length > 0 && `${modules.length === 1 ? 'Модуль' : 'Модули'} ${modules.join(', ')}`,
    countRu(lessonCount, ['урок', 'урока', 'уроков']),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <ul className={pay.scope} aria-label="Что входит">
        <li>
          <Icon name="check" /> {scope}
        </li>
        <li>
          <Icon name="check" /> Включая этот урок и весь юнит «{unit.title}»
        </li>
        <li>
          <Icon name="check" />
          {product.durationDays === null
            ? 'Бессрочный доступ'
            : `Доступ на ${countRu(product.durationDays, ['день', 'дня', 'дней'])}`}
        </li>
      </ul>
      <Disclosure className={pay.details} summary="Юниты в доступе">
        {groups.map(({ module, entries }) => (
          <div key={module.id}>
            <strong>{module.title}</strong>
            <IncludedUnits units={entries} />
          </div>
        ))}
        {ungrouped.length > 0 && (
          <div>
            {groups.length > 0 && <strong>Юниты без модуля</strong>}
            <IncludedUnits units={ungrouped} />
          </div>
        )}
      </Disclosure>
    </>
  )
}

function IncludedUnits({ units }: { units: Unit[] }) {
  return (
    <ul>
      {units.map(({ id, title, lessons }) => (
        <li key={id}>
          {title} · {countRu(lessons.length, ['урок', 'урока', 'уроков'])}
        </li>
      ))}
    </ul>
  )
}
