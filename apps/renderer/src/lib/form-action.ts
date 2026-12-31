/**
 * Путь приёма заявки формы в API: /api/forms/<сайт>/<страница>/<блок>. publishedAt — когда
 * опубликована версия страницы, которую видит посетитель (?v=): по ней API записывает в заявку
 * согласие этой версии, а не той, что опубликовали, пока вкладка была открыта. Без версии (форма
 * подвала: её текст согласия постоянный) — без параметра. record — id записи, чья это страница (?r=):
 * шаблон у записей типа общий, и по одной версии запись не узнать. page — id обычной страницы (?p=)
 */
export function formActionPath(
  siteId: string,
  slug: string,
  blockId: string,
  publishedAt?: string | null,
  record?: string | null,
  page?: string | null,
) {
  const route = `/api/forms/${encodeURIComponent(siteId)}/${encodeURIComponent(slug)}/${encodeURIComponent(blockId)}`
  const query = new URLSearchParams({
    ...(publishedAt && { v: publishedAt }),
    ...(record && { r: record }),
    ...(!record && page && { p: page }),
  }).toString()
  return query ? `${route}?${query}` : route
}
