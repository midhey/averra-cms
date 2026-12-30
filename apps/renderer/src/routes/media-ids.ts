import type { APIRoute } from 'astro'
import { loadSnapshot } from '../lib/snapshot'

// Картинки снимка, из которого собраны страницы (_averra/media.json, RELEASE_MEDIA_FILE)
export const GET: APIRoute = async () => {
  const { media } = await loadSnapshot()
  return Response.json(Object.keys(media))
}
