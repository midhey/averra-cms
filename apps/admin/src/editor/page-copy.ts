import { PageSlug } from '@averra/schema'

/** Сколько адресов-копий пробовать, пока не найдётся свободный */
const COPY_ATTEMPTS = 20

/** Длина адреса страницы по схеме PageSlug */
const SLUG_MAX = 64

/**
 * Адреса для «Сохранить как новую страницу»: o-nas-kopiya, o-nas-kopiya-2, … Длинный адрес
 * укорачивается, чтобы вместе с хвостом остаться в пределах схемы. Старый адрес с лишними дефисами
 * приводится к виду, который схема примет; адрес, который она всё равно не примет, пропускается
 */
export function copySlugs(slug: string): string[] {
  const clean = slug.replace(/-+/g, '-').replace(/^-|-$/g, '')
  const slugs: string[] = []
  for (let index = 1; index <= COPY_ATTEMPTS; index++) {
    const tail = index === 1 ? '-kopiya' : `-kopiya-${index}`
    const base = clean.slice(0, SLUG_MAX - tail.length).replace(/-+$/, '')
    const candidate = `${base || 'stranica'}${tail}`
    if (PageSlug.safeParse(candidate).success) slugs.push(candidate)
  }
  return slugs
}
