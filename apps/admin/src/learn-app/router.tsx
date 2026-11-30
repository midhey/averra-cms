import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { LoginPage, ProfilePage } from './AccountPage'
import { CatalogPage } from './CatalogPage'
import { CertificatePage } from './CertificatePage'
import { CourseOutlet, CoursePage } from './CoursePage'
import { LearnLayout } from './LearnLayout'
import { LessonPage } from './LessonPage'
import { PlacementPage, PlacementResultPage } from './PlacementPage'
import { ProgressPage } from './ProgressPage'
import { NotFound } from './View'
import { VocabPage } from './VocabPage'

const root = createRootRoute({ component: LearnLayout, notFoundComponent: NotFound })
const catalog = createRoute({ getParentRoute: () => root, path: '/', component: CatalogPage })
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
const vocab = createRoute({ getParentRoute: () => root, path: 'vocab', component: VocabPage })
const progress = createRoute({
  getParentRoute: () => root,
  path: 'progress',
  component: ProgressPage,
})
const login = createRoute({ getParentRoute: () => root, path: 'login', component: LoginPage })
const profile = createRoute({ getParentRoute: () => root, path: 'profile', component: ProfilePage })

export const router = createRouter({
  routeTree: root.addChildren([
    catalog,
    course.addChildren([outline, lesson, placement, result, certificate]),
    vocab,
    progress,
    login,
    profile,
  ]),
  basepath: import.meta.env.DEV ? '/learn.html' : '/',
  scrollRestoration: true,
  defaultNotFoundComponent: NotFound,
})
export type LearnRouter = typeof router
