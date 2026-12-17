import {
  LearnDay,
  LearnKey,
  LearnLessonProgress,
  LearnLevel,
  LearnPlacementResult,
  type LearnProgressImport,
  LearnSrsCard,
  LearnStudentState,
  learnMaxReviewInterval,
} from '@averra/schema'
import { z } from 'zod'
import { cardKey } from './srs'

const EnglishBookCard = LearnSrsCard.omit({ firstReviewedAt: true }).extend({
  id: z.string(),
  source: z.enum(['lesson', 'user']),
  interval: z.int().nonnegative(),
})

// Английский учебник хранил прогресс обоих курсов по ключам уроков в одном объекте.
// Оформление, отметки о рекламе и ошибки по темам кабинету для восстановления не нужны.
const EnglishBookState = LearnStudentState.omit({ courses: true, vocab: true }).extend({
  lessons: z.record(LearnKey, LearnLessonProgress),
  vocab: z.record(z.string(), EnglishBookCard),
  placement: z
    .object({ level: LearnLevel, skills: LearnPlacementResult.shape.skills, takenAt: LearnDay })
    .nullable(),
  levelsDone: z.partialRecord(LearnLevel, LearnDay),
})

const EnglishBookFile = z.union([
  z
    .object({ app: z.literal('englishbook'), state: EnglishBookState })
    .transform(({ state }) => state),
  EnglishBookState,
])

type EnglishBookCourses = Extract<LearnProgressImport, { format: 'englishbook' }>['courses']

// Адаптер формата EnglishBook: курсы сайта для основного курса и треков IT выбирает владелец.
export function englishBookProgress(
  json: unknown,
  target: EnglishBookCourses,
): LearnStudentState | undefined {
  const file = EnglishBookFile.safeParse(json)
  if (!file.success) return undefined
  const { lessons, vocab, placement, levelsDone, ...rest } = file.data
  const courses: LearnStudentState['courses'] = {}
  const main = Object.fromEntries(Object.entries(lessons).filter(([id]) => !id.startsWith('it-')))
  const it = Object.fromEntries(Object.entries(lessons).filter(([id]) => id.startsWith('it-')))
  const certificates = Object.fromEntries(
    Object.entries(levelsDone).map(([level, day]) => [level.toLowerCase(), day]),
  )
  if (target.main && (Object.keys(main).length || placement || Object.keys(certificates).length))
    courses[target.main] = { lessons: main, certificates, placement }
  if (target.it && Object.keys(it).length) {
    // Владелец может положить оба курса в один: тогда уроки IT дополняют основной курс.
    const shared = courses[target.it]
    courses[target.it] = shared
      ? { ...shared, lessons: { ...shared.lessons, ...it } }
      : { lessons: it, certificates: {}, placement: null }
  }

  return LearnStudentState.parse({
    ...rest,
    courses,
    vocab: Object.fromEntries(
      Object.values(vocab).map(({ id: _id, source: _source, ...card }) => [
        cardKey(card),
        {
          ...card,
          interval: Math.min(card.interval, learnMaxReviewInterval),
          // У попадающих в очередь повторений карточек должна быть дата первого повтора.
          // В старом файле есть только дата добавления и дата следующего повтора.
          firstReviewedAt: card.reps > 0 || card.lapses > 0 ? card.addedAt : undefined,
        },
      ]),
    ),
  })
}
