import {
  joinPageSlug,
  PAGE_PATH_MAX,
  PAGE_SEGMENT_MAX,
  PageSlug,
  pageSegment,
  parentPageSlug,
} from '@averra/schema'

/** Сколько адресов-копий пробовать, пока не найдётся свободный */
const COPY_ATTEMPTS = 20

/**
 * Адреса для «Сохранить как новую страницу»: o-nas-kopiya, o-nas-kopiya-2, … Копия вложенной
 * страницы — в том же разделе, меняется только её часть адреса. Длинная часть укорачивается, чтобы
 * вместе с хвостом остаться в пределах схемы. Старый адрес с лишними дефисами приводится к виду,
 * который схема примет; адрес, который она всё равно не примет, пропускается
 */
export function copySlugs(slug: string): string[] {
  const section = parentPageSlug(slug)
  const clean = pageSegment(slug).replace(/-+/g, '-').replace(/^-|-$/g, '')
  const room = Math.min(PAGE_SEGMENT_MAX, PAGE_PATH_MAX - joinPageSlug(section, '').length)
  const slugs: string[] = []
  for (let index = 1; index <= COPY_ATTEMPTS; index++) {
    const tail = index === 1 ? '-kopiya' : `-kopiya-${index}`
    const base = clean.slice(0, Math.max(0, room - tail.length)).replace(/-+$/, '')
    const candidate = joinPageSlug(section, `${base || 'stranica'}${tail}`)
    if (PageSlug.safeParse(candidate).success) slugs.push(candidate)
  }
  return slugs
}
