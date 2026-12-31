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
    readonly singleValidationIssue = false,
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

const notModified = (response: LearnResponse) => response.status === 304
const revalidate = (etag?: string): { headers: Record<string, string> } => ({
  headers: etag ? { 'If-None-Match': etag } : {},
})

/**
 * Метки прошлых ответов кабинета: перезапрос с If-None-Match получает 304 без тела, и кабинет не
 * скачивает и не разбирает zod тот же урок или оглавление ещё раз. Только в памяти вкладки
 */
const validated = new Map<string, { etag: string; data: unknown }>()
const validatedLimit = 100

async function readFresh<T>(
  key: string,
  request: (options: ReturnType<typeof revalidate>) => Promise<LearnResponse>,
  schema: ZodType<T>,
): Promise<T> {
  const saved = validated.get(key)
  const response = await request(revalidate(saved?.etag))
  // Та же ссылка на данные: React Query не перерисует экран ради неизменного ответа
  if (saved && notModified(response)) return saved.data as T
  const data = await read(response, schema)
  validated.delete(key)
  const etag = response.headers.get('ETag')
  if (etag) {
    validated.set(key, { etag, data })
    const oldest = validated.keys().next().value
    if (validated.size > validatedLimit && oldest !== undefined) validated.delete(oldest)
  }
  return data
}

/** Тема, каталог и оглавление меняются публикацией: не перезапрашиваем их на каждом экране */
const publicStaleTime = 5 * 60_000
/** Личное оглавление и урок: опрос раз в 5 минут, на скрытой вкладке React Query его не ведёт */
const personalStaleTime = 60_000
const pollInterval = 5 * 60_000

/** Доступ перезапрашиваем к ближайшему окончанию срока, но не реже опроса */
function accessInterval(access: LearnCabinetAccess | undefined) {
  const now = Date.now()
  const ends = (access ?? []).flatMap(({ grants }) =>
    grants.flatMap(({ expiresAt }) => (expiresAt ? [Date.parse(expiresAt) - now] : [])),
  )
  const next = Math.min(...ends.filter((left) => left > 0))
  return Number.isFinite(next) ? Math.min(pollInterval, next + 1_000) : pollInterval
}

type AccountResult<R> = R extends { status: 200; json(): Promise<infer T> } ? T : never
// Гостю (cookie кабинета нет) сервер отвечает 200 и profile: null — без ошибки в консоли
const accountSnapshot = z.union([
  z.object({ profile: LearnStudentProfile, snapshot: LearnSyncSnapshot }),
  z.object({ profile: z.null() }),
])
// skipped — сколько записей пакета сервер пропустил; у прежнего API поля нет
const synced = z.object({ ok: z.literal(true), skipped: z.int().nonnegative().optional() })

async function accountResponse<R extends LearnResponse>(response: R): Promise<AccountResult<R>> {
  if (response.ok) return (await response.json()) as AccountResult<R>
  const problem = (await response.json().catch(() => undefined)) as
    | { error?: { code?: string; message?: string; issues?: { path: string; message: string }[] } }
    | undefined
  const issue = problem?.error?.issues?.[0]
  const retryAfter = Number(response.headers.get('Retry-After'))
  throw new LearnRequestError(
    response.status,
    issue?.message ?? problem?.error?.message ?? 'Не удалось выполнить запрос',
    issue?.path,
    Number.isFinite(retryAfter) ? Math.max(0, retryAfter) : 0,
    problem?.error?.code === 'validation' && problem.error.issues?.length === 1,
  )
}

export const accountProblem = (error: unknown) =>
  error instanceof LearnRequestError
    ? error.message
    : 'Не удалось связаться с кабинетом. Проверьте подключение и повторите попытку.'

export const learnAccount = {
  // Условия — те, что ученик видел: если товар с тех пор правили, сервер ответит 409
  checkout: async ({
    id,
    priceKopecks,
    durationDays,
    version,
    unit,
    lesson,
  }: Pick<CourseProducts['items'][number], 'id' | 'priceKopecks' | 'durationDays' | 'version'> & {
    unit: string
    lesson: string
  }) =>
    accountResponse(
      await studentApp.payments.$post({
        json: { productId: id, priceKopecks, durationDays, version, unit, lesson },
      }),
    ),
  requestCode: async (email: string) =>
    accountResponse(await studentApp.auth.request.$post({ json: { email } })),
  verifyCode: async (json: LearnCodeConfirmation) =>
    parse(await accountResponse(await studentApp.auth.verify.$post({ json })), LearnCodeResult),
  register: async (json: LearnRegistration) =>
    parse(
      await accountResponse(await studentApp.auth.register.$post({ json })),
      LearnStudentProfile,
    ),
  /** С меткой прошлого снимка: undefined — на сервере ничего не изменилось (304) */
  state: async (etag?: string) => {
    const response = await studentApp.me.state.$get(undefined, revalidate(etag))
    if (etag && notModified(response)) return undefined
    const state = await read(response, accountSnapshot)
    return { ...state, etag: response.headers.get('ETag') ?? undefined }
  },
  // Через accountResponse: на 429 кабинету нужен Retry-After, чтобы не повторять раньше срока
  sync: async (studentId: string, batch: LearnSyncBatch) =>
    parse(
      await accountResponse(await studentApp.me.sync.$post({ json: { studentId, batch } })),
      synced,
    ),
  export: async () => accountResponse(await studentApp.me.export.$get()),
  logout: async (studentId: string) =>
    accountResponse(await studentApp.me.logout.$post({ json: { studentId } })),
  delete: async (studentId: string) =>
    accountResponse(await studentApp.me.account.$delete({ json: { studentId } })),
}

export function readLesson(slug: string, id: string, studentId?: string) {
  const endpoint = studentId ? studentCourse.lessons[':id'] : lesson
  return readFresh(
    `lesson:${studentId ?? 'public'}:${slug}/${id}`,
    (options) => endpoint.$get({ param: { slug, id } }, options),
    LearnCabinetLesson,
  )
}

export const learnQueries = {
  theme: queryOptions({
    queryKey: ['learn', 'theme'],
    initialData: () => LearnCabinetTheme.safeParse(window.__averraLearnTheme).data,
    // Тему только что отдал theme.js: без отметки времени React Query сразу запросил бы её снова
    initialDataUpdatedAt: () => (window.__averraLearnTheme ? Date.now() : undefined),
    staleTime: publicStaleTime,
    queryFn: async () =>
      readFresh('theme', (options) => app.theme.$get(undefined, options), LearnCabinetTheme),
  }),
  courses: queryOptions({
    queryKey: ['learn', 'courses'],
    staleTime: publicStaleTime,
    queryFn: async () =>
      readFresh('courses', (options) => app.courses.$get(undefined, options), LearnCabinetCatalog),
  }),
  access: (studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'access', studentId],
      queryFn: async () =>
        readFresh(
          `access:${studentId}`,
          (options) => studentApp.me.access.$get(undefined, options),
          LearnCabinetAccess,
        ),
      enabled: Boolean(studentId),
      gcTime: 0,
      refetchInterval: (query) => accessInterval(query.state.data),
    }),
  course: (slug: string) =>
    queryOptions({
      queryKey: ['learn', 'course', slug],
      staleTime: publicStaleTime,
      queryFn: async () =>
        readFresh(
          `course:${slug}`,
          (options) => course.$get({ param: { slug } }, options),
          LearnCourseOutline,
        ),
    }),
  studentCourse: (slug: string, studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'student-course', studentId, slug],
      queryFn: async () =>
        readFresh(
          `student-course:${studentId}:${slug}`,
          (options) => studentCourse.$get({ param: { slug } }, options),
          LearnCourseOutline,
        ),
      enabled: Boolean(studentId),
      gcTime: 0,
      staleTime: personalStaleTime,
      refetchInterval: pollInterval,
    }),
  lesson: (slug: string, id: string, studentId?: string) =>
    queryOptions({
      queryKey: ['learn', 'lesson', slug, id, studentId ?? 'public'],
      queryFn: () => readLesson(slug, id, studentId),
      ...(studentId
        ? { gcTime: 0, staleTime: personalStaleTime, refetchInterval: pollInterval }
        : { staleTime: publicStaleTime }),
    }),
  products: (slug: string, enabled: boolean) =>
    queryOptions({
      queryKey: ['learn', 'products', slug],
      enabled,
      staleTime: publicStaleTime,
      queryFn: async () =>
        read(await course.products.$get({ param: { slug }, query: {} }), LearnCabinetProducts),
    }),
  placement: (slug: string) =>
    queryOptions({
      queryKey: ['learn', 'placement', slug],
      staleTime: publicStaleTime,
      queryFn: async () =>
        readFresh(
          `placement:${slug}`,
          (options) => course.placement.$get({ param: { slug } }, options),
          LearnCabinetPlacement,
        ),
    }),
}
