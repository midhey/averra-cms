import type { SameSitePath } from '@averra/schema'

/**
 * Адрес опубликованного сайта: свой из настроек или адрес установки (SITE_URL). Без него нет
 * canonical, og:url, og:image и адресов в sitemap.xml
 */
export const effectiveSiteUrl = (settings: { url: string }, installationUrl: string | undefined) =>
  settings.url || installationUrl || null

/**
 * Узнаёт ссылку https на свой сайт для проверки петель редиректов (redirectTableIssues). Хост
 * сравнивает URL, а не текст: https://example.ru:443/b и https://xn--e1afmkfd.xn--p1ai/b — тот же
 * сайт, что https://example.ru и https://пример.рф (порт по умолчанию отбрасывается, домен — в
 * punycode). Путь возвращается закодированным, раскодирует его схема
 */
export function sameSitePathOf(siteUrl: string): SameSitePath {
  const site = new URL(siteUrl)
  return (href) => {
    let target: URL
    try {
      target = new URL(href)
    } catch {
      return undefined
    }
    return target.protocol === site.protocol && target.host === site.host
      ? target.pathname
      : undefined
  }
}

/** Путь без хвоста статического хостинга: /o-nas/, /o-nas.html и /o-nas/index.html — это /o-nas */
export function staticPagePath(pathname: string) {
  const path = pathname
    .replace(/\/index\.html$/, '')
    .replace(/\.html$/, '')
    .replace(/\/+$/, '')
  return path === '' ? '/' : path
}
