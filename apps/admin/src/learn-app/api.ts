import type { AppType } from '@averra/api'
import {
  LearnCabinetAccess,
  LearnCabinetCatalog,
  LearnCabinetLesson,
  LearnCabinetPlacement,
  LearnCabinetProducts,
  LearnCabinetTheme,
  type LearnCodeConfirmation,
  LearnCodeResult,
  LearnCourseOutline,
  type LearnRegistration,
  LearnStudentProfile,
  type LearnSyncBatch,
  LearnSyncSnapshot,
} from '@averra/schema'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { hc } from 'hono/client'
import { type ZodType, z } from 'zod'
import { achievementDefinitions } from './progress'

declare global {
  interface Window {
    __averraLearnTheme?: unknown
  }
}

export function useCabinetAchievements() {
  const { data } = useQuery(learnQueries.theme)
  return achievementDefinitions(data)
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
    readonly field?: string,
    readonly retryAfter = 0,
  ) {
    super(message)
  }
}

export class LearnVersionError extends Error {
  constructor() {
    super('Ответ сервера несовместим с этой версией кабинета')
  }
}

type LearnResponse = { ok: boolean; status: number; headers: Headers; json(): Promise<unknown> }

async function read<T>(response: LearnResponse, schema: ZodType<T>): Promise<T> {
  if (!response.ok) throw new LearnRequestError(response.status)
  return parse(await response.json().catch(() => undefined), schema)
}

function parse<T>(body: unknown, schema: ZodType<T>): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new LearnVersionError()
  return parsed.data
}

type AccountResult<R> = R extends { status: 200; json(): Promise<infer T> } ? T : never
// Гостю (cookie кабинета нет) сервер отвечает 200 и profile: null — без ошибки в консоли
const accountSnapshot = z.union([
  z.object({ profile: LearnStudentProfile, snapshot: LearnSyncSnapshot }),
  z.object({ profile: z.null() }),
])
const synced = z.object({ ok: z.literal(true) })

async function accountResponse<R extends LearnResponse>(response: R): Promise<AccountResult<R>> {
  if (response.ok) return (await response.json()) as AccountResult<R>
  const problem = (await response.json().catch(() => undefined)) as
    | { error?: { message?: string; issues?: { path: string; message: string }[] } }
    | undefined
  const issue = problem?.error?.issues?.[0]
  const retryAfter = Number(response.headers.get('Retry-After'))
  throw new LearnRequestError(
    response.status,
    issue?.message ?? problem?.error?.message ?? 'Не удалось выполнить запрос',
    issue?.path,
    Number.isFinite(retryAfter) ? Math.max(0, retryAfter) : 0,
  )
}

export const accountProblem = (error: unknown) =>
  error instanceof LearnRequestError
    ? error.message
    : 'Не удалось связаться с кабинетом. Проверьте подключение и повторите попытку.'

export const learnAccount = {
  checkout: async (productId: string) =>
    accountResponse(await studentApp.payments.$post({ json: { productId } })),
  requestCode: async (email: string) =>
    accountResponse(await studentApp.auth.request.$post({ json: { email } })),
  verifyCode: async (json: LearnCodeConfirmation) =>
    parse(await accountResponse(await studentApp.auth.verify.$post({ json })), LearnCodeResult),
  register: async (json: LearnRegistration) =>
    parse(
      await accountResponse(await studentApp.auth.register.$post({ json })),
      LearnStudentProfile,
    ),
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
  access: (studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'access', studentId],
      queryFn: async () => read(await studentApp.me.access.$get(), LearnCabinetAccess),
      enabled: Boolean(studentId),
      gcTime: 0,
      refetchInterval: 30_000,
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
