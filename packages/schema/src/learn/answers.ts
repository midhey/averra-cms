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

// Чем было 's или 'd, видно по следующему слову: has и had стоят перед причастием, is и would — нет.
// Причастия, совпадающие с начальной формой, подходят и после would («I'd put»)
const sameParticiples =
  'bet|bid|broadcast|burst|cast|come|become|cost|cut|forecast|hit|hurt|knit|let|put|quit|read|run|set|shed|shut|split|spread|thrust|wed'
const irregularParticiples =
  'arisen|awoken|been|beaten|begun|beheld|bent|bitten|blown|borne|bought|bound|broken|brought|built|burnt|caught|chosen|clung|crept|dealt|done|drawn|dreamt|driven|drunk|dug|eaten|fallen|felt|flown|flung|forbidden|forgiven|forgot|forgotten|fought|found|frozen|given|gone|got|gotten|ground|grown|had|heard|held|hidden|hung|kept|knelt|known|laid|lain|leant|leapt|learnt|left|lent|lit|lost|made|meant|met|mown|paid|proven|ridden|risen|rung|said|sat|sawn|seen|sent|sewn|shaken|shone|shot|shown|shrunk|slain|slept|slid|slung|smelt|sold|sought|sown|spat|spelt|spent|spilt|spoilt|spoken|sprung|spun|stolen|stood|strewn|striven|struck|strung|stuck|stung|stunk|sung|sunk|swept|swollen|sworn|swum|swung|taken|taught|thought|thrown|told|torn|trodden|understood|wept|woken|won|worn|wound|woven|written|wrung'
const prefixes = '(?:re|over|under|out|up|mis|un|fore?|with|in|inter|off|proof|type)?'
const sameParticiple = new RegExp(`^${prefixes}(?:${sameParticiples})$`)
const irregularParticiple = new RegExp(`^${prefixes}(?:${irregularParticiples})$`)
// Начальные формы и прилагательные, которые лишь оканчиваются на -ed
const notRegular =
  /(?:[nfswhcd]|bl|br|sp)eed$|^(?:embed|shred|red|bed|hundred|naked|wicked|sacred)$/
const participleOnly = (word: string) =>
  irregularParticiple.test(word) ||
  (/ed$/.test(word) && !notRegular.test(word) && !sameParticiple.test(word))
const participle = (word: string) => participleOnly(word) || sameParticiple.test(word)
// Наречия между сокращением и глаголом: «She's already arrived», «I'd never seen». Слово, которого
// здесь нет, считается самим глаголом, и раскрытие остаётся одно: «She's quite forgotten» без quite
// в списке читалось только как is, и верное has не засчитывалось
const adverb =
  /^(?:not|just|already|yet|never|ever|always|also|still|often|seldom|sometimes|almost|even|only|quite|now|then|once|twice|again|since|soon|long|first|last|all|both|each|half|thus|somehow|perhaps|maybe|indeed|however|therefore|though|instead|anyway|(?!(?:.*ply|rely|fly|bully|rally|family)$)\w+ly)$/
const questionWord = /^(?:what|where|who|how|when|why)$/

function verbAfter(words: readonly string[]) {
  return words.find((word) => !adverb.test(word)) ?? ''
}

function fullS(host: string, words: readonly string[]) {
  const next = verbAfter(words)
  if (!next) return ['is', 'has']
  if (/^(?:been|got|gotten|had)$/.test(next)) return ['has']
  // В вопросе перед причастием стоит подлежащее: «Where's your brother gone?»
  const perfect = participle(next) || (questionWord.test(host) && words.some(participle))
  return perfect ? ['is', 'has'] : ['is']
}

function fullD(host: string, words: readonly string[]) {
  const next = verbAfter(words)
  if (!next || next === 'rather' || questionWord.test(host)) return ['would', 'had']
  if (participleOnly(next) || /^(?:better|best|to|a|an|the|no)$/.test(next)) return ['had']
  return participle(next) ? ['would', 'had'] : ['would']
}

/**
 * Тире и дефисы перед числом. Знак числа остаётся («-3» и «3» — разные ответы), дефис внутри
 * («10-15») — разделитель. Тире с пробелами («5 - 3», «- 3») и дефис после слова («covid-19»,
 * «count-1») бывают и тем и другим: spaced решает, чем их считать. Точка или запятая дроби без
 * нуля («-.5») уходит вместе со знаком: дальше она всё равно станет пробелом
 */
function numberSigns(text: string, spaced: ' −' | ' ') {
  return text.replace(
    /(\s*)([-‐-―−])(\s*)[.,]?(?=\d)/g,
    (sign, left: string, dash: string, right: string, at: number) => {
      const before = text.slice(0, at)
      // Знак «−» вместо тире не ставят: в начале и после слова это минус, даже через пробел
      const minus = dash === '−'
      if (/[=<>≤≥≈≠+*/×÷([]$/.test(before)) return ' −'
      // Ответ целиком из числа — это число со знаком, а не реплика с тире
      if (!before && /^[\d\s.,]+[.!?…]*$/.test(text.slice(at + sign.length))) return ' −'
      if (!before || /[,;:]$/.test(before)) return right && !minus ? spaced : ' −'
      if (!left) return /\p{L}$/u.test(before) ? spaced : ' '
      if (minus && /\p{L}$/u.test(before)) return ' −'
      // «It is -3» — знак, а «x -3» может быть и вычитанием
      return !right && /[\p{L}']\p{L}[.!?…]*$/u.test(before) ? ' −' : spaced
    },
  )
}

function expansions(text: string): string[] {
  const source = text
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»"]/g, '')
    .trim()
  const signed = new Set([numberSigns(source, ' '), numberSigns(source, ' −')])
  let variants = Array.from(signed, (variant) => {
    let normalized = variant
      .replace(/[-‐-―.,!?;:()…]|−(?!\d)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      // Распознавание речи пишет знак и словом
      .replace(/(^| )(?:minus|минус) (?=\d)/g, '$1−')
    for (const [pattern, full] of shortForms) normalized = normalized.replace(pattern, full)
    return normalized
  })
  // Ограничиваем перебор для длинных фраз с неоднозначными сокращениями.
  for (const [pattern, full] of [
    [contractedS, fullS],
    [contractedD, fullD],
  ] as const) {
    for (let step = 0; step < 6 && variants.some((variant) => pattern.test(variant)); step++) {
      variants = variants.flatMap((variant) => {
        const found = pattern.exec(variant)
        if (!found) return [variant]
        const [short, host = ''] = found
        const start = variant.slice(0, found.index)
        const rest = variant.slice(found.index + short.length)
        const words = rest.split(' ').filter(Boolean)
        return full(host, words).map((verb) => `${start}${host} ${verb}${rest}`)
      })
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
