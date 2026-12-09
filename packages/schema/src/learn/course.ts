import { z } from 'zod'
import { MediaId } from '../media'
import { isInternalPath } from '../url'
import { LearnBlock } from './blocks'
import { LearnAccess, LearnKey, LearnLevel } from './common'
import { LearnPlacementBank } from './placement'

export const LearnCourseModule = z.object({
  id: LearnKey,
  title: z.string().min(1),
  description: z.string(),
  level: LearnLevel.optional(),
  levelLabel: z.string().optional(),
})
export const LearnExerciseSet = z.enum(['basic', 'language'])
export type LearnExerciseSet = z.infer<typeof LearnExerciseSet>

export const LearnTutorFormPath = z
  .string()
  .trim()
  .max(2048)
  .refine(isInternalPath, 'Укажите путь к форме на сайте, например /zapis/#forma')

const courseModules = z.array(LearnCourseModule).superRefine((modules, ctx) => {
  const ids = new Set<string>()
  for (const [index, module] of modules.entries()) {
    if (ids.has(module.id)) {
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'Ключ модуля повторяется' })
    }
    ids.add(module.id)
  }
})

export const LearnCourseContent = z.object({
  title: z.string().min(1),
  description: z.string(),
  category: z
    .string()
    .trim()
    .max(40)
    .transform((value) => value || undefined)
    .optional()
    .meta({
      title: 'Категория',
      description:
        'Короткое имя группы для фильтра в каталоге: «Общий английский», «Для работы». Пусто — без фильтра',
    }),
  coverMediaId: MediaId.nullable().optional().meta({ title: 'Обложка' }),
  modules: courseModules.default([]),
  exerciseSets: z.array(LearnExerciseSet).min(1).default(['basic']),
  tutorFormPath: LearnTutorFormPath.optional(),
  cabinetIntro: z.string().trim().min(1).max(120).optional(),
  cabinetResume: z.string().trim().min(1).max(120).optional(),
})
export type LearnCourseContent = z.infer<typeof LearnCourseContent>

export const learnCourseCoverPath = (mediaId: string) => `/api/learn/app/course-cover/${mediaId}`

export const LearnUnitContent = z.object({
  title: z.string().min(1),
  description: z.string(),
  moduleId: LearnKey.optional(),
  kind: LearnKey.optional(),
})
export type LearnUnitContent = z.infer<typeof LearnUnitContent>

const LearnLessonOutline = z.object({
  id: LearnKey,
  title: z.string().min(1),
  topic: z.string().optional(),
  access: LearnAccess,
  granted: z.literal(true).optional(),
})

export const LearnUnitOutline = LearnUnitContent.extend({
  id: LearnKey,
  access: LearnAccess,
  lessons: z.array(LearnLessonOutline),
})
export type LearnUnitOutline = z.infer<typeof LearnUnitOutline>

export const LearnCourseOutline = LearnCourseContent.extend({
  slug: LearnKey,
  hasPlacement: z.boolean(),
  // Старые офлайн-копии оглавления ещё могут приходить без этих полей.
  placementQuestionCount: z.int().nonnegative().optional(),
  hasVocabulary: z.boolean().optional(),
  hasReference: z.boolean().optional(),
  referenceArticleCount: z.int().nonnegative().optional(),
  units: z.array(LearnUnitOutline),
})
export type LearnCourseOutline = z.infer<typeof LearnCourseOutline>

export const LearnLessonContent = z.object({
  title: z.string().min(1),
  topic: z.string().optional(),
  grammarRef: LearnKey.optional(),
  blocks: z.array(LearnBlock).superRefine((blocks, ctx) => {
    const ids = new Set<string>()
    const exercises = new Set<string>()
    for (const [index, block] of blocks.entries()) {
      if (ids.has(block.id)) {
        ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'Ключ блока повторяется' })
      }
      ids.add(block.id)
      if (block.type !== 'exercise') continue
      if (exercises.has(block.props.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'props', 'id'],
          message: 'Ключ упражнения повторяется',
        })
      }
      exercises.add(block.props.id)
    }
  }),
})
export type LearnLessonContent = z.infer<typeof LearnLessonContent>

export const LearnLesson = z.object({
  id: LearnKey,
  access: LearnAccess.optional(),
  content: LearnLessonContent,
})
export type LearnLesson = z.infer<typeof LearnLesson>

export const LearnUnit = z.object({
  id: LearnKey,
  access: LearnAccess.default('locked'),
  content: LearnUnitContent,
  lessons: z.array(LearnLesson),
})
export type LearnUnit = z.infer<typeof LearnUnit>

export const LearnCourse = z
  .object({
    slug: LearnKey,
    content: LearnCourseContent,
    units: z.array(LearnUnit),
  })
  .superRefine(({ content, units }, ctx) => {
    const moduleIds = new Set(content.modules.map(({ id }) => id))
    const unitIds = new Set<string>()
    const lessonIds = new Set<string>()
    for (const [index, unit] of units.entries()) {
      if (unitIds.has(unit.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['units', index, 'id'],
          message: 'Ключ юнита повторяется',
        })
      }
      unitIds.add(unit.id)
      if (unit.content.moduleId && !moduleIds.has(unit.content.moduleId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['units', index, 'content', 'moduleId'],
          message: 'Модуль курса не найден',
        })
      }
      for (const [lessonIndex, lesson] of unit.lessons.entries()) {
        if (lessonIds.has(lesson.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['units', index, 'lessons', lessonIndex, 'id'],
            message: 'Ключ урока повторяется',
          })
        }
        lessonIds.add(lesson.id)
      }
    }
  })
export type LearnCourse = z.infer<typeof LearnCourse>

export const LearnRevisionContent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('course'),
    position: z.int().min(0),
    content: LearnCourseContent,
    placement: LearnPlacementBank.nullable().optional(),
  }),
  z.object({
    type: z.literal('lesson'),
    position: z.int().min(0),
    unitId: LearnKey,
    access: LearnAccess.nullable(),
    content: LearnLessonContent,
  }),
])
export type LearnRevisionContent = z.infer<typeof LearnRevisionContent>

export const LearnUnitRevisionContent = z.object({
  type: z.literal('unit'),
  position: z.int().min(0),
  access: LearnAccess,
  content: LearnUnitContent,
})
export type LearnUnitRevisionContent = z.infer<typeof LearnUnitRevisionContent>
