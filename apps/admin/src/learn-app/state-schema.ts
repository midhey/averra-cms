import { LearnKey, LearnLevel, LearnPlacementSkill, LearnVocabItem } from '@averra/schema'
import { z } from 'zod'

const Day = z.iso.date()
const Count = z.int().nonnegative()
export const DailyGoal = z.int().min(1).max(300)
export const StudentName = z.string().max(80)
export const maxReviewInterval = 36_500

const SrsCard = LearnVocabItem.extend({
  word: z.string().trim().min(1),
  translation: z.string().trim().min(1),
  ef: z.number().min(1.3),
  interval: Count.max(maxReviewInterval),
  reps: Count,
  lapses: Count,
  due: Day,
  addedAt: Day,
  firstReviewedAt: Day.optional(),
})
export type SrsCard = z.infer<typeof SrsCard>

const PlacementResult = z.object({
  level: LearnLevel,
  skills: z.partialRecord(LearnPlacementSkill, LearnLevel),
  correct: Count,
  total: Count.min(1),
  takenAt: Day,
})
export type PlacementResult = z.infer<typeof PlacementResult>

const CourseProgress = z.object({
  lessons: z.record(LearnKey, z.object({ score: z.number().min(0).max(1), completedAt: Day })),
  certificates: z.record(LearnKey, Day),
  placement: PlacementResult.nullable(),
})
export type CourseProgress = z.infer<typeof CourseProgress>

export const StudentState = z.object({
  version: z.literal(1),
  courses: z.record(LearnKey, CourseProgress),
  vocab: z.record(z.string(), SrsCard),
  xp: Count,
  dailyGoal: DailyGoal,
  activity: z.record(Day, Count),
  streak: z.object({ current: Count, best: Count, lastDay: Day.nullable() }),
  achievements: z.record(LearnKey, Day),
  name: StudentName,
})
export type StudentState = z.infer<typeof StudentState>

export function initialState(): StudentState {
  return {
    version: 1,
    courses: {},
    vocab: {},
    xp: 0,
    dailyGoal: 30,
    activity: {},
    streak: { current: 0, best: 0, lastDay: null },
    achievements: {},
    name: '',
  }
}

const ExportFile = z.object({
  app: z.literal('averra-learn'),
  exportedAt: z.iso.datetime(),
  state: StudentState,
})

export function exportState(state: StudentState) {
  return JSON.stringify(
    { app: 'averra-learn', exportedAt: new Date().toISOString(), state },
    null,
    2,
  )
}

export function importState(json: string): StudentState | undefined {
  try {
    return ExportFile.parse(JSON.parse(json)).state
  } catch {
    return undefined
  }
}
