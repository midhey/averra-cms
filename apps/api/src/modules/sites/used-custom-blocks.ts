import { type CustomPlace, customBlockKeysOf, visibleBlocks } from '@averra/schema'

type PageWithBlocks = {
  content: { blocks: readonly { type: string; hidden?: boolean | undefined }[] }
}
type WithCustomPlace = { custom: CustomPlace | null } | null

/**
 * Ключи своих блоков, которые стоят на сайте: в видимых блоках опубликованных страниц (окна — тоже
 * страницы, шаблоны записей — вместе с ними) и свои виды опубликованных шапки и подвала. Снимок открыт без входа, поэтому шаблон, CSS
 * и скрипт определения уходят в него, только когда блок и так попадает на сайт; опубликованное, но
 * нигде не поставленное определение (или поставленное только в скрытый блок) наружу не видно
 */
export function usedCustomBlockKeys(input: {
  pages: readonly PageWithBlocks[]
  header: WithCustomPlace
  footer: WithCustomPlace
}): Set<string> {
  return new Set([
    ...input.pages.flatMap((page) =>
      customBlockKeysOf({ blocks: visibleBlocks(page.content.blocks) }),
    ),
    ...[input.header?.custom?.key, input.footer?.custom?.key].filter(
      (key): key is string => key !== undefined,
    ),
  ])
}
