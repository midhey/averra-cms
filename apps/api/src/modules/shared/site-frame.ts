import { siteCsp } from '@averra/schema'

// Страницы API внутри сайта: рамку (шапку, подвал, тему) собирает рендерер вместе с сайтом, а
// содержимое на каждый запрос подставляет API — личный кабинет и поиск

const TITLE = /<title>[^<]*<\/title>/

/** Рамка с содержимым. title — готовый элемент <title>; нет — остаётся заголовок рамки */
export function fillFrame(
  frame: string,
  { slot, content, title }: { slot: string; content: string; title?: string | undefined },
) {
  // Функцией: в строке замены «$&» из имени, заявки или запроса что-нибудь подставил бы сам JavaScript.
  // Заголовок — первым: иначе <title> нашёлся бы и в подставленном содержимом
  const titled = title === undefined ? frame : frame.replace(TITLE, () => title)
  return titled.replace(slot, () => content)
}

/**
 * CSP на случай, когда у релиза нет своей строки: та же политика сайта без интеграций. Скрипты —
 * только файлами со своего источника, без inline
 */
const DEFAULT_SITE_CSP = siteCsp({ metrika: '', ga4: '', origins: [] })

/**
 * HTML сайта не должен рисоваться без CSP ни на каком домене: на домене админки (если запрос туда
 * всё же дошёл) он оказался бы рядом с cookie сессии. Строка — та же, что Caddy домена сайта ставит
 * из csp.txt, поэтому там два одинаковых заголовка ничего не меняют. X-Frame-Options при
 * frame-ancestors браузеры игнорируют, он — для старых
 */
export const siteHtmlHeaders = (csp: string | undefined) => ({
  'content-security-policy': csp ?? DEFAULT_SITE_CSP,
  'x-frame-options': 'SAMEORIGIN',
})
