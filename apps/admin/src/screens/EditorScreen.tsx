import { getRouteApi, useLocation } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Editor } from '../editor/Editor'

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Новый адрес страницы: редактор открыт сразу после его смены. Признак на один показ */
    addressChanged?: string
  }
}

const route = getRouteApi('/pages/$slug')

export function EditorScreen() {
  const { site, page, customBlocks } = route.useLoaderData()
  const navigate = route.useNavigate()
  // Адрес сверяется со страницей: запись истории меняется раньше, чем загрузится новая страница, и
  // прежний редактор забрал бы признак себе
  const addressChanged = useLocation({ select: ({ state }) => state.addressChanged === page.slug })
  // Запись истории переживает перезагрузку и «Назад», а панель «SEO» с фокусом нужна один раз —
  // сразу после смены адреса
  useEffect(() => {
    if (!addressChanged) return
    void navigate({
      to: '.',
      state: ({ addressChanged: _shown, ...state }) => state,
      replace: true,
      resetScroll: false,
      ignoreBlocker: true,
    })
  }, [addressChanged, navigate])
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
