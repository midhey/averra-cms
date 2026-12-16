/**
 * Путь приёма заявки формы в API: /api/forms/<сайт>/<страница>/<блок>. publishedAt — когда
 * опубликована версия страницы, которую видит посетитель (?v=): по ней API записывает в заявку
 * согласие этой версии, а не той, что опубликовали, пока вкладка была открыта. Без версии (форма
 * подвала: её текст согласия постоянный) — без параметра
 */
export function formActionPath(
  siteId: string,
  slug: string,
  blockId: string,
  publishedAt?: string | null,
) {
  const route = `/api/forms/${encodeURIComponent(siteId)}/${encodeURIComponent(slug)}/${encodeURIComponent(blockId)}`
  return publishedAt ? `${route}?v=${encodeURIComponent(publishedAt)}` : route
}
