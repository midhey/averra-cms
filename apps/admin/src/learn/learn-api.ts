import {
  draftVersion,
  type LearnCabinetSettings,
  type LearnCabinetSettingsUpdate,
  type LearnLessonContent,
  type LearnOverviewQuery,
  type LearnPlacementBank,
  type LearnReferenceContent,
  settingsVersion,
} from '@averra/schema'
import { type QueryClient, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { api } from '../api'
import { apiRequestError } from '../errors'

export const coursesApi = api.sites[':siteId'].learn.courses
export const courseApi = coursesApi[':slug']
export const unitApi = courseApi.units[':id']
export const lessonApi = courseApi.lessons[':id']
export const referenceApi = courseApi.reference
export type CourseRow = InferResponseType<typeof coursesApi.$get, 200>[number]
export type CourseDetail = InferResponseType<typeof courseApi.$get, 200>
export type UnitRow = CourseDetail['units'][number]
export type LessonRow = UnitRow['lessons'][number]
export type AdminLesson = InferResponseType<typeof lessonApi.$get, 200>
export type ReferenceArticleRow = InferResponseType<typeof referenceApi.$get, 200>[number]
export type LearnTarget = { type: 'course' } | { type: 'unit' | 'lesson'; id: string }
type CourseRef = { siteId: string; slug: string }

export const learnKey = (siteId: string) => ['sites', siteId, 'learn'] as const

const learnSettingsApi = api.sites[':siteId'].learn.settings

export const learnSettingsQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'settings'],
    queryFn: async ({ signal }) => {
      const response = await learnSettingsApi.$get({ param: { siteId } }, { init: { signal } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

/** from — настройки, от которых шла правка: группы, которые с тех пор поменяли, не затрутся (409) */
export async function saveLearnSettings(
  siteId: string,
  json: LearnCabinetSettingsUpdate,
  from: LearnCabinetSettings,
) {
  const query = { version: settingsVersion(from, Object.keys(json)) }
  const response = await learnSettingsApi.$put({ param: { siteId }, query, json })
  if (response.status !== 200) throw await apiRequestError(response)
  return response.json()
}

export const learnOverviewQuery = (siteId: string, query: LearnOverviewQuery) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'overview', query],
    queryFn: async ({ signal }) => {
      const response = await api.sites[':siteId'].learn.overview.$get(
        { param: { siteId }, query },
        { init: { signal } },
      )
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const learnLandingQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'landing'],
    queryFn: async () => {
      const response = await api.sites[':siteId'].learn.landing.$get({ param: { siteId } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const coursesQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'courses'],
    queryFn: async () => {
      const response = await coursesApi.$get({ param: { siteId } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const courseQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'course', slug],
    queryFn: async () => {
      const response = await courseApi.$get({ param: { siteId, slug } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const lessonQuery = (siteId: string, slug: string, id: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'lesson', slug, id],
    queryFn: async () => {
      const response = await lessonApi.$get({ param: { siteId, slug, id } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

/**
 * Черновик, который сервер только что записал, — сразу в кеш. Перечитать урок может не удаться, и
 * тогда экран показывал бы прежний текст с новой ревизией: следующее сохранение молча затёрло бы им
 * записанное
 */
export function keepLessonDraft(
  queryClient: QueryClient,
  { siteId, slug, id }: CourseRef & { id: string },
  draft: LearnLessonContent,
  draftRevision: number,
) {
  queryClient.setQueryData(
    lessonQuery(siteId, slug, id).queryKey,
    (lesson) => lesson && { ...lesson, draft, draftRevision },
  )
}

export const referenceQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'reference', slug],
    queryFn: async () => {
      const response = await referenceApi.$get({ param: { siteId, slug } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const referenceArticleQuery = (siteId: string, slug: string, key: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'reference', slug, key],
    queryFn: async () => {
      const response = await referenceApi[':key'].$get({ param: { siteId, slug, key } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

/**
 * Записанный черновик статьи — сразу в кеш, как у урока (keepLessonDraft), и в строку списка: по
 * ней видно, что статью можно опубликовать
 */
export function keepReferenceDraft(
  queryClient: QueryClient,
  { siteId, slug, key }: CourseRef & { key: string },
  draft: LearnReferenceContent,
) {
  const version = draftVersion(draft)
  const article = queryClient.setQueryData(
    referenceArticleQuery(siteId, slug, key).queryKey,
    (article) => article && { ...article, draft, version },
  )
  const changed = version !== draftVersion(article?.published ?? null)
  queryClient.setQueryData(referenceQuery(siteId, slug).queryKey, (rows) =>
    rows?.map((row) =>
      row.key === key ? { ...row, title: draft.title, level: draft.level, changed } : row,
    ),
  )
}

export const placementQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'placement', slug],
    queryFn: async () => {
      const response = await courseApi.placement.$get({ param: { siteId, slug } })
      if (response.status === 404) return null
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

/**
 * Записанный банк теста — сразу в кеш, как у урока (keepLessonDraft). Первый банк курса тоже: на
 * экране его ещё нет
 */
export function keepPlacementDraft(
  queryClient: QueryClient,
  { siteId, slug }: CourseRef,
  draft: LearnPlacementBank,
) {
  queryClient.setQueryData(placementQuery(siteId, slug).queryKey, (bank) => ({
    published: null,
    ...bank,
    draft,
    version: draftVersion(draft),
  }))
}

export const learnHistoryQuery = (param: CourseRef, target: LearnTarget) =>
  queryOptions({
    queryKey: [...learnKey(param.siteId), 'history', param.slug, target],
    queryFn: async () => {
      const response =
        target.type === 'course'
          ? await courseApi.revisions.$get({ param })
          : await (target.type === 'unit' ? unitApi : lessonApi).revisions.$get({
              param: { ...param, id: target.id },
            })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const learnRevisionQuery = (ref: CourseRef, target: LearnTarget, revisionId?: string) =>
  queryOptions({
    queryKey: [...learnKey(ref.siteId), 'revision', ref.slug, target, revisionId],
    enabled: revisionId !== undefined,
    queryFn: async () => {
      const param = { ...ref, revisionId: revisionId ?? '' }
      const response =
        target.type === 'unit'
          ? await unitApi.revisions[':revisionId'].$get({ param: { ...param, id: target.id } })
          : await courseApi.revisions[':revisionId'].$get({ param })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

/**
 * Версии черновика на экране, поверх которого возвращают версию из истории: черновик, сохранённый
 * с тех пор в другом месте, возврат не затрёт (409). revision — ревизия урока в открытом редакторе,
 * version — версия настроек курса (draftVersion) или юнита, bankVersion — версия банка теста:
 * банк из снимка курса возвращается, только если она совпала
 */
export type RestoreVersions = {
  revision?: number | undefined
  version?: string | undefined
  bankVersion?: string | undefined
}

export function restoreLearnRevision(
  ref: CourseRef,
  target: LearnTarget,
  revisionId: string,
  { revision, version, bankVersion }: RestoreVersions = {},
) {
  const param = { ...ref, revisionId }
  if (target.type === 'course')
    return courseApi.revisions[':revisionId'].restore.$post({
      param,
      query: { version, bankVersion },
    })
  const item = { ...param, id: target.id }
  if (target.type === 'unit')
    return unitApi.revisions[':revisionId'].restore.$post({ param: item, query: { version } })
  return lessonApi.revisions[':revisionId'].restore.$post({ param: item, json: { revision } })
}

type WriteResponse = { ok: boolean; status: number; json(): Promise<unknown> }

/**
 * Запись в API с разбором ошибки. Запрос может сам разобрать ответ и ничего не вернуть
 * (useLostSaveRetry повторяет его после потерянного ответа) — тогда ошибку он уже бросил сам
 */
export async function learnWrite(response: Promise<WriteResponse | undefined>) {
  const result = await response
  if (result && !result.ok) throw await apiRequestError(result)
}

export function useLearnRefresh(siteId: string) {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: learnKey(siteId) })
}

export function useLearnWrite(siteId: string) {
  const refresh = useLearnRefresh(siteId)
  return useMutation({
    mutationFn: (request: () => Promise<WriteResponse | undefined>) => learnWrite(request()),
    onSuccess: refresh,
  })
}
