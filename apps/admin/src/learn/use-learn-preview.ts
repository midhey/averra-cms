import { isLearnLandingType } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { learnLandingQuery } from './learn-api'

/**
 * Курсы для блоков обучения («Программа курса», «Тест уровня») в предпросмотре страницы: без них
 * такие блоки не рисуются. Блоков на странице нет — нет и запроса
 */
export function useLearnPreview(
  site: { id: string; learnEnabled?: boolean | undefined },
  blocks: readonly { type: string }[] | undefined,
) {
  const enabled = Boolean(site.learnEnabled && blocks?.some(({ type }) => isLearnLandingType(type)))
  const query = useQuery({ ...learnLandingQuery(site.id), enabled })
  return {
    learn: enabled ? query.data : null,
    pending: enabled && query.isPending,
    failed: query.isError && !query.data,
  }
}
