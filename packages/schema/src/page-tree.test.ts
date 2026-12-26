import { describe, expect, it } from 'vitest'
import { ExistingPageSlug, PageSegment, PageSlug } from './page'
import {
  isInsidePage,
  joinPageSlug,
  missingSection,
  pageAncestors,
  pageCrumbs,
  pageMoveLock,
  pageSegment,
  pageSlugParam,
  pageTrail,
  parentPageSlug,
  planPageMove,
  planPageRemoval,
  showsPageCrumbs,
} from './page-tree'

const page = (slug: string, title = slug) => ({ slug, title })
const pairs = (plan: ReturnType<typeof planPageMove>) =>
  plan.ok ? plan.moves.map(({ from, to }) => `${from} → ${to}`) : plan.reason

const site = [
  page('index', 'Главная'),
  page('404', 'Не найдено'),
  page('o-studii', 'О студии'),
  page('o-studii/vakansii', 'Вакансии'),
  page('o-studii/vakansii/plitka', 'Мастер по плитке'),
  page('o-studii-2', 'Похожий адрес'),
  page('uslugi', 'Услуги'),
  page('uslugi/remont', 'Ремонт'),
]

describe('адрес страницы — полный путь', () => {
  it.each(['o-studii/vakansii/plitka', 'a/b/c/d', `${'a'.repeat(64)}/b`])(
    'принимает %s',
    (slug) => {
      expect(PageSlug.safeParse(slug).success).toBe(true)
    },
  )

  it.each([
    ['/a', 'латиница'],
    ['a/', 'латиница'],
    ['a//b', 'латиница'],
    ['a/B', 'латиница'],
    ['a/b/c/d/e', 'Слишком глубоко'],
    [`a/${'b'.repeat(65)}`, 'длиннее 64'],
    ['a/index', 'служебной страницей'],
    ['404/a', 'служебной страницей'],
    ['api/a', 'служебной частью'],
    ['account/a', 'служебной частью'],
  ])('не принимает %s', (slug, message) => {
    expect(PageSlug.safeParse(slug).error?.issues[0]?.message).toContain(message)
  })

  it('весь путь — до 200 символов', () => {
    const part = 'a'.repeat(60)
    expect(PageSlug.safeParse(`${part}/${part}/${part}`).success).toBe(true)
    expect(PageSlug.safeParse(`${part}/${part}/${part}/${part}`).success).toBe(false)
  })

  it('зарезервированное слово запрещено только первой частью', () => {
    expect(PageSlug.safeParse('uslugi/account').success).toBe(true)
  })

  it('часть адреса — без косой черты; старые нестрогие адреса бывают и вложенными', () => {
    expect(PageSegment.safeParse('a/b').success).toBe(false)
    expect(ExistingPageSlug.safeParse('a-/--b').success).toBe(true)
    expect(ExistingPageSlug.safeParse('a/b/c/d/e').success).toBe(false)
    expect(ExistingPageSlug.safeParse('a//b').success).toBe(false)
  })
})

describe('раздел страницы', () => {
  it('разбирает и собирает адрес', () => {
    expect(parentPageSlug('a/b/c')).toBe('a/b')
    expect(parentPageSlug('a')).toBeNull()
    expect(pageSegment('a/b/c')).toBe('c')
    expect(joinPageSlug(null, 'c')).toBe('c')
    expect(joinPageSlug('a/b', 'c')).toBe('a/b/c')
    expect(pageAncestors('a/b/c')).toEqual(['a', 'a/b'])
    expect(pageAncestors('a')).toEqual([])
    expect(isInsidePage('a/b', 'a')).toBe(true)
    expect(isInsidePage('a-b', 'a')).toBe(false)
    expect(pageSlugParam('a/b')).toBe('a%2Fb')
  })

  it('находит недостающий раздел; главная и 404 — не разделы', () => {
    const slugs = site.map(({ slug }) => slug)
    expect(missingSection('o-studii/komanda', slugs)).toBeUndefined()
    expect(missingSection('novaya', slugs)).toBeUndefined()
    expect(missingSection('net/komanda', slugs)).toBe('net')
    expect(missingSection('index/komanda', slugs)).toBe('index')
  })
})

describe('план переноса', () => {
  it('переносит страницу со всеми вложенными, похожий адрес не задевает', () => {
    expect(pairs(planPageMove(site, 'o-studii', { parent: 'uslugi', segment: 'studiya' }))).toEqual(
      [
        'o-studii → uslugi/studiya',
        'o-studii/vakansii → uslugi/studiya/vakansii',
        'o-studii/vakansii/plitka → uslugi/studiya/vakansii/plitka',
      ],
    )
  })

  it('на верхний уровень и на тот же адрес', () => {
    const up = planPageMove(site, 'o-studii/vakansii', { parent: null, segment: 'vakansii' })
    expect(pairs(up)).toEqual([
      'o-studii/vakansii → vakansii',
      'o-studii/vakansii/plitka → vakansii/plitka',
    ])
    const same = planPageMove(site, 'uslugi/remont', { parent: 'uslugi', segment: 'remont' })
    expect(pairs(same)).toEqual([])
  })

  it.each([
    ['внутрь себя', 'o-studii', 'o-studii', 'a', 'invalid'],
    ['внутрь своих вложенных', 'o-studii', 'o-studii/vakansii', 'a', 'invalid'],
    ['в главную', 'uslugi', 'index', 'a', 'invalid'],
    ['в раздел, которого нет', 'uslugi', 'net', 'a', 'invalid'],
    ['на служебный адрес', 'uslugi', null, 'api', 'invalid'],
    ['на адрес главной', 'uslugi', null, 'index', 'invalid'],
    ['на занятый адрес', 'uslugi', null, 'o-studii', 'taken'],
    ['главную', 'index', null, 'main', 'invalid'],
    ['страницу 404', '404', null, 'net', 'invalid'],
    ['страницу, которой нет', 'net', null, 'a', 'missing'],
  ])('не переносит %s', (_, slug, parent, segment, reason) => {
    expect(pairs(planPageMove(site, slug, { parent, segment }))).toBe(reason)
  })

  it('глубину и длину проверяет и у вложенных', () => {
    const deep = [...site, page('uslugi/remont/vanna', 'Ванна')]
    const plan = planPageMove(deep, 'o-studii', { parent: 'uslugi/remont', segment: 'a' })
    expect(plan).toMatchObject({ ok: false, reason: 'invalid', field: 'segment' })
    expect(plan.ok ? '' : plan.message).toContain('Мастер по плитке')
    const long = [
      page('a'),
      page(`a/${'b'.repeat(64)}`),
      page(`a/${'b'.repeat(64)}/${'c'.repeat(64)}`),
    ]
    expect(pairs(planPageMove(long, 'a', { parent: null, segment: 'd'.repeat(64) }))).toEqual(
      expect.arrayContaining([expect.stringContaining('ddd')]),
    )
    const longer = [...long, page('z'), page(`z/${'z'.repeat(64)}`)]
    expect(
      pairs(planPageMove(longer, 'a', { parent: `z/${'z'.repeat(64)}`, segment: 'd'.repeat(64) })),
    ).toBe('invalid')
  })
})

describe('план удаления раздела', () => {
  it('вложенные поднимаются на уровень выше', () => {
    expect(pairs(planPageRemoval(site, 'o-studii/vakansii'))).toEqual([
      'o-studii/vakansii/plitka → o-studii/plitka',
    ])
    expect(pairs(planPageRemoval(site, 'o-studii'))).toEqual([
      'o-studii/vakansii → vakansii',
      'o-studii/vakansii/plitka → vakansii/plitka',
    ])
    expect(pairs(planPageRemoval(site, 'o-studii-2'))).toEqual([])
  })

  it('адрес самого раздела освобождается, адрес переезжающего соседа — тоже', () => {
    const same = [page('a'), page('a/a'), page('a/a/c'), page('a/c')]
    expect(pairs(planPageRemoval(same, 'a'))).toEqual(['a/a → a', 'a/c → c', 'a/a/c → a/c'])
  })

  it('занятый или служебный адрес — отказ с названием страницы', () => {
    const plan = planPageRemoval([...site, page('vakansii', 'Старые вакансии')], 'o-studii')
    expect(plan).toMatchObject({ ok: false, reason: 'taken', address: 'vakansii' })
    expect(plan.ok ? '' : plan.message).toContain('Старые вакансии')
    // Человек удаляет раздел, а адрес нужен вложенной: отказ называет её, даже если она одна
    const single = [page('detali', 'Наверху'), page('gruppa'), page('gruppa/detali', 'Внутри')]
    const refused = planPageRemoval(single, 'gruppa')
    expect(refused.ok ? '' : refused.message).toBe(
      'Адрес /detali/ занят страницей «Наверху»: на него перешла бы страница «Внутри». Поменяйте один из адресов',
    )
    expect(pairs(planPageRemoval([page('a'), page('a/account')], 'a'))).toBe('invalid')
  })
})

it('страницы документов: согласие стоит на месте, политика — пока не выбрана в настройках', () => {
  expect(pageMoveLock('privacy', '')).toContain('Cookie и согласие')
  expect(pageMoveLock('privacy', 'privacy')).toBeUndefined()
  expect(pageMoveLock('consent', 'privacy')).toContain('согласие')
  expect(pageMoveLock('o-studii', '')).toBeUndefined()
})

describe('хлебные крошки', () => {
  const sections = [page('o-studii', 'О студии'), page('o-studii/vakansii', 'Вакансии')]
  const nested = { ...page('o-studii/vakansii/plitka', 'Плиточник'), content: {} }
  const labels = (trail: readonly { label: string }[]) => trail.map(({ label }) => label)

  it('главная, разделы сверху вниз и сама страница', () => {
    expect(pageCrumbs(nested, sections)).toEqual([
      { label: 'Главная', href: '/', current: false },
      { label: 'О студии', href: '/o-studii/', current: false },
      { label: 'Вакансии', href: '/o-studii/vakansii/', current: false },
      { label: 'Плиточник', href: '/o-studii/vakansii/plitka/', current: true },
    ])
    expect(labels(pageCrumbs(nested, sections, ' Начало '))[0]).toBe('Начало')
  })

  it('неопубликованный раздел пропущен, пустой заголовок заменён частью адреса', () => {
    expect(labels(pageCrumbs(nested, sections.slice(1)))).toEqual([
      'Главная',
      'Вакансии',
      'Плиточник',
    ])
    expect(labels(pageCrumbs(nested, [page('o-studii', ' ')]))).toEqual([
      'Главная',
      'o-studii',
      'Плиточник',
    ])
  })

  it('у страницы верхнего уровня и у окна видимых крошек нет, путь для поиска есть', () => {
    const top = { ...page('o-studii', 'О студии'), content: {} }
    expect(showsPageCrumbs(top)).toBe(false)
    expect(pageCrumbs(top, sections)).toEqual([])
    expect(pageCrumbs({ ...nested, content: { window: { title: '' } } }, sections)).toEqual([])
    expect(labels(pageTrail(top, sections))).toEqual(['Главная', 'О студии'])
  })

  it('страница верхнего уровня, которая начинается со списка записей, — раздел: крошки видны', () => {
    const list = { type: 'record-list' }
    const works = (slug: string, blocks: { type: string; hidden?: boolean }[]) => ({
      ...page(slug, 'Портфолио'),
      content: { blocks },
    })
    expect(labels(pageCrumbs(works('portfolio', [list]), []))).toEqual(['Главная', 'Портфолио'])
    expect(showsPageCrumbs(works('portfolio', [{ type: 'hero', hidden: true }, list]))).toBe(true)
    expect(showsPageCrumbs(works('portfolio', [{ type: 'hero' }, list]))).toBe(false)
    expect(showsPageCrumbs(works('portfolio', [{ ...list, hidden: true }]))).toBe(false)
    expect(showsPageCrumbs(works('index', [list]))).toBe(false)
  })
})
