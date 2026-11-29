import { LearnStudentState } from '@averra/schema'
import { z } from 'zod'

export {
  initialLearnState as initialState,
  type LearnCourseProgress as CourseProgress,
  LearnDailyGoal as DailyGoal,
  type LearnPlacementResult as PlacementResult,
  type LearnSrsCard as SrsCard,
  LearnStudentName as StudentName,
  LearnStudentState as StudentState,
  learnMaxReviewInterval as maxReviewInterval,
} from '@averra/schema'

const ExportFile = z.object({
  app: z.literal('averra-learn'),
  exportedAt: z.iso.datetime(),
  state: LearnStudentState,
})

export function exportState(state: LearnStudentState) {
  return JSON.stringify(
    { app: 'averra-learn', exportedAt: new Date().toISOString(), state },
    null,
    2,
  )
}

export function importState(json: string): LearnStudentState | undefined {
  try {
    return ExportFile.parse(JSON.parse(json)).state
  } catch {
    return undefined
  }
}
