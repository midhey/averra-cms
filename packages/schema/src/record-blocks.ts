import { isRecordTemplateBlock } from './blocks/record-page'

/** Где стоят блоки: обычная страница или шаблон страницы записи */
export type RecordBlockPlace = 'page' | 'template'

type BlockLike = { type: string; hidden?: boolean | undefined; props: unknown }
type Issue = { path: (string | number)[]; message: string }

const prop = (props: unknown, key: string) =>
  typeof props === 'object' && props !== null ? (props as Record<string, unknown>)[key] : undefined

/**
 * Блоки записей не на своём месте. Поля записи на обычной странице взять неоткуда — это ошибка уже
 * в черновике: блок никогда бы ничего не показал
 */
export function recordPlaceIssues(blocks: readonly BlockLike[], place: RecordBlockPlace): Issue[] {
  if (place === 'template') return []
  return blocks.flatMap(({ type, props }, index): Issue[] => {
    if (isRecordTemplateBlock(type)) {
      return [
        {
          path: ['blocks', index, 'type'],
          message:
            'Этот блок показывает поля записи и стоит только в шаблоне страницы записи. Уберите его с обычной страницы',
        },
      ]
    }
    if (type === 'record-list' && prop(props, 'source') === 'relation') {
      return [
        {
          path: ['blocks', index, 'props', 'source'],
          message: '«Из поля записи» работает только в шаблоне страницы записи: выберите тип',
        },
      ]
    }
    return []
  })
}

/**
 * Списки записей, которые на сайте были бы пустыми по недосмотру: тип не выбран или его удалили.
 * Проверяется при публикации — в черновике блок можно настроить не сразу. Удалённое поле-связь
 * списка не ошибка: блок, как и любое удалённое поле, просто не выводится
 */
export function recordListIssues(
  blocks: readonly BlockLike[],
  types: ReadonlySet<string>,
): Issue[] {
  return blocks.flatMap(({ type, hidden, props }, index): Issue[] => {
    if (type !== 'record-list' || hidden === true) return []
    if (prop(props, 'source') === 'relation') {
      return prop(props, 'relation')
        ? []
        : [
            {
              path: ['blocks', index, 'props', 'relation'],
              message: 'Выберите поле записи, из которого взять список',
            },
          ]
    }
    const key = prop(props, 'recordType')
    if (typeof key !== 'string') {
      return [
        {
          path: ['blocks', index, 'props', 'recordType'],
          message: 'Выберите, что показать: в блоке «Список записей» не указан тип',
        },
      ]
    }
    return types.has(key)
      ? []
      : [
          {
            path: ['blocks', index, 'props', 'recordType'],
            message: `Типа записей «${key}» на сайте нет: выберите другой или уберите блок`,
          },
        ]
  })
}
