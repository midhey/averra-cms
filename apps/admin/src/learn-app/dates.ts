export function dayKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// Календарные дни считаем в UTC, чтобы переход на летнее время не менял интервалы.
const dayMs = 86_400_000
const timestamp = (day: string) => Date.parse(`${day}T00:00:00Z`)

export const daysBetween = (from: string, to: string) => (timestamp(to) - timestamp(from)) / dayMs

export function addDays(day: string, days: number) {
  return new Date(timestamp(day) + days * dayMs).toISOString().slice(0, 10)
}

export function activityWeek(activity: Readonly<Record<string, number>>, today: string) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6)
    return { date, amount: activity[date] ?? 0 }
  })
}

export function displayDate(
  day: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'long' },
) {
  return new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: 'UTC' }).format(timestamp(day))
}
