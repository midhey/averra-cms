import { getRouteApi, useLocation } from '@tanstack/react-router'
import { Editor } from '../editor/Editor'

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Редактор открыт сразу после смены адреса страницы */
    addressChanged?: boolean
  }
}

const route = getRouteApi('/pages/$slug')

export function EditorScreen() {
  const { site, page, customBlocks } = route.useLoaderData()
  const addressChanged = useLocation({ select: ({ state }) => state.addressChanged === true })
  // Редактор берёт страницу в своё состояние один раз. key пересоздаёт его на другой странице,
  // а не оставляет правки предыдущей
  return (
    <Editor
      key={`${site.id}/${page.slug}`}
      site={site}
      page={page}
      customBlocks={customBlocks}
      addressChanged={addressChanged}
    />
  )
}
