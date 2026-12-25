import { draftVersion, legacyTheme, sameTheme, type Theme, themeMediaIds } from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Actor } from '../../auth/access'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'
import type { Issue } from '../../errors'
import type { Tx } from '../../mail/outbox'
import { mediaGone } from '../shared/media-library'
import { draftTheme, publishedTheme } from '../shared/stored-theme'
import { recordSiteRevision } from '../site-revisions/repo'

const columns = {
  theme: sites.theme,
  themePublished: sites.themePublished,
  themeDraft: sites.themeDraft,
}

/**
 * Тема для экрана «Тема»: черновик, опубликованная, есть ли между ними разница и версия черновика
 * (её присылают при сохранении и публикации, draft-version.ts)
 */
export type ThemeView = { draft: Theme; published: Theme; unpublished: boolean; version: string }

type Row = { theme: unknown; themePublished: unknown; themeDraft: unknown }

const viewOf = (row: Row) => {
  const draft = draftTheme(row)
  const published = publishedTheme(row)
  return {
    draft,
    published,
    unpublished: !sameTheme(draft, published),
    version: draftVersion(draft),
  } satisfies ThemeView
}

export function themeRepo(db: Db | Tx) {
  return {
    async read(siteId: string): Promise<ThemeView | undefined> {
      const [row] = await db.select(columns).from(sites).where(eq(sites.id, siteId))
      return row && viewOf(row)
    },

    /**
     * Черновик темы. Сайт на сервере не меняется. undefined — сайта нет. version — версия
     * черновика, от которой шли правки: другая — 'changed', ничего не записано. Сверка под
     * блокировкой строки сайта, так что чужое сохранение между ней и записью не проскочит
     */
    saveDraft(
      siteId: string,
      theme: Theme,
      version?: string,
    ): Promise<ThemeView | 'changed' | 'media' | undefined> {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select(columns)
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        if (!current) return undefined
        if (version !== undefined && viewOf(current).version !== version) return 'changed'
        // Картинку успели удалить из медиатеки после проверки маршрута
        if (await mediaGone(tx, siteId, themeMediaIds(theme))) return 'media'
        const [row] = await tx
          .update(sites)
          .set({ themeDraft: theme })
          .where(eq(sites.id, siteId))
          .returning(columns)
        return row && viewOf(row)
      })
    },

    /**
     * Публикация черновика: он становится темой сайта, а прежняя колонка theme получает его
     * проекцию в старом формате — её прочтёт версия до редактора тем после отката. check —
     * последняя проверка черновика перед публикацией (контраст): её результат возвращается как
     * есть, ничего не меняя. Строка сайта заблокирована до конца: черновик не поменяется между
     * чтением и записью. version — версия черновика, который видел человек: другая — changed, на
     * сайт ничего не уходит. Без неё (старые клиенты) публикуется черновик из базы, как раньше
     */
    publish(
      siteId: string,
      check: (draft: Theme) => Issue[] | undefined,
      actor: Actor,
      version?: string,
    ) {
      return db.transaction(async (tx) => {
        const [row] = await tx.select(columns).from(sites).where(eq(sites.id, siteId)).for('update')
        if (!row) return undefined
        const draft = draftTheme(row)
        if (version !== undefined && draftVersion(draft) !== version) {
          return { changed: true as const, problem: undefined, view: undefined }
        }
        const problem = check(draft)
        if (problem) return { changed: false as const, problem, view: undefined }
        const [saved] = await tx
          .update(sites)
          .set({ themePublished: draft, themeDraft: null, theme: legacyTheme(draft) })
          .where(eq(sites.id, siteId))
          .returning(columns)
        if (!saved) throw new Error('База не вернула сайт после публикации темы')
        await recordSiteRevision(tx, siteId, 'theme', draft, actor)
        return { changed: false as const, problem: undefined, view: viewOf(saved) }
      })
    },
  }
}
