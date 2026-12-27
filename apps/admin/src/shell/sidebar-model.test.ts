import { describe, expect, it } from 'vitest'
import {
  devSections,
  roleName,
  sectionAt,
  seesInstallation,
  siteSectionGroups,
  siteSections,
} from './sidebar-model'

const ids = (site: Parameters<typeof siteSections>[0]) => siteSections(site).map(({ id }) => id)

describe('разделы сайта в панели', () => {
  it('показывает курсы редактору только при включённом Learn', () => {
    const site = { access: 'editor' as const, newLeads: null }
    expect(ids({ ...site, learnEnabled: true })).toContain('courses')
    expect(ids({ ...site, learnEnabled: true })).not.toContain('learn-overview')
    expect(ids({ ...site, learnEnabled: true })).not.toContain('learn-achievements')
    expect(ids({ ...site, learnEnabled: true })).not.toContain('learn-audio')
    expect(ids({ ...site, learnEnabled: true })).not.toContain('students')
    expect(ids(site)).not.toContain('courses')
  })

  it('сначала содержимое, потом вид и настройки; тема — только владельцу, инструментов разработчика среди разделов нет', () => {
    expect(ids({ access: 'owner', newLeads: 3 })).toEqual([
      'overview',
      'pages',
      'media',
      'leads',
      'cabinet',
      'theme',
      'header',
      'seo',
      'notifications',
      'settings',
    ])
    expect(ids({ access: 'client', newLeads: 0 })).toEqual([
      'overview',
      'pages',
      'media',
      'leads',
      'cabinet',
      'header',
      'seo',
      'notifications',
      'settings',
    ])
    expect(
      siteSections({ access: 'client', newLeads: 0 }).find(({ id }) => id === 'leads'),
    ).toEqual({ id: 'leads', label: 'Заявки', icon: 'leads', badge: 0 })
  })

  it('редактору — страницы и медиатека: ни заявок, ни темы, ни шапки, ни SEO', () => {
    expect(ids({ access: 'editor', newLeads: null })).toEqual([
      'overview',
      'pages',
      'media',
      'settings',
    ])
  })

  it('типы записей — под «Страницами», в своём порядке и с адресом списка', () => {
    const recordTypes = [
      { key: 'uslugi', title: 'Услуги' },
      { key: 'portfolio', title: 'Портфолио' },
    ]
    for (const access of ['owner', 'client', 'editor'] as const) {
      expect(ids({ access, newLeads: 0, recordTypes }).slice(0, 5)).toEqual([
        'overview',
        'pages',
        'records:uslugi',
        'records:portfolio',
        'media',
      ])
    }
    const site = { access: 'owner' as const, newLeads: 0, recordTypes }
    expect(siteSections(site)[2]).toEqual({
      id: 'records:uslugi',
      label: 'Услуги',
      icon: 'records',
      recordType: 'uslugi',
    })
    const [content] = siteSectionGroups(site)
    expect(content?.sections.map(({ label }) => label)).toContain('Портфолио')
  })

  it('если API не отдал число заявок, пункта нет и у владельца', () => {
    expect(ids({ access: 'owner', newLeads: null })).not.toContain('leads')
  })
})

describe('группы разделов', () => {
  const titles = (site: Parameters<typeof siteSectionGroups>[0]) =>
    siteSectionGroups(site).map((group) => [group.title, group.sections.map(({ id }) => id)])

  it('владельцу — контент, оформление и настройки по порядку', () => {
    expect(titles({ access: 'owner', newLeads: 1 })).toEqual([
      ['Контент', ['overview', 'pages', 'media', 'leads', 'cabinet']],
      ['Оформление', ['theme', 'header']],
      ['Настройки', ['seo', 'notifications', 'settings']],
    ])
  })

  it('редактору пустой группы «Оформление» нет', () => {
    expect(titles({ access: 'editor', newLeads: null })).toEqual([
      ['Контент', ['overview', 'pages', 'media']],
      ['Настройки', ['settings']],
    ])
  })

  it('владелец и администратор видят обзор первым в группе обучения', () => {
    for (const access of ['owner', 'client'] as const) {
      expect(titles({ access, newLeads: 0, learnEnabled: true, studentCount: 0 })).toContainEqual([
        'Обучение',
        [
          'learn-overview',
          'courses',
          'learn-audio',
          'learn-achievements',
          'students',
          'products',
          'sales',
        ],
      ])
    }
  })
})

describe('«Разработка» в панели', () => {
  const devIds = (...args: Parameters<typeof devSections>) =>
    devSections(...args).map(({ id }) => id)

  it('владельцу сайта и установки — типы записей, свои блоки, скрипт сайта и доступ для ИИ', () => {
    expect(devIds({ access: 'owner' }, 'owner')).toEqual([
      'record-types',
      'blocks',
      'script',
      'tokens',
    ])
  })

  it('администратору сайта и редактору — ничего: группы нет', () => {
    expect(devIds({ access: 'client' }, 'member')).toEqual([])
    expect(devIds({ access: 'editor' }, 'member')).toEqual([])
  })

  it('сайт не загрузился — у владельца установки остаётся доступ для ИИ', () => {
    expect(devIds(undefined, 'owner')).toEqual(['tokens'])
  })
})

describe('установка и роль', () => {
  it('почта и состояние — только владельцу', () => {
    expect(seesInstallation('owner')).toBe(true)
    expect(seesInstallation('member')).toBe(false)
  })

  it('подпись роли', () => {
    expect(roleName('owner', 'owner')).toBe('Владелец')
    expect(roleName('owner')).toBe('Владелец')
    expect(roleName('member', 'editor')).toBe('Редактор')
    expect(roleName('member', 'client')).toBe('Администратор сайта')
    expect(roleName('member')).toBe('Участник')
  })
})

describe('sectionAt', () => {
  const links = {
    overview: { to: '/', exact: true },
    courses: { to: '/courses', exact: false },
  }
  const sections = [{ id: 'overview' }, { id: 'courses' }] as const

  it('вложенный адрес — раздел, похожее начало и чужой адрес — нет', () => {
    expect(sectionAt('/', sections, links)).toBe('overview')
    expect(sectionAt('/courses/', sections, links)).toBe('courses')
    expect(sectionAt('/courses/1/lessons', sections, links)).toBe('courses')
    expect(sectionAt('/courses-old', sections, links)).toBeUndefined()
    expect(sectionAt('/profile', sections, links)).toBeUndefined()
  })
})
