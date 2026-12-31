/**
 * Чего не должно быть в сборке админки и кабинета ученика: на iPhone с iOS 15–17.3 этого нет, а цель
 * сборки (BROWSER_TARGET) такое не переписывает. Ищем в готовых файлах, а не в исходниках: так видно
 * и код библиотек
 */
const UNSUPPORTED: readonly (readonly [name: string, pattern: RegExp])[] = [
  // Ошибка синтаксиса: файл не выполняется целиком, вместо экрана пусто
  ['(?<!…) и (?<=…) в регулярном выражении — Safari 16.4', /\(\?<[!=]/],
  ['Promise.withResolvers — Safari 17.4', /\bPromise\.withResolvers\b/],
  ['Object.groupBy и Map.groupBy — Safari 17.4', /\b(?:Object|Map)\.groupBy\b/],
  ['Array.fromAsync — Safari 16.4', /\bArray\.fromAsync\b/],
  // Экран открывается, а падает потом, на «Удалить» или «Сохранить». Замена — [...list].sort() и
  // forms/list.ts
  ['toSorted, toReversed, toSpliced — Safari 16', /\.to(?:Sorted|Reversed|Spliced)\(/],
  ['with у массива — Safari 16', /\.with\(/],
  ['медиазапрос (width < …) — Safari 16.4', /@media[^{};]*\([^(){};]*[<>]/],
  // То же в строке для matchMedia: ошибки нет, запрос просто никогда не совпадает, и телефон
  // получает разметку широкого экрана. До скобки нет `{};@` — так не задеть @container в CSS,
  // где сравнение разрешено
  [
    'медиазапрос (width < …) в строке для matchMedia — Safari 16.4',
    /["'`][^"'`{};@\n]*\(\s*(?:(?:width|height)\s*[<>]|[\d.]+[a-z]*\s*[<>]=?\s*(?:width|height))/,
  ],
]

/** Что в тексте собранного файла не поймёт старый Safari */
export const unsupportedIn = (source: string) =>
  UNSUPPORTED.filter(([, pattern]) => pattern.test(source)).map(([name]) => name)
