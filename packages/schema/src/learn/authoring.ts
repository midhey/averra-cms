import { z } from 'zod'
import { DraftVersion } from '../draft-version'
import { LearnAccess, LearnKey } from './common'
import { LearnCourseContent, LearnLessonContent, LearnUnitContent } from './course'
import { LearnPlacementQuestions } from './placement'

export const LearnCourseDraft = z.object({ content: LearnCourseContent })
export const LearnCreateCourse = LearnCourseDraft.extend({ slug: LearnKey })
export const LearnCreateUnit = z.object({ id: LearnKey, content: LearnUnitContent })
export const LearnUnitDraft = LearnCreateUnit.omit({ id: true }).extend({ access: LearnAccess })
export const LearnLessonDraft = z
  .object({ content: LearnLessonContent })
  .superRefine(({ content }, ctx) => {
    for (const [index, block] of content.blocks.entries()) {
      if (block.type !== 'exercise') continue
      const exercise = block.props
      const checkPrompt = (prompt: string, path: (string | number)[]) => {
        if (!prompt.trim()) ctx.addIssue({ code: 'custom', path, message: 'Заполните задание' })
      }
      const path = ['content', 'blocks', index, 'props']
      if ('prompt' in exercise) checkPrompt(exercise.prompt, [...path, 'prompt'])
      if (exercise.type === 'reading') {
        for (const [number, question] of exercise.questions.entries())
          checkPrompt(question.prompt, [...path, 'questions', number, 'prompt'])
      }
    }
  })
export const LearnCreateLesson = LearnLessonDraft.safeExtend({ id: LearnKey })
/**
 * Ревизия черновика урока, которую видел редактор (draftRevision из ответа API). API сверяет её
 * при сохранении и публикации: черновик, который поменяли в другом месте, молча не затирается и
 * непрочитанным на сайт не уходит. Без ревизии — запись без сверки (скрипты); токену API она
 * обязательна, MCP присылает её всегда
 */
export const LearnDraftRevision = z.int().nonnegative()
export const LearnLessonSave = LearnLessonDraft.safeExtend({
  revision: LearnDraftRevision.optional(),
})
export const LearnLessonAccess = z.enum([...LearnAccess.options, 'inherit'])
export type LearnLessonAccess = z.infer<typeof LearnLessonAccess>
/**
 * Публикация урока: ревизия черновика и доступ из черновика, которые видел человек. Доступ меняют
 * отдельно от текста, и ревизия о нём не говорит. Тело можно не присылать
 */
export const LearnLessonPublish = z.object({
  revision: LearnDraftRevision.optional(),
  access: LearnLessonAccess.optional(),
  unitAccess: LearnAccess.optional(),
})
/** Возврат версии урока в черновик: ревизия черновика, поверх которого возвращают */
export const LearnLessonRestore = z.object({ revision: LearnDraftRevision.optional() })
/**
 * Что видел человек перед «Опубликовать правки» курса или юнита: версии уроков (содержимое, доступ
 * и порядок) и юнитов из оглавления, версии настроек курса и банка теста. Изменившееся после — 409
 * draft_changed со списком, ничего не опубликовано. Урок или юнит, которого нет в списке (его
 * создали после), тоже считается изменившимся. Число у урока — ревизия черновика (draftRevision):
 * так присылают вкладки прежней версии админки. API просит их обновить оглавление
 */
export const LearnPublishSeen = z.object({
  lessons: z.record(LearnKey, z.union([DraftVersion, LearnDraftRevision])),
  units: z.record(LearnKey, DraftVersion),
  /** Юниты курса по порядку: публикация курса применяет и его */
  order: z.array(LearnKey).optional(),
  course: DraftVersion.optional(),
  placement: DraftVersion.optional(),
})
export type LearnPublishSeen = z.infer<typeof LearnPublishSeen>
/**
 * Тело публикации курса и юнита: seen можно не присылать (скрипты) — тогда без сверки, как раньше.
 * Юнит уходит из модуля с действующими платными доступами: без `paid: 'confirm'` и salesVersion — 409 paid_access
 * с числом, чтобы владелец решил осознанно
 */
export const LearnPublishDraft = z.object({
  seen: LearnPublishSeen.optional(),
  paid: z.literal('confirm').optional(),
  salesVersion: DraftVersion.optional(),
})
/**
 * Возврат версии курса из истории: version — версия настроек курса на экране (draftVersion из
 * оглавления), bankVersion — версия банка теста на экране. Банк из снимка возвращается только при
 * совпавшей bankVersion; снимок без банка банк не трогает
 */
export const LearnCourseRestoreQuery = z.object({
  version: DraftVersion.optional(),
  bankVersion: DraftVersion.optional(),
})
/** Что стало с банком теста при возврате курса: вернули, снимок без банка, банк изменили */
export const LearnRestoredPlacement = z.enum(['restored', 'untouched', 'kept'])
export type LearnRestoredPlacement = z.infer<typeof LearnRestoredPlacement>
export const LearnLessonAccessDraft = z.object({ access: LearnLessonAccess })

export const LearnDraftOrder = z.object({
  ids: z.array(LearnKey).refine((ids) => new Set(ids).size === ids.length, 'Ключи повторяются'),
})

export const LearnPlacementDraft = z.object({ questions: LearnPlacementQuestions })
