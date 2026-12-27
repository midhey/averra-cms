// Основа русского слова по алгоритму Snowball (snowballstem.org, russian.sbl): «ванной», «ванную» и
// «ванная» дают одну основу. Свой файл, а не пакет: алгоритм давно не меняется и целиком здесь.
// На входе — слово строчными буквами с «е» вместо «ё»

const VOWEL = /[аеиоуыэюя]/

/** Окончания; afterA — только после «а» или «я», саму букву не трогаем */
type Endings = { any: readonly string[]; afterA?: readonly string[] }

const list = (text: string) => text.split(' ')

const PERFECTIVE: Endings = {
  afterA: list('в вши вшись'),
  any: list('ив ивши ившись ыв ывши ывшись'),
}
const REFLEXIVE: Endings = { any: list('ся сь') }
const ADJECTIVE: Endings = {
  any: list('ее ие ые ое ими ыми ей ий ый ой ем им ым ом его ого ему ому их ых ую юю ая яя ою ею'),
}
const PARTICIPLE: Endings = { afterA: list('ем нн вш ющ щ'), any: list('ивш ывш ующ') }
const VERB: Endings = {
  afterA: list('ла на ете йте ли й л ем н ло но ет ют ны ть ешь нно'),
  any: list(
    'ила ыла ена ейте уйте ите или ыли ей уй ил ыл им ым ен ило ыло ено ят ует уют ит ыт ены ить ыть ишь ую ю',
  ),
}
const NOUN: Endings = {
  any: list(
    'а ев ов ие ье е иями ями ами еи ии и ией ей ой ий й иям ям ием ем ам ом о у ах иях ях ы ь ию ью ю ия ья я',
  ),
}
const I: Endings = { any: ['и'] }
const DERIVATIONAL: Endings = { any: list('ост ость') }
const SUPERLATIVE: Endings = { any: list('ейш ейше') }
const SOFT: Endings = { any: ['ь'] }

const longestFirst = ({ any, afterA = [] }: Endings) =>
  [
    ...any.map((ending) => ({ ending, afterA: false })),
    ...afterA.map((ending) => ({ ending, afterA: true })),
  ].sort((a, b) => b.ending.length - a.ending.length)

/**
 * Снимает окончание, если оно целиком лежит в области region. Берётся самое длинное из
 * подходящих: не прошло условие «после а или я» — короче уже не ищем, так устроен Snowball
 */
function remover(endings: Endings) {
  const ordered = longestFirst(endings)
  return (word: string, region: number): string | undefined => {
    const found = ordered.find(
      ({ ending }) => word.endsWith(ending) && word.length - ending.length >= region,
    )
    if (!found) return undefined
    const end = word.length - found.ending.length
    if (found.afterA && !(end - 1 >= region && /[ая]/.test(word.charAt(end - 1)))) return undefined
    return word.slice(0, end)
  }
}

const perfective = remover(PERFECTIVE)
const reflexive = remover(REFLEXIVE)
const adjective = remover(ADJECTIVE)
const participle = remover(PARTICIPLE)
const verb = remover(VERB)
const noun = remover(NOUN)
const finalI = remover(I)
const derivational = remover(DERIVATIONAL)
const superlative = remover(SUPERLATIVE)
const soft = remover(SOFT)

/** Начало области после первой пары «гласная, согласная», считая от from */
function afterVowelConsonant(word: string, from: number) {
  for (let at = from + 1; at < word.length; at++) {
    if (VOWEL.test(word.charAt(at - 1)) && !VOWEL.test(word.charAt(at))) return at + 1
  }
  return word.length
}

/**
 * Основа без беглой гласной. Snowball её не знает, и формы одного слова расходятся: потолок и потолк,
 * окон и окн, строек и стройк. Гласная перед последней согласной убирается у всех слов подряд —
 * сравниваются такие ключи только между собой. Без других гласных (кот, лес) основа не меняется:
 * от короткого слова осталось бы слишком мало
 */
export function withoutFleetingVowel(stem: string): string {
  const bare = stem.replace(/ь(?=[^аеиоуыэюя]$)/, '')
  const [, before = '', vowel, last] = /^(.+)([ое])([^аеиоуыэюяйь])$/.exec(bare) ?? []
  if (!VOWEL.test(before)) return bare
  if (!VOWEL.test(before.slice(-1))) return before + last
  return vowel === 'е' ? `${before}й${last}` : bare
}

export function russianStem(word: string): string {
  const vowel = word.search(VOWEL)
  if (vowel === -1) return word
  // RV — всё после первой гласной; R2 — область суффикса «ость»
  const rv = vowel + 1
  const r2 = afterVowelConsonant(word, afterVowelConsonant(word, 0))

  let stem = perfective(word, rv)
  if (stem === undefined) {
    const base = reflexive(word, rv) ?? word
    const adjectival = adjective(base, rv)
    stem =
      adjectival === undefined
        ? (verb(base, rv) ?? noun(base, rv) ?? base)
        : (participle(adjectival, rv) ?? adjectival)
  }
  stem = finalI(stem, rv) ?? stem
  stem = derivational(stem, Math.max(r2, rv)) ?? stem

  const singleN = (text: string) =>
    text.endsWith('нн') && text.length - 2 >= rv ? text.slice(0, -1) : text
  const plain = superlative(stem, rv)
  if (plain !== undefined) return singleN(plain)
  return stem.endsWith('н') ? singleN(stem) : (soft(stem, rv) ?? stem)
}
