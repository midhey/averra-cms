import type { AppType } from '@averra/api'
import {
  LearnCabinetCatalog,
  LearnCabinetLesson,
  LearnCabinetPlacement,
  LearnCabinetProducts,
  LearnCabinetTheme,
  type LearnCodeVerification,
  LearnCourseOutline,
  LearnStudentProfile,
  type LearnSyncBatch,
  LearnSyncSnapshot,
} from '@averra/schema'
import { queryOptions } from '@tanstack/react-query'
import { hc } from 'hono/client'
import { type ZodType, z } from 'zod'

declare global {
  interface Window {
    __averraLearnTheme?: unknown
  }
}

const app = hc<AppType>(window.location.origin, {
  init: { credentials: 'omit', cache: 'no-store', redirect: 'error' },
}).api.learn.app
const course = app.courses[':slug']
const lesson = course.lessons[':id']
const studentApp = hc<AppType>(window.location.origin, {
  init: { credentials: 'same-origin', cache: 'no-store', redirect: 'error' },
}).api.learn.app
const studentCourse = studentApp.courses[':slug']

export type CourseOutline = LearnCourseOutline
export type CatalogCourse = ReturnType<typeof LearnCabinetCatalog.parse>[number]
export type PublishedLesson = ReturnType<typeof LearnCabinetLesson.parse>
export type CourseProducts = ReturnType<typeof LearnCabinetProducts.parse>

export class LearnRequestError extends Error {
  constructor(
    readonly status: number,
    message = `Материал курса недоступен (${status})`,
  ) {
    super(message)
  }
}

export class LearnVersionError extends Error {
  constructor() {
    super('Ответ сервера несовместим с этой версией кабинета')
  }
}

type LearnResponse = { ok: boolean; status: number; json(): Promise<unknown> }

async function read<T>(response: LearnResponse, schema: ZodType<T>): Promise<T> {
  if (!response.ok) throw new LearnRequestError(response.status)
  const body = await response.json().catch(() => undefined)
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new LearnVersionError()
  return parsed.data
}

type AccountResult<R> = R extends { status: 200; json(): Promise<infer T> } ? T : never
const accountSnapshot = z.object({ profile: LearnStudentProfile, snapshot: LearnSyncSnapshot })
const synced = z.object({ ok: z.literal(true) })

async function accountResponse<R extends LearnResponse>(response: R): Promise<AccountResult<R>> {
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
  state: async () => read(await studentApp.me.state.$get(), accountSnapshot),
  sync: async (studentId: string, batch: LearnSyncBatch) =>
    read(await studentApp.me.sync.$post({ json: { studentId, batch } }), synced),
  export: async () => accountResponse(await studentApp.me.export.$get()),
  logout: async (studentId: string) =>
    accountResponse(await studentApp.me.logout.$post({ json: { studentId } })),
  delete: async (studentId: string) =>
    accountResponse(await studentApp.me.account.$delete({ json: { studentId } })),
}

export const learnQueries = {
  theme: queryOptions({
    queryKey: ['learn', 'theme'],
    initialData: () => LearnCabinetTheme.safeParse(window.__averraLearnTheme).data,
    queryFn: async () => read(await app.theme.$get(), LearnCabinetTheme),
  }),
  courses: queryOptions({
    queryKey: ['learn', 'courses'],
    queryFn: async () => read(await app.courses.$get(), LearnCabinetCatalog),
  }),
  course: (slug: string) =>
    queryOptions({
      queryKey: ['learn', 'course', slug],
      queryFn: async () => read(await course.$get({ param: { slug } }), LearnCourseOutline),
    }),
  studentCourse: (slug: string, studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'student-course', studentId, slug],
      queryFn: async () => read(await studentCourse.$get({ param: { slug } }), LearnCourseOutline),
      enabled: Boolean(studentId),
      gcTime: 0,
      refetchInterval: 30_000,
    }),
  lesson: (slug: string, id: string, studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'lesson', slug, id, studentId ?? 'public'],
      queryFn: async () => {
        const endpoint = studentId ? studentCourse.lessons[':id'] : lesson
        return read(await endpoint.$get({ param: { slug, id } }), LearnCabinetLesson)
      },
      ...(studentId && { gcTime: 0, refetchInterval: 30_000 }),
    }),
  products: (slug: string, enabled: boolean) =>
    queryOptions({
      queryKey: ['learn', 'products', slug],
      enabled,
      queryFn: async () =>
        read(await course.products.$get({ param: { slug }, query: {} }), LearnCabinetProducts),
    }),
  placement: (slug: string) =>
    queryOptions({
      queryKey: ['learn', 'placement', slug],
      queryFn: async () =>
        read(await course.placement.$get({ param: { slug } }), LearnCabinetPlacement),
    }),
}
