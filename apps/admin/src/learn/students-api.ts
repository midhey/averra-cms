import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { api } from '../api'
import { apiRequestError } from '../errors'

export const studentsApi = api.sites[':siteId'].learn.students
const courseApi = api.sites[':siteId'].learn.courses[':slug']
export type StudentRow = InferResponseType<typeof studentsApi.$get, 200>['items'][number]
export type StudentDetail = InferResponseType<(typeof studentsApi)[':studentId']['$get'], 200>

export const studentsKey = (siteId: string) => ['sites', siteId, 'learn', 'students'] as const

export const studentsQuery = (siteId: string, q = '', offset = 0) =>
  queryOptions({
    queryKey: [...studentsKey(siteId), 'list', q, offset],
    queryFn: async () => {
      const response = await studentsApi.$get({
        param: { siteId },
        query: { q, offset: String(offset) },
      })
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

export const studentCourseQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: ['sites', siteId, 'learn', 'course', slug],
    queryFn: async () => {
      const response = await courseApi.$get({ param: { siteId, slug } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })
