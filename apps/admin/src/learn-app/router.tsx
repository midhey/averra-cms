import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { ProfilePage } from './AccountPage'
import { AuthPage } from './AuthPage'
import { CatalogPage } from './CatalogPage'
import { CertificatePage } from './CertificatePage'
import { CourseOutlet, CoursePage } from './CoursePage'
import { HomePage } from './HomePage'
import { LearnLayout } from './LearnLayout'
import { LessonPage } from './LessonPage'
import { PlacementPage, PlacementResultPage } from './PlacementPage'
import { ProgressPage } from './ProgressPage'
import { CabinetUpdate, NotFound } from './View'
import { VocabPage } from './VocabPage'

const root = createRootRoute({ component: LearnLayout, notFoundComponent: NotFound })
const home = createRoute({ getParentRoute: () => root, path: '/', component: HomePage })
const catalog = createRoute({ getParentRoute: () => root, path: 'courses', component: CatalogPage })
const course = createRoute({
  getParentRoute: () => root,
  path: 'courses/$slug',
  component: (): ReactElement => <CourseOutlet slug={course.useParams<LearnRouter>().slug} />,
})
const outline = createRoute({ getParentRoute: () => course, path: '/', component: CoursePage })
const lesson = createRoute({
  getParentRoute: () => course,
  path: 'lessons/$id',
  component: (): ReactElement => <LessonPage id={lesson.useParams<LearnRouter>().id} />,
})
const placement = createRoute({
  getParentRoute: () => course,
  path: 'test',
  component: PlacementPage,
})
const result = createRoute({
  getParentRoute: () => course,
  path: 'test/result',
  component: PlacementResultPage,
})
const certificate = createRoute({
  getParentRoute: () => course,
  path: 'certificate/$moduleId',
  component: (): ReactElement => (
    <CertificatePage moduleId={certificate.useParams<LearnRouter>().moduleId} />
  ),
})
const courseCertificate = createRoute({
  getParentRoute: () => course,
  path: 'certificate',
  component: (): ReactElement => <CertificatePage />,
})
const vocab = createRoute({
  getParentRoute: () => root,
  path: 'vocab',
  validateSearch: ({ review }: Record<string, unknown>): { review?: true } =>
    review === true ? { review } : {},
  component: (): ReactElement => (
    <VocabPage reviewing={vocab.useSearch<LearnRouter>().review === true} />
  ),
})
const progress = createRoute({
  getParentRoute: () => root,
  path: 'progress',
  component: ProgressPage,
})
const authSearch = ({ next }: Record<string, unknown>): { next?: string } => ({
  next:
    typeof next === 'string' &&
    /^\/(?:pay\/[0-9a-fA-F-]{36}|courses\/[a-z0-9-]+\/(?:lessons\/[a-z0-9-]+|test\/result))$/.test(
      next,
    )
      ? next
      : undefined,
})
const login = createRoute({
  getParentRoute: () => root,
  path: 'login',
  validateSearch: authSearch,
  component: (): ReactElement => (
    <AuthPage intent="login" next={login.useSearch<LearnRouter>().next} />
  ),
})
const register = createRoute({
  getParentRoute: () => root,
  path: 'register',
  validateSearch: authSearch,
  component: (): ReactElement => (
    <AuthPage intent="register" next={register.useSearch<LearnRouter>().next} />
  ),
})
const profile = createRoute({ getParentRoute: () => root, path: 'profile', component: ProfilePage })

const routeTree = root.addChildren([
  home,
  catalog,
  course.addChildren([outline, lesson, placement, result, certificate, courseCertificate]),
  vocab,
  progress,
  login,
  register,
  profile,
])

/**
 * Роутер кабинета. Фабрика, а не готовый экземпляр: main.tsx создаёт один на страницу с браузерной
 * историей, а тесты — свой на тест с историей в памяти. Браузерная история подменяет методы
 * window.history и вешает слушатели, которые после теста никто не снимает, поэтому в тестах её не
 * берём. Модуль тесты импортируют статически: загрузка всех страниц кабинета уходит в сбор файла,
 * а не в таймаут теста
 */
export function createLearnRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    basepath: import.meta.env.DEV ? '/learn.html' : '/',
    scrollRestoration: true,
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: CabinetUpdate,
  })
}
export type LearnRouter = ReturnType<typeof createLearnRouter>
