import {
  collectMediaRefs,
  customBlockKeysOf,
  footerMediaIds,
  headerMediaIds,
  landingCourseSlugs,
  learnLandingBlockAvailable,
  recordTemplateKey,
  themeMediaIds,
  visibleBlocks,
} from '@averra/schema'
import type { Db } from '../../db/client'
import { customBlocksRepo, draftOf } from '../custom-blocks/repo'
import { cssMediaIds } from '../custom-blocks/service'
import type { LearnForSite } from '../shared/learn-for-site'
import { mediaFilesForSite } from '../shared/media-library'
import { recordAt } from '../shared/record-addresses'
import { draftRecords, recordContents, recordKeysOf } from '../shared/site-records'
import { effectiveSiteUrl } from '../shared/site-url'
import { draftFooter } from '../shared/stored-footer'
import { draftHeader } from '../shared/stored-header'
import { readStoredSettings } from '../shared/stored-settings'
import { draftTheme } from '../shared/stored-theme'
import { sitesRepo } from '../sites/repo'

/**
 * Что открывают в предпросмотре: обычную страницу, запись по её адресу или шаблон записи по адресу
 * -<ключ типа>. У последних двух содержимое одно — черновик шаблона. record — какую запись показать
 * в шаблоне; не выбрана или удалена — первую в списке
 */
async function previewTarget(db: Db, siteId: string, slug: string, record: string | undefined) {
  const repo = sitesRepo(db)
  const page = await repo.findPage(siteId, slug)
  if (page) {
    return {
      page,
      typeKey: page.recordTypeId === null ? undefined : recordTemplateKey(slug),
      slug,
      title: page.title,
      record,
    }
  }
  const found = await recordAt(db, siteId, slug)
  const template = found?.ownPages ? await repo.findPage(siteId, found.templateSlug) : undefined
  return (
    found &&
    template && {
      page: template,
      typeKey: found.typeKey,
      slug,
      title: found.title,
      record: found.id,
    }
  )
}

/** Только содержимое сайта: без полных строк sites, пользователей, заявок и настроек интеграций. */
export async function draftSnapshot(
  db: Db,
  siteId: string,
  slug: string,
  siteUrl: string | undefined,
  learnForSite: LearnForSite,
  record?: string,
) {
  const repo = sitesRepo(db)
  const site = await repo.find(siteId)
  const found = await previewTarget(db, siteId, slug, record)
  if (!site || !found) return undefined
  const { draft } = found.page
  const content = { ...draft, blocks: visibleBlocks(draft.blocks) }
  const records = await draftRecords(db, siteId, [
    ...recordKeysOf(content.blocks),
    ...(found.typeKey === undefined ? [] : [found.typeKey]),
  ])
  const ofType = records.records.filter(({ type }) => type === found.typeKey)
  const current = ofType.find(({ id }) => id === found.record) ?? ofType[0]
  const header = draftHeader(site)
  const footer = draftFooter(site)
  const theme = draftTheme(site)
  const settings = readStoredSettings(site.settings)
  const keys = new Set([
    ...customBlockKeysOf(content),
    ...(header.custom ? [header.custom.key] : []),
    ...(footer.custom ? [footer.custom.key] : []),
  ])
  const definitions = (await customBlocksRepo(db).list(siteId)).flatMap((row) => {
    if (!keys.has(row.key)) return []
    const definition = draftOf(row)
    if (!definition) return []
    const { title, fields, template, css, placement } = definition
    return [{ key: row.key, title, fields, template, css, placement }]
  })
  const mediaIds = [
    ...collectMediaRefs(content).map((ref) => ref.mediaId),
    ...recordContents(records).mediaIds,
    ...headerMediaIds(header),
    ...footerMediaIds(footer),
    ...themeMediaIds(theme),
    ...definitions.flatMap((definition) => cssMediaIds(definition.css)),
  ]
  // Для меню нужны лишь адреса и видимые id блоков, а не содержимое остальных страниц.
  const drafts = (await repo.draftBlockOutlines(siteId)).map(({ slug, title, blocks }) => ({
    slug,
    title,
    blocks: visibleBlocks(blocks),
  }))
  // Пункт меню и кнопка могут вести на запись: без её адреса предпросмотр счёл бы ссылку битой
  const known = new Set(drafts.map((page) => page.slug))
  const targets = [...header.menu, ...(header.button ? [header.button] : [])]
  for (const address of new Set(targets.flatMap(({ page }) => page ?? []))) {
    const target = known.has(address) ? undefined : await recordAt(db, siteId, address)
    if (target?.ownPages) drafts.push({ slug: address, title: target.title, blocks: [] })
  }
  const learn = await learnForSite.landing(
    db,
    siteId,
    landingCourseSlugs(drafts.flatMap(({ blocks }) => blocks)),
  )
  // Заголовки — для хлебных крошек вложенной страницы
  const pages = drafts.map(({ slug, title, blocks }) => ({
    slug,
    title,
    content: {
      blocks: blocks
        .filter((block) => learnLandingBlockAvailable(block, learn))
        .map(({ id }) => ({ id })),
    },
  }))
  return {
    site: {
      name: site.name,
      theme,
      header,
      footer,
      learnMenu: header.menu.some((item) => item.learn !== undefined)
        ? await learnForSite.menu(db, siteId)
        : null,
      organization: settings.organization,
      language: settings.language,
      policyPage: settings.cookies.policyPage,
      url: effectiveSiteUrl(settings, siteUrl),
      homeLabel: settings.searchMarkup.homeLabel,
    },
    page: { slug: found.slug, title: found.title, content },
    // Типы и записи-черновики, которые нужны этой странице, и запись, чьи поля выводит шаблон. null —
    // страница обычная или записей у типа ещё нет
    records,
    record: current?.id ?? null,
    pages,
    learn,
    customBlocks: Object.fromEntries(definitions.map((definition) => [definition.key, definition])),
    media: await mediaFilesForSite(db, siteId, mediaIds),
  }
}
