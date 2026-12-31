import {
  type MediaMap,
  PageContent,
  PORTFOLIO_TYPE_KEY,
  recordIndex,
  recordPage,
  recordPresetFields,
  recordSectionContent,
  recordTemplateContent,
  SERVICES_TYPE_KEY,
  type SiteRecord,
} from '@averra/schema'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Page } from '../Page'
import { filterCss } from './filter-css'

// Блоки записей на готовых типах «Услуги» и «Портфолио»: список, начало страницы, поля

const photoId = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const goneId = '4a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const media: MediaMap = {
  [photoId]: {
    width: 1600,
    height: 1200,
    variants: [
      { format: 'jpeg', width: 1600, height: 1200, url: `/media/${photoId}/1600.jpeg` },
      { format: 'webp', width: 1600, height: 1200, url: `/media/${photoId}/1600.webp` },
    ],
  },
}
const photo = { mediaId: photoId, alt: 'Кухня после ремонта' }

const both = new Set([SERVICES_TYPE_KEY, PORTFOLIO_TYPE_KEY])
const services = {
  key: SERVICES_TYPE_KEY,
  title: 'Услуги',
  fields: recordPresetFields('services', both),
}
const portfolio = {
  key: PORTFOLIO_TYPE_KEY,
  title: 'Портфолио',
  fields: recordPresetFields('portfolio', both),
}
const record = (type: string, id: string, title: string, values = {}): SiteRecord => ({
  id,
  type,
  title,
  slug: `${type}/${id}`,
  values,
  publishedAt: '2026-12-01T10:00:00.000Z',
})
const siteType = (type: typeof services) => ({
  ...type,
  section: { slug: type.key, title: type.title },
  template: {
    content: recordTemplateContent(type),
    publishedAt: '2026-12-01T10:00:00.000Z',
    hiddenBlockIds: [],
  },
})
const index = recordIndex({
  types: [siteType(services), siteType(portfolio)],
  records: [
    record('uslugi', 'remont', 'Ремонт квартир', {
      photo,
      price: 'от 9 000 ₽/м²',
      short: 'Берём на себя всё.',
      included: [{ text: 'Замер' }, { text: 'Закупка' }],
      description: 'Первый абзац.\n\nВторой абзац.',
      works: ['flat', 'studio'],
    }),
    record('uslugi', 'dizayn', 'Дизайн-проект'),
    record('portfolio', 'flat', 'Квартира', {
      photos: [{ image: photo }, { image: { mediaId: goneId, alt: 'Удалена' } }],
      service: ['remont'],
      year: '2026',
    }),
    record('portfolio', 'studio', 'Студия', { service: ['remont'], year: '2025' }),
    record('portfolio', 'project', 'Проект', { service: ['dizayn'] }),
  ],
})
const of = (id: string) => index.byId.get(id) as SiteRecord

const render = (blocks: unknown[], extra: Partial<Parameters<typeof Page>[0]> = {}) =>
  renderToStaticMarkup(
    <Page content={PageContent.parse({ blocks })} media={media} records={index} {...extra} />,
  )
const list = (props: unknown, id = 'list') => ({ id, type: 'record-list', props })
const hero = { id: 'hero', type: 'hero', props: { title: 'Главный' } }
const pageOf = (id: string) => {
  const page = recordPage(of(id), index)
  if (!page) throw new Error(`Нет страницы ${id}`)
  return renderToStaticMarkup(
    <Page content={page.content} media={media} records={index} record={page.record} />,
  )
}
const count = (html: string, part: string | RegExp) => html.split(part).length - 1

describe('«Список записей»', () => {
  it('карточка — ссылка на запись: фото, название, текст, цена; фото нет — плашка', () => {
    const html = render([hero, list({ title: 'Услуги', recordType: 'uslugi' })])
    expect(html).toMatch(/<h2[^>]*>Услуги<\/h2>/)
    expect(html).toMatch(/<h3[^>]*><a [^>]*href="\/uslugi\/remont\/">Ремонт квартир<\/a><\/h3>/)
    expect(html).toContain('от 9 000 ₽/м²')
    expect(html).toContain('alt="Кухня после ремонта"')
    expect(count(html, 'aria-hidden="true"></span>')).toBe(1)
    expect(html).not.toContain('<script')
  })

  it('ни у одной записи нет фото — плашек нет вовсе', () => {
    const only = recordIndex({ types: [siteType(services)], records: [of('dizayn')] })
    const html = render([list({ recordType: 'uslugi' })], { records: only })
    expect(html).toContain('Дизайн-проект')
    expect(html).not.toContain('aria-hidden')
  })

  it('кнопка под списком ведёт в раздел', () => {
    const html = render([hero, list({ recordType: 'uslugi', button: 'Все услуги' })])
    expect(html).toMatch(/<a href="\/uslugi\/"[^>]*data-appearance="outline">Все услуги<\/a>/)
  })

  it('страница раздела: заголовок списка — h1, названия карточек — h2', () => {
    const { blocks } = recordSectionContent(portfolio)
    const html = render(blocks)
    expect(html).toMatch(/<h1[^>]*>Портфолио<\/h1>/)
    expect(html).toMatch(/<h2[^>]*><a [^>]*href="\/portfolio\/flat\/"/)
    // Записей ещё нет — заголовок страницы остаётся, списка нет
    const empty = recordIndex({ types: [siteType(portfolio)], records: [] })
    const bare = render(blocks, { records: empty })
    expect(bare).toMatch(/<h1[^>]*>Портфолио<\/h1>/)
    expect(bare).not.toContain('<ul')
  })

  it('показать нечего: на сайте — ничего, в предпросмотре — причина', () => {
    const blocks = [hero, list({ recordType: 'gone', title: 'Нет такого' })]
    expect(render(blocks)).not.toContain('id="list"')
    expect(render(blocks, { preview: true })).toContain('Записей пока нет')
    expect(render([hero, list({})], { preview: true })).toContain('выберите, что показать')
    expect(render(blocks, { records: undefined })).not.toContain('id="list"')
  })
})

describe('фильтр списка', () => {
  const html = render([hero, list({ recordType: 'portfolio', filter: true }, 'works')])

  it('радиокнопки с подписями; «все» выбрано; вид — обычный CSS, без скрипта', () => {
    expect(html).toMatch(/<fieldset[^>]*><legend[^>]*>Услуга<\/legend>/)
    expect(html).toMatch(/<input [^>]*name="works-filter"[^>]*checked=""[^>]*value="all"/)
    expect(html).toContain('>Все работы</span>')
    expect(count(html, 'type="radio"')).toBe(3)
    expect(html).not.toContain('<script')
  })

  it('у карточки метки её вариантов, правило скрывает карточки без выбранной', () => {
    expect(count(html, 'data-record-filters="f0"')).toBe(2)
    expect(count(html, 'data-record-filters="f1"')).toBe(1)
    // Кавычек и угловых скобок в правиле нет: React их экранировал бы, и правило не сработало бы
    expect(html).toContain(`<style>${filterCss(2)}</style>`)
    expect(filterCss(2)).toBe(
      '[data-record-list]:has([value=f0]:checked) [data-record-filters]:not([data-record-filters~=f0]),' +
        '[data-record-list]:has([value=f1]:checked) [data-record-filters]:not([data-record-filters~=f1])' +
        '{display:none}',
    )
  })

  it('отбирать не по чему — фильтра нет', () => {
    const plain = render([hero, list({ recordType: 'uslugi', filter: true })])
    expect(plain).not.toContain('<fieldset')
    expect(plain).not.toContain('data-record-filters')
  })
})

describe('страница записи из шаблона', () => {
  const html = pageOf('remont')

  it('h1 — название, рядом текст, цена и фото; поля — с заголовками h2 по порядку', () => {
    expect(count(html, '<h1')).toBe(1)
    expect(html).toMatch(/<h1[^>]*>Ремонт квартир<\/h1>/)
    expect(html).toContain('Берём на себя всё.')
    const headings = [...html.matchAll(/<h2[^>]*>([^<]+)</g)].map((match) => match[1])
    expect(headings.slice(0, 2)).toEqual(['Что входит', 'Описание'])
    expect(html).toMatch(/<li[^>]*><svg[^>]*aria-hidden="true"[^>]*>.*?<span>Замер<\/span><\/li>/)
    expect(html).toMatch(/<p>Первый абзац\.<\/p><p>Второй абзац\.<\/p>/)
  })

  it('связанные работы — списком; пустая запись не оставляет ни заголовков, ни плашек', () => {
    expect(html).toContain('href="/portfolio/flat/"')
    expect(html).not.toContain('href="/portfolio/project/"')
    const empty = pageOf('dizayn')
    expect(empty).toMatch(/<h1[^>]*>Дизайн-проект<\/h1>/)
    expect(empty).not.toMatch(/<h2|<img|aria-hidden/)
  })

  it('фото из начала страницы ниже не повторяется, а галерея из нескольких — вся', () => {
    const blocks = [
      { id: 'top', type: 'record-hero', props: {} },
      { id: 'fields', type: 'record-fields', props: { items: [{ field: 'photos' }] } },
    ]
    // Второе фото удалено из медиатеки: остаётся одно, и оно уже показано
    const single = render(blocks, { record: of('flat') })
    expect(count(single, '<img')).toBe(1)
    expect(single).not.toContain('<h2')
    const decorative = {
      ...of('flat'),
      values: { photos: [{ image: { ...photo, decorative: true } }] },
    }
    const html = render(blocks, { record: decorative })
    expect(html).toContain('alt=""')
    expect(html).not.toContain(photo.alt)
    const two = { ...of('flat'), values: { photos: [{ image: photo }, { image: photo }] } }
    const shown = render(blocks, { record: two })
    expect(count(shown, '<img')).toBe(3)
    expect(shown).toContain('Фотографии')
    expect(shown).toContain(`href="/media/${photoId}/1600.jpeg"`)
    // Без начала страницы и единственное фото — в полях
    expect(count(render(blocks.slice(1), { record: of('flat') }), '<img')).toBe(1)
  })

  it('без записи блоки шаблона молчат на сайте и объясняют себя в предпросмотре', () => {
    const { blocks } = recordTemplateContent(services)
    expect(render(blocks)).not.toContain('<section')
    expect(render(blocks, { preview: true })).toContain('Здесь будут название, цена и фото записи')
  })
})
