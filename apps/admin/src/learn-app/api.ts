import type { AppType } from '@averra/api'
import { queryOptions } from '@tanstack/react-query'
import { hc, type InferResponseType } from 'hono/client'

const app = hc<AppType>(window.location.origin, {
  init: { credentials: 'omit', cache: 'no-store', redirect: 'error' },
}).api.learn.app
const course = app.courses[':slug']
const lesson = course.lessons[':id']

export type CourseOutline = InferResponseType<typeof course.$get, 200>
export type PublishedLesson = InferResponseType<typeof lesson.$get, 200>

export class LearnRequestError extends Error {
  constructor(readonly status: number) {
    super(`Материал курса недоступен (${status})`)
  }
}

export const learnQueries = {
  theme: queryOptions({
    queryKey: ['learn', 'theme'],
    queryFn: async () => {
      const response = await app.theme.$get()
      if (!response.ok) throw new LearnRequestError(response.status)
      return response.json()
    },
  }),
  courses: queryOptions({
    queryKey: ['learn', 'courses'],
    queryFn: async () => {
      const response = await app.courses.$get()
      if (!response.ok) throw new LearnRequestError(response.status)
      return response.json()
    },
  }),
  course: (slug: string) =>
    queryOptions({
      queryKey: ['learn', 'course', slug],
      queryFn: async () => {
        const response = await course.$get({ param: { slug } })
        if (!response.ok) throw new LearnRequestError(response.status)
        return response.json()
      },
    }),
  lesson: (slug: string, id: string) =>
    queryOptions({
      queryKey: ['learn', 'lesson', slug, id],
      queryFn: async () => {
        const response = await lesson.$get({ param: { slug, id } })
        if (!response.ok) throw new LearnRequestError(response.status)
        return response.json()
      },
    }),
  placement: (slug: string) =>
    queryOptions({
      queryKey: ['learn', 'placement', slug],
      queryFn: async () => {
        const response = await course.placement.$get({ param: { slug } })
        if (!response.ok) throw new LearnRequestError(response.status)
        return response.json()
      },
    }),
}
