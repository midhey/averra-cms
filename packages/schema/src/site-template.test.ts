import { describe, expect, it } from 'vitest'
import { readSiteScript } from './site-script'
import { newSiteSettings } from './site-settings'
import { SiteTemplate, TemplateSettings } from './site-template'
import { defaultTheme } from './theme'

const recordId = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const page = (slug: string) => ({ slug, title: slug, content: { blocks: [] }, published: true })
const settings = Object.fromEntries(
  Object.entries(newSiteSettings).filter(([key]) => key in TemplateSettings.shape),
)
const file = {
  format: 'averra-site-template',
  formatVersion: 1,
  averraVersion: '0.21.0',
  site: {
    name: 'Студия',
    theme: defaultTheme,
    header: null,
    footer: null,
    script: readSiteScript(null),
    settings,
  },
  pages: [page('index'), page('uslugi')],
  customBlocks: [],
  mailTemplates: [],
  media: [],
}
const type = {
  key: 'uslugi',
  title: 'Услуги',
  accusative: 'услугу',
  section: 'uslugi',
  ownPages: true,
  fields: [],
  template: { title: 'Услуги', content: { blocks: [] }, published: false },
  records: [
    { id: recordId, slug: 'remont', title: 'Ремонт', content: { values: {} }, published: true },
  ],
}
const paths = (value: unknown) =>
  (SiteTemplate.safeParse(value).error?.issues ?? []).map((issue) => issue.path.join('.'))

describe('шаблон сайта с типами записей', () => {
  it('прежний файл без типов читается, новый — с типами', () => {
    expect(paths(file)).toEqual([])
    expect(SiteTemplate.parse(file).recordTypes).toBeUndefined()
    expect(paths({ ...file, recordTypes: [type] })).toEqual([])
  })

  it('раздел есть в файле, ключи и адреса не повторяются — и со страницами тоже', () => {
    expect(paths({ ...file, recordTypes: [{ ...type, section: 'gone' }] })).toEqual([
      'recordTypes.0.section',
    ])
    expect(paths({ ...file, recordTypes: [type, type] })).toContain('recordTypes')
    const pages = [...file.pages, page('uslugi/remont')]
    expect(paths({ ...file, pages, recordTypes: [type] })).toEqual(['recordTypes'])
  })
})
