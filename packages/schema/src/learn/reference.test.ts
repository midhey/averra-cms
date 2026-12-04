import { expect, it } from 'vitest'
import { LearnReferenceArticle } from './reference'

const article = {
  slug: 'aperture',
  title: 'Диафрагма',
  description: 'Как диафрагма влияет на снимок.',
  level: 'Начальный',
  intro: 'Диафрагма регулирует поток света.',
  sections: [
    {
      heading: 'Размер отверстия',
      text: 'Чем меньше число f, тем шире отверстие.',
      formula: ['f/2'],
      examples: [['f/2', 'Открытая диафрагма']],
    },
  ],
  mistakes: [
    {
      wrong: 'f/8 шире f/2',
      right: 'f/2 шире f/8',
      note: 'Меньшее число означает большее отверстие.',
    },
  ],
  quiz: [
    {
      prompt: 'Какое отверстие шире?',
      options: ['f/2', 'f/8'],
      answer: 0,
      explanation: 'Число f/2 меньше.',
    },
  ],
}

it('сохраняет поля статьи и произвольное название уровня', () => {
  expect(LearnReferenceArticle.parse(article)).toEqual({ ...article, related: [] })
  expect(LearnReferenceArticle.parse({ ...article, related: ['shutter-speed'] }).related).toEqual([
    'shutter-speed',
  ])
})

it('проверяет ключи, уникальность связанных тем и правильный вариант тренажёра', () => {
  for (const invalid of [
    { slug: '../aperture' },
    { related: ['shutter speed'] },
    { related: ['shutter', 'shutter'] },
    { description: 'а'.repeat(171) },
    { quiz: [{ ...article.quiz[0], answer: 2 }] },
    { quiz: [{ ...article.quiz[0], answer: -1 }] },
  ]) {
    expect(LearnReferenceArticle.safeParse({ ...article, ...invalid }).success).toBe(false)
  }
})
