/** Метка варианта фильтра в разметке: по месту, а не по значению — в селектор попадает только она */
export const filterMark = (index: number) => `f${index}`

/**
 * CSS фильтра: выбран вариант — карточки без его метки скрыты. Через :has(): браузер, который его не
 * знает, пропустит правило целиком и покажет все записи (сам фильтр там скрыт — @supports в
 * RecordList.module.css). Число вариантов у каждого списка своё, поэтому правило — <style> в блоке,
 * а не строка модуля. Инлайн-стили CSP сайта разрешает (csp.ts), скриптов здесь нет
 */
export const filterCss = (options: number) =>
  `${Array.from({ length: options }, (_, index) => {
    const mark = filterMark(index)
    return `[data-record-list]:has([value=${mark}]:checked) [data-record-filters]:not([data-record-filters~=${mark}])`
  }).join(',')}{display:none}`
