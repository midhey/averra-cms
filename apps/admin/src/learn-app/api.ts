import type { AppType } from '@averra/api'
import type { LearnCodeVerification, LearnSyncBatch } from '@averra/schema'
import { queryOptions } from '@tanstack/react-query'
import { hc, type InferResponseType } from 'hono/client'

const app = hc<AppType>(window.location.origin, {
  init: { credentials: 'omit', cache: 'no-store', redirect: 'error' },
}).api.learn.app
const course = app.courses[':slug']
const lesson = course.lessons[':id']
const studentApp = hc<AppType>(window.location.origin, {
  init: { credentials: 'same-origin', cache: 'no-store', redirect: 'error' },
}).api.learn.app
const studentCourse = studentApp.courses[':slug']

export type CourseOutline = InferResponseType<typeof course.$get, 200>
export type PublishedLesson = InferResponseType<typeof lesson.$get, 200>
export type CourseProducts = InferResponseType<typeof course.products.$get, 200>

export class LearnRequestError extends Error {
  constructor(
    readonly status: number,
    message = `Материал курса недоступен (${status})`,
  ) {
    super(message)
  }
}

type AccountResult<R> = R extends { status: 200; json(): Promise<infer T> } ? T : never

async function accountResponse<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(
  response: R,
): Promise<AccountResult<R>> {
  const body = await response.json()
  if (!response.ok) {
    const problem = body as { error?: { message?: string; issues?: { message: string }[] } }
    throw new LearnRequestError(
      response.status,
      problem.error?.issues?.[0]?.message ??
        problem.error?.message ??
        'Не удалось выполнить запрос',
    )
  }
  return body as AccountResult<R>
}

export const learnAccount = {
  checkout: async (productId: string) =>
    accountResponse(await studentApp.payments.$post({ json: { productId } })),
  requestCode: async (email: string) =>
    accountResponse(await studentApp.auth.request.$post({ json: { email } })),
  verifyCode: async (json: LearnCodeVerification) =>
    accountResponse(await studentApp.auth.verify.$post({ json })),
  state: async () => accountResponse(await studentApp.me.state.$get()),
  sync: async (studentId: string, batch: LearnSyncBatch) =>
    accountResponse(await studentApp.me.sync.$post({ json: { studentId, batch } })),
  export: async () => accountResponse(await studentApp.me.export.$get()),
  logout: async (studentId: string) =>
    accountResponse(await studentApp.me.logout.$post({ json: { studentId } })),
  delete: async (studentId: string) =>
    accountResponse(await studentApp.me.account.$delete({ json: { studentId } })),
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
  studentCourse: (slug: string, studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'student-course', studentId, slug],
      queryFn: async () => {
        const response = await studentCourse.$get({ param: { slug } })
        if (!response.ok) throw new LearnRequestError(response.status)
        return response.json()
      },
      enabled: Boolean(studentId),
      gcTime: 0,
      refetchInterval: 30_000,
    }),
  lesson: (slug: string, id: string, studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'lesson', slug, id, studentId ?? 'public'],
      queryFn: async () => {
        const endpoint = studentId ? studentCourse.lessons[':id'] : lesson
        const response = await endpoint.$get({ param: { slug, id } })
        if (!response.ok) throw new LearnRequestError(response.status)
        return response.json()
      },
      ...(studentId && { gcTime: 0, refetchInterval: 30_000 }),
    }),
  products: (slug: string, enabled: boolean) =>
    queryOptions({
      queryKey: ['learn', 'products', slug],
      enabled,
      queryFn: async () => {
        const response = await course.products.$get({ param: { slug }, query: {} })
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
