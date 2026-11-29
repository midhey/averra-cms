import { z } from 'zod'
import { LearnAccess, LearnKey } from './common'
import { LearnCourseContent, LearnLessonContent, LearnUnitContent } from './course'
import { LearnPlacementQuestions } from './placement'

export const LearnCourseDraft = z.object({ content: LearnCourseContent })
export const LearnCreateCourse = LearnCourseDraft.extend({ slug: LearnKey })
export const LearnCreateUnit = z.object({ id: LearnKey, content: LearnUnitContent })
export const LearnUnitDraft = LearnCreateUnit.omit({ id: true }).extend({ access: LearnAccess })
export const LearnLessonDraft = z.object({ content: LearnLessonContent })
export const LearnCreateLesson = LearnLessonDraft.extend({ id: LearnKey })
export const LearnLessonAccess = z.enum([...LearnAccess.options, 'inherit'])
export type LearnLessonAccess = z.infer<typeof LearnLessonAccess>
export const LearnLessonAccessDraft = z.object({ access: LearnLessonAccess })

export const LearnDraftOrder = z.object({
  ids: z.array(LearnKey).refine((ids) => new Set(ids).size === ids.length, 'Ключи повторяются'),
})

export const LearnPlacementDraft = z.object({ questions: LearnPlacementQuestions })
