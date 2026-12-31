import { z } from 'zod'
import { DraftVersion } from '../draft-version'
import { Uuid } from '../id'
import { LearnKey } from './common'
import { LearnReferenceParams } from './reference'
import { LearnPaymentParams, LearnProductParams } from './sales'

export * from './achievements'
export * from './answers'
export * from './audio'
export * from './authoring'
export * from './authoring-units'
export * from './blocks'
export * from './cabinet'
export * from './cabinet-nav'
export * from './cabinet-settings'
export * from './catalog'
export * from './common'
export * from './course'
export * from './exercises'
export * from './landing'
export * from './overview'
export * from './placement'
export * from './progress-import'
export * from './reference'
export * from './sales'
export * from './student'
export * from './student-sync'

export const LearnCourseParams = z.object({ slug: LearnKey })
export const LearnMediaParams = z.object({ mediaId: Uuid() })
export const LearnLogoParams = LearnMediaParams
export const LearnLessonParams = LearnCourseParams.extend({ id: LearnKey })
export const LearnSiteParams = z.object({ siteId: Uuid() })
export const LearnAdminCourseParams = LearnSiteParams.extend(LearnCourseParams.shape)
export const LearnAdminLessonParams = LearnSiteParams.extend(LearnLessonParams.shape)
export const LearnAdminReferenceParams = LearnAdminCourseParams.extend(LearnReferenceParams.shape)
export const LearnAdminRevisionParams = LearnAdminCourseParams.extend({ revisionId: Uuid() })
export const LearnAdminItemRevisionParams = LearnAdminLessonParams.extend({ revisionId: Uuid() })
export const LearnAdminStudentParams = LearnSiteParams.extend({ studentId: Uuid() })
export const LearnAdminAccessParams = LearnAdminStudentParams.extend({ accessId: Uuid() })
export const LearnAdminProductParams = LearnSiteParams.extend(LearnProductParams.shape)
export const LearnAdminPaymentParams = LearnSiteParams.extend(LearnPaymentParams.shape)
/**
 * Удаление юнита, на который (или на модуль которого) есть действующие платные доступы, или товары:
 * без `paid=confirm` и salesVersion сервер отвечает 409 с числами, чтобы владелец решил осознанно
 */
export const LearnUnitRemoveQuery = z.object({
  paid: z.literal('confirm').optional(),
  salesVersion: DraftVersion.optional(),
})
