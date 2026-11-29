import type { LearnBlock } from './blocks'
import type { LearnExerciseSet, LearnLessonContent } from './course'
import type { LearnExerciseType } from './exercises'

export const learnBlockCatalog = {
  theory: {
    title: 'Теория',
    description: 'Объяснение темы. Поддерживает абзацы, списки и жирный текст.',
  },
  examples: { title: 'Примеры', description: 'Пары из примера и его перевода или пояснения.' },
  vocabulary: {
    title: 'Словарь',
    description: 'Слова с переводом, IPA в косых чертах и примером употребления.',
  },
  dialogue: {
    title: 'Диалог или текст',
    description: 'Реплики с переводом. Пустое имя говорящего обозначает авторский текст.',
  },
  summary: { title: 'Итог', description: 'Короткий список того, что нужно запомнить.' },
  phrases: { title: 'Готовые фразы', description: 'Пары из фразы и её перевода.' },
  sources: {
    title: 'Источники',
    description: 'Названия источников, ссылки HTTPS и условия использования.',
  },
} satisfies Record<Exclude<LearnBlock['type'], 'exercise'>, { title: string; description: string }>

export const learnExerciseCatalog = {
  choice: {
    title: 'Выбор ответа',
    set: 'basic',
    description: 'Один верный вариант. Индекс ответа начинается с 0.',
  },
  gap: {
    title: 'Заполнить пропуск',
    set: 'basic',
    description: 'Ровно один пропуск ___ и все допустимые заполнения.',
  },
  order: {
    title: 'Порядок слов',
    set: 'basic',
    description: 'Полное правильное предложение, допустимые перестановки и лишние слова.',
  },
  match: {
    title: 'Соответствие',
    set: 'basic',
    description: '3–6 однозначных пар. В каждой колонке элементы различаются.',
  },
  reading: {
    title: 'Чтение',
    set: 'basic',
    description: 'Текст с вопросами. Индекс правильного варианта начинается с 0.',
  },
  listen: {
    title: 'Аудирование',
    set: 'language',
    description: 'Браузер озвучивает audio. Индекс правильного варианта начинается с 0.',
  },
  dictation: {
    title: 'Диктант',
    set: 'language',
    description: 'Короткая фраза для озвучки и допустимые варианты записи.',
  },
  speak: {
    title: 'Произношение',
    set: 'language',
    description: 'Короткая фраза для чтения вслух и её перевод.',
  },
} satisfies Record<LearnExerciseType, { title: string; set: LearnExerciseSet; description: string }>

export function learnExerciseSetIssues(
  content: LearnLessonContent,
  sets: readonly LearnExerciseSet[],
) {
  return content.blocks.flatMap((block, index) => {
    if (block.type !== 'exercise' || sets.includes(learnExerciseCatalog[block.props.type].set))
      return []
    const { title } = learnExerciseCatalog[block.props.type]
    return [
      {
        path: `content.blocks.${index}.props.type`,
        message: `Тип «${title}» не включён в наборы упражнений курса`,
      },
    ]
  })
}
