import {
  collectMediaRefs,
  footerMediaIds,
  headerMediaIds,
  LocalBusinessDetails,
  landingCourseSlugs,
  MAIN_PAGE_SLUG,
  Organization,
  settingsMediaIds,
  themeMediaIds,
  visibleBlocks,
} from '@averra/schema'
import type { Db } from '../../db/client'
import type { Tx } from '../../mail/outbox'
import { customBlocksRepo } from '../custom-blocks/repo'
import { cssMediaIds } from '../custom-blocks/service'
import type { LearnForSite } from '../shared/learn-for-site'
import { mediaFilesForSite } from '../shared/media-library'
import { publishedPageMoves } from '../shared/page-moves'
import { publishedRecords, recordContents, withOpenRecords } from '../shared/site-records'
import { effectiveSiteUrl } from '../shared/site-url'
import { publishedFooter } from '../shared/stored-footer'
import { publishedHeader } from '../shared/stored-header'
import { readStoredSettings } from '../shared/stored-settings'
import { publishedTheme } from '../shared/stored-theme'
import { publishedSiteScript } from '../site-script/repo'
import { sitesRepo } from './repo'
import { usedCustomBlockKeys } from './used-custom-blocks'

/**
 * Всё, что нужно рендереру для сборки сайта: тема, настройки SEO, адрес сайта и опубликованные
 * страницы. Снимок открыт без входа (auth/middleware.ts): в нём только то, что и так попадает на
 * сайт. Коды проверки, счётчики и редиректы видны на любой опубликованной странице или по ответу
 * сервера. Организация (телефон, адрес, ИНН — у ИП это его личные данные) — только в разметке
 * главной, поэтому до публикации главной в снимке её нет. Шапка — опубликованная (null — её не
 * публиковали, на сайте шапки нет); телефон и адрес в неё рендерер берёт из той же организации.
 * Подвал — опубликованный (null — на сайте прежняя полоса с документами); реквизиты, контакты и
 * соцсети в него — тоже из организации. Свои блоки — опубликованные определения только тех блоков,
 * что стоят на сайте: в видимых блоках страниц и окон, своим видом шапки или подвала (их шаблон, CSS
 * и скрипт и так на сайте в собранном виде). Скрипт сайта — опубликованный: код и домены для CSP
 * (их видно в заголовке ответа сайта). Записи — опубликованные и только нужных сайту типов
 * (shared/site-records.ts): значения удалённых полей и записи нигде не показанных типов сюда не
 * попадают.
 * siteUrl — адрес установки (SITE_URL),
 * если своего в настройках нет. undefined — сайта нет.
 *
 * Всё читается одним снимком базы: перенос раздела между чтениями иначе дал бы сборке страницы со
 * старыми адресами, а записи — с новыми
 */
export const siteSnapshot = (
  db: Db,
  siteId: string,
  siteUrl: string | undefined,
  learn: LearnForSite,
) =>
  db.transaction((tx) => readSnapshot(tx, siteId, siteUrl, learn), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  })

async function readSnapshot(
  db: Tx,
  siteId: string,
  siteUrl: string | undefined,
  learn: LearnForSite,
) {
  const repo = sitesRepo(db)
  const found = await repo.find(siteId)
  if (!found) return undefined
  // Скрытые блоки рендерер и так не выводит, но снимок открыт без входа: скрытый блок (акция,
  // убранная «на время») не должен читаться по /api/site/snapshot. Поэтому убираем их здесь,
  // а не полагаемся на рендерер. Остаются только их id: ссылку меню на якорь скрытого блока
  // рендерер не выводит, а не ведёт на страницу без якоря (resolveSiteLink)
  const pages = (await repo.publishedPages(siteId)).map((page) => ({
    ...page,
    hiddenBlockIds: page.content.blocks
      .filter((block) => block.hidden === true)
      .map((block) => block.id),
    content: { ...page.content, blocks: visibleBlocks(page.content.blocks) },
  }))
  const { learnReferenceSeo: _referenceSeo, ...stored } = readStoredSettings(found.settings)
  const mainPublished = pages.some((page) => page.slug === MAIN_PAGE_SLUG)
  const organization = mainPublished ? stored.organization : Organization.parse({})
  const settings = {
    ...stored,
    organization,
    localBusiness:
      organization.type === 'LocalBusiness' && organization.name
        ? stored.localBusiness
        : LocalBusinessDetails.parse({}),
  }
  // Справочник картинок — только тех, что стоят на опубликованных страницах и в настройках:
  // рендереру нужны их варианты, а остальная медиатека снаружи не видна
  const header = publishedHeader(found)
  const footer = publishedFooter(found)
  // Свои блоки — опубликованные определения тех, что стоят на сайте: их шаблон и CSS рендерер
  // собирает в страницы, а неиспользуемые наружу не отдаются. Картинки из их CSS (url(media:…)) —
  // в справочник, как картинки блоков
  const records = await publishedRecords(
    db,
    siteId,
    pages.map((page) => page.content.blocks),
  )
  const recordsOnSite = recordContents(records)
  const contents = [...pages.map((page) => page.content), ...recordsOnSite.templates]
  const used = usedCustomBlockKeys({
    pages: contents.map((content) => ({ content })),
    header,
    footer,
  })
  const customBlocks = (await customBlocksRepo(db).published(siteId)).filter((block) =>
    used.has(block.key),
  )
  const theme = publishedTheme(found)
  const mediaIds = [
    // Фон-картинка страницы из темы
    ...themeMediaIds(theme),
    ...customBlocks.flatMap((block) => cssMediaIds(block.css)),
    ...contents.flatMap((content) => collectMediaRefs(content).map((ref) => ref.mediaId)),
    ...recordsOnSite.mediaIds,
    ...settingsMediaIds(settings),
    ...headerMediaIds(header),
    // Картинки в полях своего вида подвала (у шапки — в headerMediaIds)
    ...footerMediaIds(footer),
  ]
  return {
    site: {
      id: found.id,
      name: found.name,
      theme,
      header,
      footer,
      learnMenu: header?.menu.some((item) => item.learn !== undefined)
        ? await learn.menu(db, siteId)
        : null,
      script: publishedSiteScript(found),
      url: effectiveSiteUrl(settings, siteUrl),
      settings,
    },
    pages: pages.map((page) => ({
      ...page,
      content: { ...page.content, blocks: withOpenRecords(page.content.blocks, records) },
    })),
    // Типы и записи: страницы записей и списки рендерер строит из них (record-view.ts)
    records,
    // Прежние адреса перенесённых страниц и записей: на сервере их знает API (site/routes.ts), а dev-рендереру
    // взять их больше неоткуда
    pageMoves: await publishedPageMoves(db, siteId),
    learn: await learn.landing(
      db,
      siteId,
      landingCourseSlugs(contents.flatMap((content) => content.blocks)),
    ),
    customBlocks: Object.fromEntries(
      customBlocks.map(({ key, title, fields, template, css, script, placement }) => [
        key,
        { key, title, fields, template, css, script, placement },
      ]),
    ),
    media: await mediaFilesForSite(db, siteId, mediaIds),
  }
}
