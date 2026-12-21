import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LearnCourseOutline } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { moduleResults, unitsByModule } from './progress'

const course = LearnCourseOutline.parse({
  slug: 'mixed',
  title: 'Смешанный курс',
  description: '',
  hasPlacement: false,
  hasVocabulary: false,
  modules: [{ id: 'one', title: 'Основы', description: '' }],
  units: [
    {
      id: 'a',
      title: 'А',
      description: '',
      moduleId: 'one',
      access: 'free',
      lessons: [{ id: 'l1', title: 'Урок', access: 'free' }],
    },
    {
      id: 'b',
      title: 'Б',
      description: '',
      access: 'free',
      lessons: [{ id: 'l2', title: 'Урок', access: 'free' }],
    },
    {
      id: 'c',
      title: 'В',
      description: '',
      moduleId: 'one',
      access: 'free',
      lessons: [{ id: 'l3', title: 'Урок', access: 'free' }],
    },
  ],
})

describe('юниты по модулям', () => {
  it('держит порядок юнитов и отдельную группу без модуля', () => {
    const groups = unitsByModule(course.units)
    expect(groups.get('one')?.map(({ id }) => id)).toEqual(['a', 'c'])
    expect(groups.get(undefined)?.map(({ id }) => id)).toEqual(['b'])
  })

  it('итоги модулей считают юниты без модуля «Программой курса»', () => {
    const results = moduleResults(course, { lessons: {}, certificates: {}, placement: null })
    expect(results.map(({ title, total }) => [title, total])).toEqual([
      ['Основы', 2],
      ['Программа курса', 1],
    ])
  })

  // Map.groupBy есть только с Safari 17.4: программа курса и главная кабинета падали бы на
  // айфонах с iOS 15–17.3. Группировка — через unitsByModule
  it('кабинет не группирует через Map.groupBy и Object.groupBy', () => {
    const dir = import.meta.dirname
    const offenders = readdirSync(dir)
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
      .filter((file) => /\b(Map|Object)\.groupBy\(/.test(readFileSync(join(dir, file), 'utf8')))
    expect(offenders).toEqual([])
  })
})
