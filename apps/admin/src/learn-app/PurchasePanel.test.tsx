// @vitest-environment happy-dom
import type { LearnCourseOutline } from '@averra/schema'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { CourseProducts } from './api'
import { IncludedMaterials } from './PurchasePanel'

afterEach(cleanup)

type Unit = LearnCourseOutline['units'][number]

const unit = (id: string, title: string, moduleId: string, lessons: number): Unit => ({
  id,
  title,
  description: '',
  moduleId,
  access: 'locked',
  lessons: Array.from({ length: lessons }, (_, index) => ({
    id: `${id}-${index}`,
    title: `Урок ${index + 1}`,
    access: 'locked' as const,
  })),
})

// Курсы как в e2e кабинета: английский по уровням и фотография по модулям
const english: LearnCourseOutline = {
  slug: 'english',
  title: 'Английский',
  description: '',
  exerciseSets: ['basic'],
  modules: [
    { id: 'a1', level: 'A1', title: 'Начальный уровень', description: '' },
    { id: 'a2', level: 'A2', title: 'Элементарный уровень', description: '' },
  ],
  hasPlacement: true,
  units: [
    unit('start', 'Начало', 'a1', 2),
    unit('talk', 'Разговорная практика', 'a1', 1),
    unit('city', 'Прогулка по городу', 'a2', 1),
  ],
}

const photo: LearnCourseOutline = {
  slug: 'photo',
  title: 'Мобильная фотография',
  description: '',
  exerciseSets: ['basic'],
  modules: [
    { id: 'basics', title: 'Основы', description: '' },
    { id: 'street', title: 'Практика', description: '' },
  ],
  hasPlacement: false,
  units: [
    unit('camera', 'Камера телефона', 'basics', 1),
    unit('outside', 'Съёмка на улице', 'street', 1),
  ],
}

/** Доступ ко всему курсу на месяц */
const product: CourseProducts['items'][number] = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Весь курс на месяц',
  priceKopecks: 99000,
  durationDays: 30,
  course: null,
  module: null,
  moduleId: null,
  unit: null,
  unitKey: null,
}

it.each([
  [
    'Уровни A1, A2 · 4 урока',
    english,
    ['Начало · 2 урока', 'Разговорная практика · 1 урок', 'Прогулка по городу · 1 урок'],
  ],
  [
    'Модули «Основы», «Практика» · 2 урока',
    photo,
    ['Камера телефона · 1 урок', 'Съёмка на улице · 1 урок'],
  ],
])('состав доступа «%s»: подпись, срок и юниты', (scopeText, course, units) => {
  const last = course.units.at(-1)
  if (!last) throw new Error('Нет юнита')
  render(<IncludedMaterials course={course} product={product} unit={last} />)
  const scope = screen.getByRole('list', { name: 'Что входит' })
  expect(scope.textContent).toContain(scopeText)
  expect(scope.textContent).toContain(`Включая этот урок и весь юнит «${last.title}»`)
  expect(scope.textContent).toContain('Доступ на 30 дней')
  const details = screen.getByText('Юниты в доступе').closest('details')
  if (!details) throw new Error('Нет списка юнитов')
  for (const name of units) expect(within(details).getByText(name)).toBeTruthy()
})
