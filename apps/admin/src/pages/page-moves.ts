import { type PageMove, pageSlugParam, parentPageSlug } from '@averra/schema'
import { type QueryClient, queryOptions } from '@tanstack/react-query'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { countRu, pluralRu } from '../format/plural'
import { queryKeys } from '../queries'

// Слова и запросы диалогов «Раздел и адрес» и «Удалить страницу»: какие адреса сменятся и что
// будет с вложенными. Сам расчёт — planPageMove и planPageRemoval из @averra/schema

const few = ['два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять']

/** Заголовок списка «было — станет»: «Сменятся два адреса» */
export function movesTitle(count: number) {
  if (count === 1) return 'Сменится адрес'
  const noun = pluralRu(count, ['адрес', 'адреса', 'адресов'])
  return `${pluralRu(count, ['Сменится', 'Сменятся', 'Сменятся'])} ${few[count - 2] ?? count} ${noun}`
}

/** Смена адреса и открывается ли прежний на сайте. Записи раздела переезжают вместе с ним */
export type AddressMove = PageMove & { published: boolean }

/** Нужна ли пересборка сайта и почему: словами для диалога. undefined — на сайте ничего нет */
export function rebuildNote(slug: string, moves: readonly AddressMove[]) {
  const live = moves.filter(({ published }) => published)
  if (live.some(({ from }) => from === slug)) {
    return 'Страница уже на сайте, поэтому он сразу пересоберётся.'
  }
  return live.length > 0
    ? 'Вложенные страницы уже на сайте, поэтому он сразу пересоберётся.'
    : undefined
}

/** Что станет с вложенными страницами: слова до адреса или списка адресов */
export function nestedFate(
  slug: string,
  moves: readonly (PageMove & { title: string })[],
  pages: readonly { slug: string; title: string }[],
) {
  const parent = parentPageSlug(slug)
  const section = pages.find((page) => page.slug === parent)?.title ?? parent
  const [only] = moves
  if (only && moves.length === 1) {
    const where =
      parent === null ? 'станет страницей без раздела' : `перейдёт в раздел «${section}»`
    return `Внутри неё есть страница «${only.title}». Она останется и ${where}, адрес станет `
  }
  const where = parent === null ? 'поднимутся на уровень выше' : `перейдут в раздел «${section}»`
  return `Внутри неё ${countRu(moves.length, ['страница', 'страницы', 'страниц'])}. Они останутся и ${where}, адреса сменятся:`
}

type MoveTarget = { parent: string | null; segment: string }

/**
 * Перенос страницы вместе с вложенными. id — страницы, которую видел человек: по её адресу могла
 * оказаться другая. Отказ — ApiRequestError с полями parent и segment
 */
export async function requestPageMove(
  siteId: string,
  { id, slug }: { id: string; slug: string },
  target: MoveTarget,
  planVersion: string,
) {
  const res = await api.sites[':siteId'].pages[':slug'].move.$post({
    param: { siteId, slug: pageSlugParam(slug) },
    json: { ...target, page: id, planVersion },
  })
  if (res.status !== 200) throw await apiRequestError(res)
  return res.json()
}

/** Согласится ли API на перенос: он знает то, чего нет в списке страниц, — постоянные адреса документов */
export async function checkPageMove(siteId: string, slug: string, { parent, segment }: MoveTarget) {
  const res = await api.sites[':siteId'].pages[':slug'].move.$get({
    param: { siteId, slug: pageSlugParam(slug) },
    query: { segment, ...(parent !== null && { parent }) },
  })
  if (res.status !== 200) throw await apiRequestError(res)
  return res.json()
}

/** Куда поднимутся вложенные, если удалить страницу: вместе с записями разделов внутри неё */
export const pageRemovalQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: [...queryKeys.page(siteId, slug), 'removal'],
    queryFn: async () => {
      const res = await api.sites[':siteId'].pages[':slug'].removal.$get({
        param: { siteId, slug: pageSlugParam(slug) },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    gcTime: 0,
    retry: false,
  })

/**
 * Адреса сменились: вместе с ними — ссылки на страницах, шапка, подвал и настройки. Сбрасываем всё
 * про сайт, а записи со старыми адресами убираем: по ним страниц уже нет
 */
export async function refreshAfterMove(
  queryClient: QueryClient,
  siteId: string,
  moves: readonly PageMove[],
) {
  for (const { from } of moves) {
    queryClient.removeQueries({ queryKey: queryKeys.page(siteId, from) })
  }
  await queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) })
}
