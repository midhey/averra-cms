import { LearnCourseOutline, type LearnLanding, PageContent } from '@averra/schema'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Page } from '../Page'

const course = LearnCourseOutline.parse({
  slug: 'english',
  title: 'Английский',
  description: '',
  hasPlacement: true,
  modules: [
    { id: 'a1', title: 'Уровень A1', description: '' },
    { id: 'a2', title: 'Уровень A2', description: '' },
  ],
  units: [
    {
      id: 'a1-first',
      title: 'Знакомство',
      description: '',
      moduleId: 'a1',
      access: 'locked',
      lessons: [
        { id: 'locked', title: 'Личные местоимения', access: 'locked' },
        { id: 'first', title: 'Первые слова', access: 'free' },
      ],
    },
    {
      id: 'a2-first',
      title: 'Разговор',
      description: '',
      moduleId: 'a2',
      access: 'free',
      lessons: [{ id: 'second', title: 'Диалог', access: 'free' }],
    },
  ],
})
const content = PageContent.parse({
  blocks: [
    { id: 'programme', type: 'course-programme', props: { courseSlug: 'english' } },
    {
      id: 'test',
      type: 'level-test',
      props: { courseSlug: 'english', text: 'Определите уровень' },
    },
  ],
})
const appUrl = 'https://learn.example.test/'
const render = (learn?: LearnLanding | null) =>
  renderToStaticMarkup(<Page content={content} learn={learn} />)

it('программа и приглашение работают обычными ссылками и раскрывающимся списком без скрипта', () => {
  const html = render({ appUrl, courses: [course] })
  expect(html).toContain('<h2>Программа курса</h2>')
  // Модули — мастер Accordion: свой значок вместо треугольника браузера, первый открыт
  expect(html).toMatch(
    /<details class="[^"]+" open=""><summary class="[^"]+">Уровень A1<span[^>]*aria-hidden="true"><\/span><\/summary>/,
  )
  expect(html).toMatch(/<details class="[^"]+"><summary class="[^"]+">Уровень A2<span/)
  expect(html).toContain('<h3>Знакомство</h3>')
  // Замок — SVG цветом темы, не эмодзи; диктору — только слово
  expect(html).toMatch(/Личные местоимения.*<svg[^>]*aria-hidden="true"[^>]*>.*<\/svg> Закрыт/)
  expect(html).not.toContain('🔒')
  expect(html).not.toContain('/lessons/locked')
  expect(html).toMatch(
    /href="https:\/\/learn\.example\.test\/courses\/english\/lessons\/first"[^>]*>Начать бесплатно<\/a>/,
  )
  expect(html.match(/href="https:\/\/learn\.example\.test\/courses\/english\/test"/g)).toHaveLength(
    2,
  )
  expect(html).toContain('Определите уровень')
  expect(html).not.toMatch(/<script|onclick=/i)
})

it('скрывает оба блока при выключенном модуле и снятом курсе', () => {
  for (const learn of [null, { appUrl, courses: [] }]) {
    const html = render(learn)
    expect(html).not.toContain('<section')
    expect(html).not.toContain(appUrl)
  }
})

it('скрывает приглашение и ссылки на недоступный тест и открытый урок', () => {
  const html = render({ appUrl, courses: [{ ...course, hasPlacement: false, units: [] }] })
  expect(html).toContain('Программа курса')
  expect(html).not.toContain('Начать бесплатно')
  expect(html).not.toContain('Пройти тест уровня')
  expect(html).not.toContain('Определите уровень')
})
