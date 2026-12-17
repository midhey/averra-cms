import { z } from 'zod'
import { LearnKey } from './common'

/**
 * Перенос прогресса ученика из файла другого приложения. Формат знает, какие курсы лежат в
 * файле, а в какие курсы сайта их положить, решает владелец: слаги у каждой установки свои.
 * Без настройки кабинет читает только собственную резервную копию
 */
export const LearnProgressImport = z
  .discriminatedUnion('format', [
    z.strictObject({
      format: z.literal('englishbook'),
      // EnglishBook держит в одном файле основной курс и треки IT (ключи уроков с it-).
      // Курс без слага при переносе пропускается, остальной прогресс переносится
      courses: z.strictObject({ main: LearnKey.optional(), it: LearnKey.optional() }),
    }),
  ])
  .meta({ title: 'Перенос прогресса из файла' })
export type LearnProgressImport = z.infer<typeof LearnProgressImport>
export type LearnProgressFormat = LearnProgressImport['format']
