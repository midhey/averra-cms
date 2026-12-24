/**
 * Чего не должно быть в сборке кабинета ученика: на iPhone с iOS 15–17.3 этого нет, а цель сборки
 * (BROWSER_TARGET) такое не переписывает. Ищем в готовых файлах, а не в исходниках: так видно
 * и код библиотек, и общие чанки с админкой
 */
const UNSUPPORTED: readonly (readonly [name: string, pattern: RegExp])[] = [
  // Ошибка синтаксиса: файл не выполняется целиком, вместо кабинета — пустой экран
  ['(?<!…) и (?<=…) в регулярном выражении — Safari 16.4', /\(\?<[!=]/],
  ['Promise.withResolvers — Safari 17.4', /\bPromise\.withResolvers\b/],
  ['Object.groupBy и Map.groupBy — Safari 17.4', /\b(?:Object|Map)\.groupBy\b/],
  ['Array.fromAsync — Safari 16.4', /\bArray\.fromAsync\b/],
  ['toSorted, toReversed, toSpliced — Safari 16', /\.to(?:Sorted|Reversed|Spliced)\(/],
  ['медиазапрос (width < …) — Safari 16.4', /@media[^{};]*\([^(){};]*[<>]/],
]

/** Что в тексте собранного файла не поймёт старый Safari */
export const unsupportedIn = (source: string) =>
  UNSUPPORTED.filter(([, pattern]) => pattern.test(source)).map(([name]) => name)
