type Unsupported = readonly (readonly [name: string, pattern: RegExp])[]

/**
 * Методы массивов из Safari 16. Их не должно быть ни в кабинете, ни в админке: экран открывается,
 * а падает потом, на нажатии «Удалить» или «Сохранить». Замена — [...list].sort() и forms/list.ts
 */
const ARRAY_METHODS: Unsupported = [
  ['toSorted, toReversed, toSpliced — Safari 16', /\.to(?:Sorted|Reversed|Spliced)\(/],
  ['with у массива — Safari 16', /\.with\(/],
]

/**
 * Чего не должно быть в сборке кабинета ученика: на iPhone с iOS 15–17.3 этого нет, а цель сборки
 * (BROWSER_TARGET) такое не переписывает. Ищем в готовых файлах, а не в исходниках: так видно
 * и код библиотек, и общие чанки с админкой
 */
const UNSUPPORTED: Unsupported = [
  // Ошибка синтаксиса: файл не выполняется целиком, вместо кабинета — пустой экран
  ['(?<!…) и (?<=…) в регулярном выражении — Safari 16.4', /\(\?<[!=]/],
  ['Promise.withResolvers — Safari 17.4', /\bPromise\.withResolvers\b/],
  ['Object.groupBy и Map.groupBy — Safari 17.4', /\b(?:Object|Map)\.groupBy\b/],
  ['Array.fromAsync — Safari 16.4', /\bArray\.fromAsync\b/],
  ...ARRAY_METHODS,
  ['медиазапрос (width < …) — Safari 16.4', /@media[^{};]*\([^(){};]*[<>]/],
]

const found = (list: Unsupported, source: string) =>
  list.filter(([, pattern]) => pattern.test(source)).map(([name]) => name)

/** Что в тексте собранного файла не поймёт старый Safari */
export const unsupportedIn = (source: string) => found(UNSUPPORTED, source)

/** Каких методов массивов нет в старом Safari — для файлов, которые грузит и админка */
export const unsupportedArrayMethodsIn = (source: string) => found(ARRAY_METHODS, source)
