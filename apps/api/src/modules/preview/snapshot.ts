import {
  collectMediaRefs,
  customBlockKeysOf,
  footerMediaIds,
  headerMediaIds,
  landingCourseSlugs,
  learnLandingBlockAvailable,
  themeMediaIds,
  visibleBlocks,
} from '@averra/schema'
import type { Db } from '../../db/client'
import { customBlocksRepo, draftOf } from '../custom-blocks/repo'
import { cssMediaIds } from '../custom-blocks/service'
import type { LearnForSite } from '../shared/learn-for-site'
import { mediaFilesForSite } from '../shared/media-library'
import { effectiveSiteUrl } from '../shared/site-url'
import { draftFooter } from '../shared/stored-footer'
import { draftHeader } from '../shared/stored-header'
import { readStoredSettings } from '../shared/stored-settings'
import { draftTheme } from '../shared/stored-theme'
import { sitesRepo } from '../sites/repo'

/** Только содержимое сайта: без полных строк sites, пользователей, заявок и настроек интеграций. */
export async function draftSnapshot(
  db: Db,
  siteId: string,
  slug: string,
  siteUrl: string | undefined,
  learnForSite: LearnForSite,
) {
  const repo = sitesRepo(db)
  const site = await repo.find(siteId)
  const found = await repo.findPage(siteId, slug)
  if (!site || !found) return undefined
  const content = { ...found.draft, blocks: visibleBlocks(found.draft.blocks) }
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
  const learn = await learnForSite.landing(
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
        ? await learnForSite.menu(siteId)
        : null,
      organization: settings.organization,
      language: settings.language,
      policyPage: settings.cookies.policyPage,
      url: effectiveSiteUrl(settings, siteUrl),
      homeLabel: settings.searchMarkup.homeLabel,
    },
    page: { slug: found.slug, title: found.title, content },
    pages,
    learn,
    customBlocks: Object.fromEntries(definitions.map((definition) => [definition.key, definition])),
    media: await mediaFilesForSite(db, siteId, mediaIds),
  }
}
