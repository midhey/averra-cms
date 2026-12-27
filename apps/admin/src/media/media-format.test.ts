import { formatBytes, MAX_SVG_BYTES, svgTooLargeMessage } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import {
  deleteBlockedText,
  deleteQuestion,
  mediaFormats,
  mediaLabel,
  mediaMapOf,
  mediaSummary,
  mediaUseText,
  thumbnailUrl,
  tooLargeMessage,
} from './media-format'

const variant = (format: 'avif' | 'webp' | 'jpeg', width: number) => ({
  format,
  width,
  height: width / 2,
  size: width * 10,
  url: `/api/media/id/${width}.${format}`,
})

const jpegFile = { type: 'image/jpeg', name: 'photo.jpg' }

describe('вес файла', () => {
  it.each([
    [820, '820 Б'],
    [14 * 1024, '14 КБ'],
    [1536, '2 КБ'],
    [2.4 * 1024 * 1024, '2,4 МБ'],
    [10 * 1024 * 1024, '10 МБ'],
  ])('%i байт → %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected)
  })

  it('подпись под превью — размеры и вес, у SVG — ещё и формат', () => {
    expect(mediaSummary({ width: 1200, height: 800, size: 240 * 1024 })).toBe('1200 × 800 · 240 КБ')
    expect(mediaSummary({ width: 120, height: 40, size: 2048, mimeType: 'image/svg+xml' })).toBe(
      '120 × 40 · SVG · 2 КБ',
    )
  })
})

describe('превью', () => {
  it('самый маленький WebP, а не AVIF и не запасной JPEG', () => {
    const variants = [
      variant('avif', 480),
      variant('webp', 960),
      variant('webp', 480),
      variant('jpeg', 300),
    ]
    expect(thumbnailUrl(variants)).toBe('/api/media/id/480.webp')
  })

  it('без WebP — самый маленький из того, что есть; без вариантов — ничего', () => {
    expect(thumbnailUrl([variant('jpeg', 960), variant('jpeg', 480)])).toBe(
      '/api/media/id/480.jpeg',
    )
    expect(thumbnailUrl([])).toBeUndefined()
  })
})

describe('справочник для предпросмотра', () => {
  it('по id картинки — размеры и варианты без веса, как в снимке сайта', () => {
    const map = mediaMapOf([{ id: 'a', width: 960, height: 480, variants: [variant('webp', 960)] }])
    expect(map).toEqual({
      a: {
        width: 960,
        height: 480,
        variants: [{ format: 'webp', width: 960, height: 480, url: '/api/media/id/960.webp' }],
      },
    })
  })
})

it('вопрос перед удалением называет файл', () => {
  const photo = {
    originalName: 'image.jpg',
    width: 1600,
    height: 1000,
    createdAt: '2026-10-12T07:30:00.000Z',
  }
  const question = deleteQuestion(photo, 'Europe/Moscow')
  expect(question).toMatch(/^Удалить картинку «image\.jpg», 1600 × 1000, .*10:30 из медиатеки\?/)
  expect(question).toContain('Вернуть её не получится.')
  // Одинаковые имена файлов (iOS) различаются размерами и временем загрузки
  const other = { ...photo, width: 800, createdAt: '2026-10-12T08:00:00.000Z' }
  expect(mediaLabel(other, 'Europe/Moscow')).not.toBe(mediaLabel(photo, 'Europe/Moscow'))
})

describe('размер до отправки', () => {
  const limit = 10 * 1024 * 1024

  it('файл больше лимита — тот же текст, что у API, запрос не нужен', () => {
    expect(tooLargeMessage({ ...jpegFile, size: 18 * 1024 * 1024 }, limit)).toBe(
      'Файл больше 10 МБ. Уменьшите картинку и загрузите снова',
    )
  })

  it('SVG больше своего предела — отказ до отправки, даже если общий лимит больше', () => {
    const svg = { type: 'image/svg+xml', name: 'logo.svg' }
    expect(tooLargeMessage({ ...svg, size: MAX_SVG_BYTES + 1 }, limit)).toBe(svgTooLargeMessage())
    expect(
      tooLargeMessage({ type: '', name: 'LOGO.SVG', size: MAX_SVG_BYTES + 1 }, undefined),
    ).toBe(svgTooLargeMessage())
    expect(tooLargeMessage({ ...svg, size: MAX_SVG_BYTES }, limit)).toBeUndefined()
  })

  it('файл в пределах лимита или лимит ещё неизвестен — решает API', () => {
    expect(tooLargeMessage({ ...jpegFile, size: limit }, limit)).toBeUndefined()
    expect(tooLargeMessage({ ...jpegFile, size: 50 * 1024 * 1024 }, undefined)).toBeUndefined()
  })
})

describe('форматы под превью', () => {
  it('без повторов, современные первыми', () => {
    const variants = [
      { format: 'webp' as const },
      { format: 'avif' as const },
      { format: 'webp' as const },
      { format: 'jpeg' as const },
    ]
    expect(mediaFormats(variants)).toBe('AVIF, WebP, JPEG')
  })

  it('нет вариантов — пустая строка', () => {
    expect(mediaFormats([])).toBe('')
  })
})

describe('где стоит картинка', () => {
  it('слова для каждого места', () => {
    expect(mediaUseText({ kind: 'page', slug: 'index', title: 'Главная', state: 'both' })).toBe(
      'Страница «Главная» — черновик и сайт',
    )
    expect(mediaUseText({ kind: 'page', slug: 'a', title: 'А', state: 'draft' })).toBe(
      'Страница «А» — черновик',
    )
    expect(mediaUseText({ kind: 'page', slug: 'a', title: 'А', state: 'published' })).toBe(
      'Страница «А» — на сайте',
    )
    const record = { id: 'r', title: 'Ремонт', type: 'uslugi', typeTitle: 'Услуги' }
    expect(mediaUseText({ kind: 'record', ...record, state: 'both' })).toBe(
      'Услуги: «Ремонт» — черновик и сайт',
    )
    expect(deleteBlockedText([{ kind: 'record', ...record, state: 'published' }])).toBe(
      'Удалить нельзя: сначала уберите картинку из записей (и опубликуйте их)',
    )
    expect(mediaUseText({ kind: 'header' })).toBe('Шапка и подвал')
    expect(mediaUseText({ kind: 'seo', roles: ['иконка сайта', 'картинка для соцсетей'] })).toBe(
      'SEO: иконка сайта, картинка для соцсетей',
    )
    expect(mediaUseText({ kind: 'block', key: 'le-hero', title: 'Первый экран' })).toBe(
      'Свой блок «Первый экран»',
    )
    // Блок, который виден только владельцу: ни ключа, ни названия
    expect(mediaUseText({ kind: 'block', key: '', title: 'неопубликованный блок' })).toBe(
      'Свой неопубликованный блок',
    )
  })

  it('логотип кабинета и обложка курса названы и не дают удалить', () => {
    expect(mediaUseText({ kind: 'cabinet-logo' })).toBe('Логотип кабинета')
    expect(mediaUseText({ kind: 'course-cover' })).toBe('Обложка курса')
    expect(deleteBlockedText([{ kind: 'cabinet-logo' }, { kind: 'course-cover' }])).toBe(
      'Удалить нельзя: сначала уберите картинку из настроек кабинета и из обложки курса (и опубликуйте курс)',
    )
  })

  it('удалять можно только то, что нигде не стоит', () => {
    expect(deleteBlockedText([])).toBeUndefined()
    expect(deleteBlockedText([{ kind: 'header' }])).toBe(
      'Удалить нельзя: сначала уберите картинку из «Шапки и подвала»',
    )
  })

  it('причина удаления — по видам мест, публиковать просят только для страниц на сайте', () => {
    const page = (state: 'draft' | 'published' | 'both') => ({
      kind: 'page' as const,
      slug: 'a',
      title: 'A',
      state,
    })
    expect(deleteBlockedText([page('draft')])).toBe(
      'Удалить нельзя: сначала уберите картинку со страниц',
    )
    expect(
      deleteBlockedText([page('both'), { kind: 'seo', roles: ['карточка'] }, { kind: 'header' }]),
    ).toBe(
      'Удалить нельзя: сначала уберите картинку со страниц (и опубликуйте их), из «Шапки и подвала» и из настроек SEO',
    )
  })
})
