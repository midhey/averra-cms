import type { LearnExercise } from './exercises'

const shortForms = [
  [/\bca(?:n't|n not)\b/g, 'cannot'],
  [/\bwon't\b/g, 'will not'],
  [/\bshan't\b/g, 'shall not'],
  [/\bain't\b/g, 'am not'],
  [/\blet's\b/g, 'let us'],
  [/n't\b/g, ' not'],
  [/'m\b/g, ' am'],
  [/'re\b/g, ' are'],
  [/'ve\b/g, ' have'],
  [/'ll\b/g, ' will'],
] as const

// У этих слов 's бывает сокращением is или has. В остальных случаях сохраняем притяжательное 's.
const sHosts =
  'it|he|she|that|what|there|here|who|where|how|when|why|this|everything|nothing|something|everyone|someone|nobody'
const contractedS = new RegExp(`\\b(${sHosts})'s\\b`)
const contractedD = /\b(\w+)'d\b/

function expansions(text: string): string[] {
  let normalized = text
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»"]/g, '')
    .replace(/[-‐-―.,!?;:()…]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  for (const [pattern, full] of shortForms) normalized = normalized.replace(pattern, full)

  let variants = [normalized]
  // Ограничиваем перебор для длинных фраз с неоднозначными сокращениями.
  for (const [pattern, first, second] of [
    [contractedS, '$1 is', '$1 has'],
    [contractedD, '$1 would', '$1 had'],
  ] as const) {
    for (let step = 0; step < 6 && variants.some((variant) => pattern.test(variant)); step++) {
      variants = variants.flatMap((variant) =>
        pattern.test(variant)
          ? [variant.replace(pattern, first), variant.replace(pattern, second)]
          : [variant],
      )
    }
  }
  return variants
}

function acceptedText(input: unknown, accepted: readonly string[]) {
  if (typeof input !== 'string') return false
  const variants = new Set(expansions(input).filter(Boolean))
  return accepted.some((answer) => expansions(answer).some((variant) => variants.has(variant)))
}

const subordinateClause =
  /^(If|When|Unless|As soon as|Before|After|Until|While|Although|Because|Once|In case|As long as)\s+(.+?),\s+(.+?)([.?!])$/i

function orderAnswers(answer: string, alternatives: readonly string[] = []) {
  const clause = subordinateClause.exec(answer)
  if (!clause) return [answer, ...alternatives]
  const [, conjunction, subordinate, main, punctuation] = clause
  return [answer, ...alternatives, `${main} ${conjunction} ${subordinate}${punctuation}`]
}

/** Доля слов образца, которые распознал браузер. Повтор слова в образце требует ещё одного совпадения. */
export function learnSpeechScore(phrase: string, transcript: string) {
  const [expected, ...variants] = expansions(phrase)
  if (!expected) return 0
  const heard = expansions(transcript)
  const exact = new Set(heard)
  if ([expected, ...variants].some((variant) => exact.has(variant))) return 1

  const words = expected.split(' ')
  const remaining = new Map<string, number>()
  for (const word of (heard[0] ?? '').split(' ')) {
    remaining.set(word, (remaining.get(word) ?? 0) + 1)
  }
  let matches = 0
  for (const word of words) {
    const count = remaining.get(word) ?? 0
    if (count === 0) continue
    remaining.set(word, count - 1)
    matches++
  }
  return matches / words.length
}

function matchingIndexes(value: unknown, expected: readonly number[]) {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    expected.every((answer, index) => value[index] === answer)
  )
}

/** Ответы выбора — индексы с нуля, соответствия и чтения — массив индексов в порядке задания. */
export function checkLearnAnswer(exercise: LearnExercise, answer: unknown): boolean {
  switch (exercise.type) {
    case 'choice':
    case 'listen':
      return answer === exercise.answer
    case 'gap':
      return acceptedText(answer, exercise.answers)
    case 'order':
      return acceptedText(answer, orderAnswers(exercise.answer, exercise.alternatives))
    case 'match':
      return matchingIndexes(
        answer,
        exercise.pairs.map((_, index) => index),
      )
    case 'dictation':
      return acceptedText(answer, [exercise.audio, ...(exercise.alternatives ?? [])])
    case 'speak':
      return typeof answer === 'string' && learnSpeechScore(exercise.phrase, answer) >= 0.7
    case 'reading':
      return matchingIndexes(
        answer,
        exercise.questions.map((question) => question.answer),
      )
  }
}
