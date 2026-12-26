import {
  canonicalPath,
  ExistingPageSlug,
  normalizeRedirectPath,
  type PageMove,
} from '@averra/schema'

/**
 * Нынешний адрес страницы, которая раньше была по этому пути, или undefined. На сервере это делает
 * API (site/routes.ts), а dev-рендерер берёт пары «было → стало» из снимка
 */
export function movedPagePath(moves: readonly PageMove[], pathname: string): string | undefined {
  const slug = ExistingPageSlug.safeParse(normalizeRedirectPath(pathname).slice(1))
  if (!slug.success) return undefined
  const move = moves.find(({ from, to }) => from === slug.data && to !== slug.data)
  return move && canonicalPath(move.to)
}
