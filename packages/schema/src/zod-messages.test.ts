import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { features, hero } from './blocks'
import { PageTitle } from './page'
import { setupZodMessages } from './zod-messages'

setupZodMessages()

const messages = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message)

describe('сообщения об ошибках', () => {
  it('говорят по-человечески про пустые и слишком длинные поля', () => {
    expect(messages(hero.props.safeParse({ title: '' }))).toEqual(['Поле не может быть пустым'])
    expect(messages(hero.props.safeParse({ title: 'а'.repeat(121) }))).toEqual([
      'Не больше 120 символов',
    ])
  })

  it('одинаковы для заголовка страницы и полей блоков: пробелы — тоже пусто', () => {
    expect(messages(PageTitle.safeParse('   '))).toEqual(['Поле не может быть пустым'])
    expect(messages(PageTitle.safeParse('а'.repeat(121)))).toEqual(['Не больше 120 символов'])
  })

  it('объясняют ограничения списков', () => {
    expect(messages(features.props.safeParse({ items: [] }))).toEqual(['Минимум элементов: 1'])
  })

  it('число, набранное с пробелом или буквой, и нецелое в целом поле', () => {
    expect(messages(z.number().safeParse('1 500'))).toEqual([
      'Нужно число: только цифры, без пробелов и букв',
    ])
    expect(messages(z.int().safeParse('12 м'))).toEqual([
      'Нужно число: только цифры, без пробелов и букв',
    ])
    expect(messages(z.int().safeParse(12.5))).toEqual(['Нужно целое число'])
  })

  it('обязательный текст, которого ещё нет, — тоже пустое поле', () => {
    expect(messages(z.object({ href: z.string() }).safeParse({}))).toEqual([
      'Поле не может быть пустым',
    ])
  })
})
