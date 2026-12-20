import type { ReactNode } from 'react'
import { messageOf } from '../errors'
import { Button } from './Button'
import { InlineAlert } from './InlineAlert'
import { SkeletonLines } from './Skeleton'

/** То, что QueryState читает из запроса: подходит результат useQuery как есть */
export type QueryLike<T> = {
  data: T | undefined
  error: unknown
  isPending: boolean
  isFetching?: boolean
  refetch: () => unknown
}

type QueryStateProps<T> = {
  query: QueryLike<T>
  /**
   * Что грузится — подпись для диктора («Загружаем историю публикаций»): role="status" у
   * скелетона, поэтому загрузку слышно, а не только видно
   */
  loading: string
  /** Свой скелетон по форме содержимого. Без него — четыре строки */
  skeleton?: ReactNode
  /** Заголовок ошибки: «Не удалось загрузить историю». Под ним — текст ошибки API */
  errorTitle: string
  /** Пусто ли пришедшее: без этой проверки пустого состояния нет */
  isEmpty?: (data: T) => boolean
  /** Что показать, когда пусто: обычно EmptyState, в узкой панели — абзац */
  empty?: ReactNode
  children: (data: T) => ReactNode
}

/**
 * Загрузка, ошибка загрузки и пусто для данных из запроса — одним видом на всех экранах.
 * Загрузка — скелетон с role="status", ошибка — InlineAlert danger с «Повторить», пусто — то, что
 * передал экран. Раньше каждый экран собирал их сам, и часть «Загружаю…» диктор не читал
 */
export function QueryState<T>({
  query,
  loading,
  skeleton,
  errorTitle,
  isEmpty,
  empty,
  children,
}: QueryStateProps<T>) {
  if (query.data !== undefined) {
    if (isEmpty?.(query.data)) return <>{empty}</>
    return <>{children(query.data)}</>
  }
  if (query.error) {
    return (
      <InlineAlert
        tone="danger"
        title={errorTitle}
        action={
          // Повтор идёт — кнопка в фокусе со спиннером, второй запрос не уйдёт
          <Button loading={query.isFetching ?? false} onClick={() => void query.refetch()}>
            Повторить
          </Button>
        }
      >
        {messageOf(query.error)}
      </InlineAlert>
    )
  }
  return skeleton ?? <SkeletonLines label={loading} />
}
