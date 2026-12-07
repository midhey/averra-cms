import { BusinessDay, type LocalBusinessDetails } from '@averra/schema'
import { TextInput } from '../ui/Field'
import styles from './SearchMarkupSections.module.scss'
import type { SettingsForm } from './use-settings-form'

const weekday: Record<BusinessDay, string> = {
  Monday: 'Понедельник',
  Tuesday: 'Вторник',
  Wednesday: 'Среда',
  Thursday: 'Четверг',
  Friday: 'Пятница',
  Saturday: 'Суббота',
  Sunday: 'Воскресенье',
}
const times = { opens: 'Открытие', closes: 'Закрытие' } as const

export function LocalBusinessFields({
  value,
  onChange,
  form,
}: {
  value: LocalBusinessDetails
  onChange: (value: LocalBusinessDetails) => void
  form: SettingsForm
}) {
  const text = (key: 'priceRange' | 'areaServed') => ({
    name: `localBusiness.${key}`,
    value: value[key],
    error: form.error(`localBusiness.${key}`),
    onChange: (event: { target: { value: string } }) => {
      onChange({ ...value, [key]: event.target.value })
      form.clear(`localBusiness.${key}`)
    },
  })
  const setHours = (day: BusinessDay, key: keyof typeof times, time: string) => {
    const openingHours = { ...value.openingHours }
    const next = { opens: '', closes: '', ...openingHours[day], [key]: time }
    if (next.opens || next.closes) openingHours[day] = next
    else delete openingHours[day]
    onChange({ ...value, openingHours })
    form.clear(`localBusiness.openingHours.${day}.${key}`)
  }
  return (
    <>
      <fieldset className={styles.hours}>
        <legend>Часы работы</legend>
        <p className={styles.caption}>Укажите оба времени или оставьте день пустым.</p>
        <div className={styles.day} aria-hidden="true">
          <span />
          <span>Открытие</span>
          <span>Закрытие</span>
        </div>
        {BusinessDay.options.map((day) => (
          <div key={day} className={styles.day}>
            <span>{weekday[day]}</span>
            {(['opens', 'closes'] as const).map((key) => {
              const name = `localBusiness.openingHours.${day}.${key}`
              return (
                <TextInput
                  key={key}
                  type="time"
                  label={`${weekday[day]} — ${times[key].toLowerCase()}`}
                  hideLabel
                  name={name}
                  value={value.openingHours[day]?.[key] ?? ''}
                  error={form.error(name)}
                  onChange={(event) => setHours(day, key, event.target.value)}
                />
              )
            })}
          </div>
        ))}
      </fieldset>
      <TextInput
        label="Ценовой диапазон"
        placeholder="500–1500 ₽"
        maxChars={99}
        {...text('priceRange')}
      />
      <TextInput
        label="Область обслуживания"
        placeholder="Тверь и область"
        maxChars={200}
        {...text('areaServed')}
      />
    </>
  )
}
