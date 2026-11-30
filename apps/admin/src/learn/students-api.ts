import type { LearnStudentListQuery } from '@averra/schema'
import { queryOptions, useQueryClient } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { queryKeys } from '../queries'

export const studentsApi = api.sites[':siteId'].learn.students
export type StudentRow = InferResponseType<typeof studentsApi.$get, 200>['items'][number]
export type StudentDetail = InferResponseType<(typeof studentsApi)[':studentId']['$get'], 200>

export const studentsKey = (siteId: string) => ['sites', siteId, 'learn', 'students'] as const

export const studentsQuery = (
  siteId: string,
  { q = '', offset = 0, filter = 'all' }: Partial<LearnStudentListQuery> = {},
) =>
  queryOptions({
    queryKey: [...studentsKey(siteId), 'list', q, offset, filter],
    queryFn: async ({ signal }) => {
      const response = await studentsApi.$get(
        {
          param: { siteId },
          query: { q, offset: String(offset), filter },
        },
        { init: { signal } },
      )
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const studentQuery = (siteId: string, studentId: string) =>
  queryOptions({
    queryKey: [...studentsKey(siteId), 'student', studentId],
    queryFn: async () => {
      const response = await studentsApi[':studentId'].$get({ param: { siteId, studentId } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const studentCatalogQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...studentsKey(siteId), 'catalog'],
    queryFn: async () => {
      const response = await studentsApi.catalog.$get({ param: { siteId } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export function useStudentRefresh(siteId: string) {
  const client = useQueryClient()
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: studentsKey(siteId) }),
      client.invalidateQueries({ queryKey: queryKeys.site(siteId), exact: true }),
    ])
  }
}
