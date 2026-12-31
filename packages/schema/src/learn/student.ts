import { z } from 'zod'
import { Uuid } from '../id'
import { MailAddress, MailUrl } from '../mail'
import { LearnVocabItem } from './blocks'
import { LearnKey, LearnLevel } from './common'
import { LearnOverviewContactFilter, LearnOverviewPeriod } from './overview'
import { LearnPlacementSkill } from './placement'

export const LearnDay = z.iso.date()
const Timestamp = z.iso.datetime({ precision: 3 })
const Count = z.int().nonnegative()
export const LearnDailyGoal = Count.min(1).max(300)
export const LearnStudentName = z.string().max(80)
export const learnMaxReviewInterval = 36_500
export const learnAttemptRetentionDays = { min: 7, max: 1825, default: 180 } as const

export const LearnSrsCard = LearnVocabItem.extend({
  word: z.string().trim().min(1),
  translation: z.string().trim().min(1),
  ef: z.number().min(1.3),
  interval: Count.max(learnMaxReviewInterval),
  reps: Count,
  lapses: Count,
  due: LearnDay,
  addedAt: LearnDay,
  firstReviewedAt: LearnDay.optional(),
})
export type LearnSrsCard = z.infer<typeof LearnSrsCard>

export const LearnPlacementResult = z
  .object({
    level: LearnLevel,
    skills: z.partialRecord(LearnPlacementSkill, LearnLevel),
    // В экспорте EnglishBook есть уровни, но нет количества ответов.
    correct: Count.optional(),
    total: Count.min(1).optional(),
    takenAt: LearnDay,
  })
  .refine(
    ({ correct, total }) => (correct === undefined) === (total === undefined),
    'Укажите оба количества ответов',
  )
export type LearnPlacementResult = z.infer<typeof LearnPlacementResult>

export const LearnLessonProgress = z.object({
  score: z.number().min(0).max(1),
  completedAt: LearnDay,
  /** День первого зачёта, если он отличается от первого завершения */
  passedAt: LearnDay.optional(),
})
export type LearnLessonProgress = z.infer<typeof LearnLessonProgress>

const LearnCourseDetails = z.object({
  certificates: z.record(LearnKey, LearnDay),
  placement: LearnPlacementResult.nullable(),
})
export type LearnCourseDetails = z.infer<typeof LearnCourseDetails>

export const LearnCourseProgress = LearnCourseDetails.extend({
  lessons: z.record(LearnKey, LearnLessonProgress),
})
export type LearnCourseProgress = z.infer<typeof LearnCourseProgress>

export const LearnStudentState = z.object({
  version: z.literal(1),
  courses: z.record(LearnKey, LearnCourseProgress),
  vocab: z.record(z.string(), LearnSrsCard),
  xp: Count,
  dailyGoal: LearnDailyGoal,
  activity: z.record(LearnDay, Count),
  streak: z.object({ current: Count, best: Count, lastDay: LearnDay.nullable() }),
  achievements: z.record(LearnKey, LearnDay),
  name: LearnStudentName,
})
export type LearnStudentState = z.infer<typeof LearnStudentState>

export const learnDefaultGoal = 30
export const learnPassScore = 0.6

export function initialLearnState(): LearnStudentState {
  return {
    version: 1,
    courses: {},
    vocab: {},
    xp: 0,
    dailyGoal: learnDefaultGoal,
    activity: {},
    streak: { current: 0, best: 0, lastDay: null },
    achievements: {},
    name: '',
  }
}

const Email = MailAddress.transform((value) => value.toLowerCase())
export const LearnEmailRequest = z.strictObject({ email: Email })
export const LearnOtpCode = z.string().regex(/^\d{6}$/, 'Введите шесть цифр из письма')
const EnrollmentName = LearnStudentName.trim()
  .refine((name) => !/[\p{Cc}]/u.test(name), 'Имя должно быть в одну строку')
  .optional()
const EmailCode = LearnEmailRequest.extend({ code: LearnOtpCode })
export const LearnCodeVerification = EmailCode.extend({
  name: EnrollmentName,
  consent: z.boolean().optional(),
})
export type LearnCodeVerification = z.infer<typeof LearnCodeVerification>
const LearnAuthIntent = z.enum(['login', 'register'])
export const LearnCodeConfirmation = EmailCode.extend({ intent: LearnAuthIntent })
export type LearnCodeConfirmation = z.infer<typeof LearnCodeConfirmation>
export const LearnVerifyRequest = z.union([LearnCodeConfirmation, LearnCodeVerification])
export type LearnVerifyRequest = z.infer<typeof LearnVerifyRequest>
const RegistrationConfirmation = z.string().regex(/^[a-f0-9]{64}$/, 'Запросите новый код из письма')
export const LearnRegistration = LearnEmailRequest.extend({
  intent: LearnAuthIntent,
  confirmation: RegistrationConfirmation,
  name: EnrollmentName,
  consent: z.literal(true, 'Отметьте согласие на обработку персональных данных'),
})
export type LearnRegistration = z.infer<typeof LearnRegistration>
export const LearnRegistrationRequired = z.object({
  status: z.literal('registration_required'),
  confirmation: RegistrationConfirmation,
  name: LearnStudentName.optional(),
  policyUrl: MailUrl,
})
export type LearnRegistrationRequired = z.infer<typeof LearnRegistrationRequired>
export const learnConsentText = 'Я согласен на обработку персональных данных по политике сайта'
export const learnRegistrationConsent = [
  'Даю согласие на обработку персональных данных по ',
  'политике',
  ' этого сайта',
] as const

const StampedGoal = z.object({ value: LearnDailyGoal, updatedAt: Timestamp })
const StampedName = z.object({ value: LearnStudentName, updatedAt: Timestamp })
const LessonRef = z.object({ course: LearnKey, lesson: LearnKey })
const WordChange = z.object({
  key: z.string().min(1),
  card: LearnSrsCard.nullable(),
  updatedAt: Timestamp,
})
const AttemptAnswer = z.union([z.string().max(10_000), Count, z.array(Count).max(200)])
export const LearnAttempt = LessonRef.extend({
  id: Uuid(),
  exercise: LearnKey,
  answeredAt: Timestamp,
  answer: AttemptAnswer,
  correct: z.boolean(),
})
export type LearnAttempt = z.infer<typeof LearnAttempt>

export const learnBatchSize = 50
export const learnBatchBytes = 512 * 1024

export const LearnSyncBatch = z.strictObject({
  id: Uuid(),
  /**
   * Перенос готового прогресса (гостевой режим, файл EnglishBook или резервная копия): даты
   * уроков в нём старые, поэтому доступ к закрытому уроку проверяется на сейчас, а не на день
   * прохождения — иначе купивший курс и переехавший терял бы всё пройденное до покупки.
   * 'file' — перенос файла, то есть снимка, который уже могли загрузить на другом устройстве: опыт
   * и активность в нём — итог, а не прибавка, и сводятся с аккаунтом по большему значению
   */
  imported: z.union([z.literal(true), z.literal('file')]).optional(),
  lessons: z.array(LessonRef.extend(LearnLessonProgress.shape)).max(learnBatchSize).optional(),
  courses: z
    .array(LearnCourseDetails.extend({ course: LearnKey }))
    .max(learnBatchSize)
    .optional(),
  vocab: z.array(WordChange).max(learnBatchSize).optional(),
  attempts: z.array(LearnAttempt).max(learnBatchSize).optional(),
  stats: z
    .strictObject({
      xp: Count.max(1_000_000_000).optional(),
      activity: z
        .array(z.tuple([LearnDay, Count.max(1_000_000_000)]))
        .max(learnBatchSize)
        .optional(),
      bestStreak: Count.optional(),
      achievements: z
        .array(z.tuple([LearnKey, LearnDay]))
        .max(learnBatchSize)
        .optional(),
      dailyGoal: StampedGoal.optional(),
      name: StampedName.optional(),
    })
    .optional(),
})
export type LearnSyncBatch = z.infer<typeof LearnSyncBatch>
export const LearnSessionAction = z.strictObject({ studentId: Uuid() })
export const LearnSyncRequest = LearnSessionAction.extend({ batch: LearnSyncBatch })

export const LearnSyncSnapshot = z.object({
  state: LearnStudentState,
  vocabUpdatedAt: z.record(z.string(), Timestamp),
  dailyGoalUpdatedAt: Timestamp.nullable(),
  nameUpdatedAt: Timestamp.nullable(),
})
export type LearnSyncSnapshot = z.infer<typeof LearnSyncSnapshot>

export const LearnStudentProfile = z.object({ id: Uuid(), email: Email, name: LearnStudentName })
export type LearnStudentProfile = z.infer<typeof LearnStudentProfile>
export const LearnCodeResult = z.union([LearnStudentProfile, LearnRegistrationRequired])

const LearnStudentSearch = z.object({
  q: z.string().trim().max(254).optional(),
  course: LearnKey.optional(),
  period: LearnOverviewPeriod.optional(),
})
export const LearnStudentListQuery = LearnStudentSearch.extend({
  filter: z.enum(['all', 'access', 'invited', ...LearnOverviewContactFilter.options]).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
})
export type LearnStudentListQuery = z.infer<typeof LearnStudentListQuery>
export const LearnStudentContactQuery = LearnStudentSearch.omit({ q: true }).extend({
  filter: LearnOverviewContactFilter,
})
export type LearnStudentContactQuery = z.infer<typeof LearnStudentContactQuery>
export const learnStudentsPageSize = 25

const GrantCourse = z.object({ course: LearnKey, expiresAt: Timestamp.nullable() })
export const LearnGrantAccess = z.discriminatedUnion('target', [
  GrantCourse.extend({ target: z.literal('course') }),
  GrantCourse.extend({ target: z.literal('module'), module: LearnKey }),
  GrantCourse.extend({ target: z.literal('unit'), unit: LearnKey }),
  GrantCourse.extend({ target: z.literal('lesson'), lesson: LearnKey }),
])
export type LearnGrantAccess = z.infer<typeof LearnGrantAccess>

export const LearnInviteStudent = LearnEmailRequest.extend({
  name: EnrollmentName,
  grant: LearnGrantAccess.optional(),
})
export type LearnInviteStudent = z.infer<typeof LearnInviteStudent>

export const LearnExtendAccess = z.object({ expiresAt: Timestamp.nullable() })
