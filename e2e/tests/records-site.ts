import { pageSlugParam } from '@averra/schema'
import { expect, sites } from './fixtures'

// Сайт с записями для e2e: типы «Услуги» и «Портфолио», их страницы разделов и шаблоны

export const savePage = async (siteId: string, slug: string, title: string, blocks?: unknown[]) => {
  const page = sites[':siteId'].pages[':slug']
  const param = { siteId, slug: pageSlugParam(slug) }
  if (blocks) {
    const saved = await page.$put({ param, json: { title, content: { blocks: blocks as never } } })
    expect(saved.status, `страница ${slug}`).toBe(200)
  }
  const published = await page.publish.$post({ param, json: {} })
  expect(published.status, `публикация ${slug}`).toBe(200)
}

/** Запись сразу на сайте; возвращает id */
export async function addRecord(
  siteId: string,
  key: string,
  slug: string,
  title: string,
  values: Record<string, unknown> = {},
) {
  const created = await sites[':siteId']['record-types'][':key'].records.$post({
    param: { siteId, key },
    json: { slug, title, content: { values } },
  })
  if (created.status !== 201) throw new Error(`Запись ${slug}: ${await created.text()}`)
  const { id } = await created.json()
  const published = await sites[':siteId'].records[':id'].publish.$post({
    param: { siteId, id },
    json: {},
  })
  expect(published.status, `публикация записи ${slug}`).toBe(200)
  return id
}

/**
 * «Услуги» и «Портфолио» из готовых наборов, связанные в обе стороны, как в утверждённом макете:
 * на странице услуги — её работы со ссылкой на всё портфолио
 */
export async function addServicesAndPortfolio(siteId: string) {
  const types = sites[':siteId']['record-types']
  for (const preset of ['services', 'portfolio'] as const) {
    const created = await types.$post({ param: { siteId }, json: { preset, createSection: true } })
    expect(created.status, `тип ${preset}`).toBe(201)
  }
  const param = { siteId, key: 'uslugi' }
  const services = await types[':key'].$get({ param })
  if (services.status !== 200) throw new Error(`Тип «Услуги»: ${services.status}`)
  const { title, accusative, section, ownPages, fields } = await services.json()
  const works = {
    type: 'relation' as const,
    name: 'works',
    label: 'Работы из портфолио',
    recordType: 'portfolio',
  }
  const saved = await types[':key'].$put({
    param,
    json: {
      title,
      accusative,
      section: section?.slug ?? null,
      ownPages,
      fields: [...fields, works],
    },
  })
  expect(saved.status, 'поле «Работы из портфолио»').toBe(200)
  await savePage(siteId, 'uslugi', 'Услуги')
  await savePage(siteId, 'portfolio', 'Портфолио')
  await savePage(siteId, '-portfolio', 'Портфолио')
  await savePage(siteId, '-uslugi', 'Услуги', [
    {
      id: 'record',
      type: 'record-hero',
      props: { button: { label: 'Оставить заявку', href: '#zayavka' } },
    },
    {
      id: 'fields',
      type: 'record-fields',
      props: { items: [{ field: 'included' }, { field: 'description' }] },
    },
    {
      id: 'works',
      type: 'record-list',
      props: {
        title: 'Примеры таких работ',
        source: 'relation',
        relation: 'works',
        button: 'Всё портфолио',
        hiddenFields: ['service'],
      },
    },
  ])
}
