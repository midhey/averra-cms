import type { SiteSettings, SiteSettingsPatch, StoredSiteSettings } from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { settingsDiffer } from '../../settings-version'
import { mediaGone } from '../shared/media-library'
import { readStoredSettings } from '../shared/stored-settings'
import { lockPageTree } from '../sites/move'
import { sitesRepo } from '../sites/repo'

/** Настройки сайта целиком: название из sites.name, остальное — из sites.settings */
const view = (name: string, settings: StoredSiteSettings): SiteSettings => ({ name, ...settings })

/**
 * Настройки для раздела «SEO»: и сколько строк таблицы редиректов из базы не прочитано (их
 * записала другая версия или они повреждены). Админка предупреждает: такие строки не действуют, а
 * сохранение таблицы их удалит
 */
function screenView(name: string, stored: unknown) {
  let skippedRedirects = 0
  const settings = view(
    name,
    readStoredSettings(stored, () => {
      skippedRedirects += 1
    }),
  )
  return { settings, skippedRedirects }
}

export function settingsRepo(db: Db | Tx) {
  return {
    /** Настройки сайта или undefined, если сайта нет */
    async read(siteId: string) {
      const [site] = await db
        .select({ name: sites.name, settings: sites.settings })
        .from(sites)
        .where(eq(sites.id, siteId))
      return site && view(site.name, readStoredSettings(site.settings))
    },

    /** Настройки для раздела «SEO» вместе с числом непрочитанных строк редиректов */
    async readScreen(siteId: string) {
      const [site] = await db
        .select({ name: sites.name, settings: sites.settings })
        .from(sites)
        .where(eq(sites.id, siteId))
      return site && screenView(site.name, site.settings)
    },

    /**
     * Меняет присланные поля, остальные остаются. Строка сайта блокируется до записи: два
     * сохранения разных разделов одновременно не затрут друг друга. version — версия присланных
     * полей, от которой шла правка (settingsVersion): другая — 'changed', ничего не записано
     */
    update(siteId: string, patch: SiteSettingsPatch, version?: string) {
      return db.transaction(async (tx) => {
        const policy = patch.cookies?.policyPage
        if (policy) await lockPageTree(tx, siteId)
        const [site] = await tx
          .select({ name: sites.name, settings: sites.settings })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        if (!site) return undefined
        const current = screenView(site.name, site.settings).settings
        if (settingsDiffer(version, current, patch)) return 'changed'
        // Между открытием настроек и захватом дерева документ могли удалить или перенести.
        if (policy && (await sitesRepo(tx).findPage(siteId, policy))?.recordTypeId !== null)
          return 'policy'
        // Картинку успели удалить из медиатеки после проверки маршрута
        const images = [patch.ogImage, patch.icon, patch.organization?.logo]
        if (
          await mediaGone(
            tx,
            siteId,
            images.filter((id) => typeof id === 'string'),
          )
        ) {
          return 'media'
        }
        const { name = site.name, ...fields } = patch
        // Поверх того, что в базе, а не прочитанного: поле, которое эта версия не поняла (его
        // записала более новая, установку откатили), не затирается значением по умолчанию
        const stored = { ...site.settings, ...fields }
        await tx.update(sites).set({ name, settings: stored }).where(eq(sites.id, siteId))
        return screenView(name, stored)
      })
    },
  }
}
