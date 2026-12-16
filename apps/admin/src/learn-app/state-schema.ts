import { type LearnProgressImport, LearnStudentState } from '@averra/schema'
import { z } from 'zod'
import { foreignProgress } from './progress-import'

export {
  initialLearnState as initialState,
  type LearnCourseProgress as CourseProgress,
  LearnDailyGoal as DailyGoal,
  type LearnPlacementResult as PlacementResult,
  type LearnSrsCard as SrsCard,
  LearnStudentName as StudentName,
  LearnStudentState as StudentState,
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

// Своя резервная копия читается всегда, файл другого приложения — по настройке кабинета.
export function importState(
  json: string,
  progressImport?: LearnProgressImport,
): LearnStudentState | undefined {
  try {
    const raw: unknown = JSON.parse(json)
    const native = ExportFile.safeParse(raw)
    return native.success ? native.data.state : foreignProgress(raw, progressImport)
  } catch {
    return undefined
  }
}
