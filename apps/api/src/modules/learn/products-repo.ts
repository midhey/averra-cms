import { draftVersion, type LearnProductInput, LearnSalesSettings } from '@averra/schema'
import { and, asc, eq, isNotNull, isNull, or, type SQLWrapper, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import {
  learnCourses,
  learnLessons,
  learnProducts,
  learnSalesSettings,
  learnUnits,
} from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { effectiveSiteUrl } from '../shared/site-url'
import { readStoredSettings } from '../shared/stored-settings'
import { moduleTitle, publishedCourseTitle, publishedUnitTitle } from './student-access'

export async function salesSettings(db: DbOrTx, siteId: string) {
  const [stored] = await db
    .select()
    .from(learnSalesSettings)
    .where(eq(learnSalesSettings.siteId, siteId))
  return LearnSalesSettings.parse(stored ?? { offerPath: null })
}

export function salesOfferUrl(
  site: { settings: unknown },
  siteUrl: string | undefined,
  settings: Awaited<ReturnType<typeof salesSettings>>,
) {
  const url = effectiveSiteUrl(readStoredSettings(site.settings), siteUrl)
  return url && settings.offerPath && settings.receiptMode === 'manual'
    ? new URL(settings.offerPath, url).href
    : null
}

const productIs = (siteId: string, id: string) =>
  and(eq(learnProducts.siteId, siteId), eq(learnProducts.id, id))
const productModuleTitle = moduleTitle(learnProducts.moduleId)
export const productOnSale = and(
  isNull(learnProducts.archivedAt),
  eq(learnProducts.visible, true),
  isNotNull(learnCourses.published),
  or(isNull(learnProducts.unitId), isNotNull(learnUnits.published)),
  or(isNull(learnProducts.moduleId), isNotNull(productModuleTitle)),
)

export function productCoversUnit(unitId: SQLWrapper, moduleId: SQLWrapper) {
  return or(
    eq(learnProducts.unitId, unitId),
    eq(learnProducts.moduleId, moduleId),
    and(isNull(learnProducts.unitId), isNull(learnProducts.moduleId)),
  )
}

/** Откроет ли товар этот юнит: состав модуля меняется и без правки товара */
export async function productOpensUnit(
  db: DbOrTx,
  {
    courseId,
    moduleId,
    unitId,
  }: Pick<typeof learnProducts.$inferSelect, 'courseId' | 'moduleId' | 'unitId'>,
  unitKey: string,
  lessonKey?: string | null,
) {
  const [unit] = await db
    .select({
      id: learnUnits.id,
      moduleId: sql<string | null>`${learnUnits.published}->>'moduleId'`,
    })
    .from(learnUnits)
    .where(
      and(
        eq(learnUnits.courseId, courseId),
        eq(learnUnits.key, unitKey),
        isNull(learnUnits.archivedAt),
        lessonKey
          ? sql`exists (
          select 1 from ${learnLessons}
          where ${learnLessons.unitId} = ${learnUnits.id}
            and ${learnLessons.key} = ${lessonKey}
            and ${learnLessons.archivedAt} is null and ${learnLessons.published} is not null
        )`
          : undefined,
        isNotNull(learnUnits.published),
      ),
    )
  return (
    unit !== undefined && (unitId ? unitId === unit.id : !moduleId || moduleId === unit.moduleId)
  )
}

function productDetails(db: DbOrTx) {
  return db
    .select({
      product: learnProducts,
      course: publishedCourseTitle,
      slug: learnCourses.slug,
      module: productModuleTitle,
      unit: publishedUnitTitle,
      unitKey: learnUnits.key,
      // Видимый товар может не продаваться: юнит удалили, модуль убрали, курс сняли
      onSale: sql<boolean>`coalesce(${productOnSale ?? sql`false`}, false)`,
    })
    .from(learnProducts)
    .leftJoin(
      learnCourses,
      and(
        eq(learnCourses.id, learnProducts.courseId),
        eq(learnCourses.siteId, learnProducts.siteId),
      ),
    )
    .leftJoin(
      learnUnits,
      and(eq(learnUnits.id, learnProducts.unitId), eq(learnUnits.courseId, learnProducts.courseId)),
    )
}

export async function sellableProduct(db: DbOrTx, siteId: string, id: string) {
  const [row] = await productDetails(db).where(and(productIs(siteId, id), productOnSale))
  return row?.product
}

/**
 * Версия условий покупки: отпечаток того, на что ученик соглашается по карточке, — цель, название,
 * цена, срок и предупреждение о тестовом магазине. Неизвестный режим (null) приравнен к боевому:
 * о тесте карточка не предупреждает в обоих случаях
 */
export const purchaseVersion = (
  product: Pick<
    typeof learnProducts.$inferSelect,
    'courseId' | 'moduleId' | 'unitId' | 'title' | 'priceKopecks' | 'durationDays'
  >,
  test: boolean | null,
) => {
  const { courseId, moduleId, unitId, title, priceKopecks, durationDays } = product
  return draftVersion({
    courseId,
    moduleId,
    unitId,
    title,
    priceKopecks,
    durationDays,
    test: test === true,
  })
}

export function productsRepo(db: Db) {
  return {
    async forCourse(siteId: string, slug: string, unitKey?: string) {
      const selected = alias(learnUnits, 'selected_unit')
      const rows = await productDetails(db)
        .leftJoin(
          selected,
          and(
            eq(selected.courseId, learnCourses.id),
            unitKey ? eq(selected.key, unitKey) : sql`false`,
            isNotNull(selected.published),
          ),
        )
        .where(
          and(
            eq(learnProducts.siteId, siteId),
            eq(learnCourses.slug, slug),
            productOnSale,
            unitKey
              ? and(
                  isNotNull(selected.id),
                  productCoversUnit(selected.id, sql`${selected.published}->>'moduleId'`),
                )
              : undefined,
          ),
        )
        .orderBy(asc(learnProducts.position), asc(learnProducts.createdAt), asc(learnProducts.id))
      return rows.map(({ product, course, module, unit, unitKey }) => ({
        product,
        course,
        module,
        unit,
        unitKey,
      }))
    },

    async list(siteId: string) {
      const rows = await productDetails(db)
        .where(eq(learnProducts.siteId, siteId))
        .orderBy(
          asc(learnProducts.archivedAt),
          asc(learnProducts.position),
          asc(learnProducts.createdAt),
        )
      return rows.map(({ product, course, module, unit, onSale }) => ({
        ...product,
        course,
        module,
        unit,
        onSale,
      }))
    },

    async catalog(siteId: string) {
      const courses = await db
        .select({ id: learnCourses.id, content: learnCourses.published })
        .from(learnCourses)
        .where(and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published)))
        .orderBy(asc(learnCourses.position), asc(learnCourses.slug))
      const units = await db
        .select({ courseId: learnUnits.courseId, id: learnUnits.id, title: publishedUnitTitle })
        .from(learnUnits)
        .innerJoin(learnCourses, eq(learnCourses.id, learnUnits.courseId))
        .where(and(eq(learnCourses.siteId, siteId), isNotNull(learnUnits.published)))
        .orderBy(asc(learnUnits.position), asc(learnUnits.key))
      const byCourse = Map.groupBy(units, ({ courseId }) => courseId)
      return courses.flatMap(({ id, content }) =>
        content
          ? [
              {
                id,
                title: content.title,
                modules: content.modules.map(({ id, title }) => ({ id, title })),
                units: byCourse.get(id) ?? [],
              },
            ]
          : [],
      )
    },

    async save(
      siteId: string,
      input: Required<Pick<LearnProductInput, 'moduleId' | 'unitId'>> & LearnProductInput,
      id?: string,
    ) {
      const [course] = await db
        .select({ content: learnCourses.published })
        .from(learnCourses)
        .where(and(eq(learnCourses.id, input.courseId), eq(learnCourses.siteId, siteId)))
      if (
        !course?.content ||
        (input.moduleId && !course.content.modules.some(({ id }) => id === input.moduleId))
      )
        return undefined
      if (input.unitId) {
        const [unit] = await db
          .select({ id: learnUnits.id })
          .from(learnUnits)
          .where(
            and(
              eq(learnUnits.id, input.unitId),
              eq(learnUnits.courseId, input.courseId),
              isNotNull(learnUnits.published),
            ),
          )
        if (!unit) return undefined
      }
      const values = { ...input, updatedAt: new Date() }
      const [row] = id
        ? await db
            .update(learnProducts)
            .set(values)
            .where(and(productIs(siteId, id), isNull(learnProducts.archivedAt)))
            .returning()
        : await db
            .insert(learnProducts)
            .values({ ...values, siteId })
            .returning()
      return row
    },

    async archive(siteId: string, id: string) {
      const now = new Date()
      const [row] = await db
        .update(learnProducts)
        .set({ visible: false, archivedAt: now, updatedAt: now })
        .where(and(productIs(siteId, id), isNull(learnProducts.archivedAt)))
        .returning({ id: learnProducts.id })
      return row
    },
  }
}
