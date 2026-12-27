import type { APIRoute, GetStaticPaths } from 'astro'
import { searchIndex } from '../lib/search-index'
import { loadSnapshot } from '../lib/snapshot'

// Указатель поиска (_averra/search.json) — только когда поиск включён в опубликованной шапке. Имя —
// параметром, чтобы без поиска сборка не писала файл вовсе (как у manifest.webmanifest)
export const getStaticPaths: GetStaticPaths = async () => {
  const { site } = await loadSnapshot()
  return site.header?.search ? [{ params: { name: 'search' } }] : []
}

// В dev маршрут точный (/_averra/search.json) и без параметра
export const GET: APIRoute = async () => {
  const { site, media, customBlocks, learn, ...pages } = await loadSnapshot()
  if (!site.header?.search) return new Response('Поиск выключен', { status: 404 })
  return Response.json(searchIndex({ site, pages, media, customBlocks, learn }))
}
