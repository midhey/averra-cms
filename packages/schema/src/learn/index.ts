import { z } from 'zod'
import { Uuid } from '../id'
import { LearnKey } from './common'

export * from './answers'
export * from './authoring'
export * from './authoring-units'
export * from './blocks'
export * from './catalog'
export * from './common'
export * from './course'
export * from './exercises'
export * from './landing'
export * from './placement'
export * from './student'
export * from './student-sync'

export const LearnCourseParams = z.object({ slug: LearnKey })
export const LearnLogoParams = z.object({ mediaId: Uuid() })
export const LearnLessonParams = LearnCourseParams.extend({ id: LearnKey })
export const LearnSiteParams = z.object({ siteId: Uuid() })
export const LearnAdminCourseParams = LearnSiteParams.extend(LearnCourseParams.shape)
export const LearnAdminLessonParams = LearnSiteParams.extend(LearnLessonParams.shape)
export const LearnAdminRevisionParams = LearnAdminCourseParams.extend({ revisionId: Uuid() })
export const LearnAdminItemRevisionParams = LearnAdminLessonParams.extend({ revisionId: Uuid() })
export const LearnAdminStudentParams = LearnSiteParams.extend({ studentId: Uuid() })
export const LearnAdminAccessParams = LearnAdminStudentParams.extend({ accessId: Uuid() })
