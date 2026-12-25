// Обрезка по длине, не разрывая эмодзи: половину суррогатной пары jsonb не принимает, а
// получатель увидел бы вместо неё «�»

/** Начало текста не длиннее max */
export const headOf = (text: string, max: number) =>
  text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')

/** Конец текста не длиннее max (max больше нуля) */
export const tailOf = (text: string, max: number) =>
  text.slice(-max).replace(/^[\uDC00-\uDFFF]/, '')
