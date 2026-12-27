import type { BlockInstance, BlockType, MediaMap, RecordIndex, SiteRecord } from '@averra/schema'

/** Поля блока после проверки схемой: значения по умолчанию уже подставлены */
export type BlockData<T extends BlockType> = Extract<BlockInstance, { type: T }>['props']

export type BlockComponentProps<T extends BlockType> = {
  /** Id блока, он же якорь: на блок можно сослаться ссылкой #id */
  id: string
  data: BlockData<T>
  /** 1 — только у главного первого экрана, чтобы h1 на странице был один */
  headingLevel: 1 | 2
  /** Картинки страницы: mediaId → варианты. Приходят явно, а не из глобального состояния */
  media: MediaMap
  /** Блок наверху страницы: его картинку браузер грузит сразу и в первую очередь */
  priority: boolean
  /** Предпросмотр в редакторе: явно показываем отсутствующее изображение */
  preview?: boolean
  /**
   * Куда форма блока шлёт заявку: адрес приёма в API по id блока. Нет (предпросмотр в админке) —
   * форма не отправляется
   */
  formAction?: ((blockId: string) => string) | undefined
}

/** Блок записей: данные блока — ключи и id, сами записи приходят указателем */
export type RecordBlockProps<T extends BlockType> = BlockComponentProps<T> & {
  /** Записи сайта (recordIndex). Нет — показывать нечего */
  records?: RecordIndex | undefined
  /** Запись, чья страница открыта; на обычной странице её нет */
  record?: SiteRecord | undefined
}
