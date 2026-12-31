import type { APIRoute } from 'astro'
import { needsOgCard, pageOgCard } from '../lib/seo'
import { loadSnapshot } from '../lib/snapshot'

// Картинки снимка, из которого собраны страницы (_averra/media.json, RELEASE_MEDIA_FILE)
export const GET: APIRoute = async () => {
  const { site, media, allPages } = await loadSnapshot()
  const mediaId = site.settings.icon
  return Response.json({
    ids: Object.keys(media),
    icon: mediaId ? { mediaId, background: site.theme.colors.background } : null,
    cards: allPages
      .filter((page) => needsOgCard(site, page))
      .map((page) => ({
        slug: page.slug,
        card: pageOgCard(site, page),
      })),
  })
}
