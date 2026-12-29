import { type DefaultTreeAdapterTypes, parseFragment } from 'parse5'

// Видимый текст готового HTML — для указателя поиска. Из разметки, а не из полей блоков: так поиск
// видит любой блок, включая свои, и ничего сверх того, что видит посетитель

type Node = DefaultTreeAdapterTypes.ChildNode

/** Не текст страницы: служебное, подписи полей форм и кнопки */
const SKIPPED: ReadonlySet<string> = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'title',
  'svg',
  'math',
  'iframe',
  'object',
  'audio',
  'video',
  'form',
  'label',
  'legend',
  'input',
  'select',
  'textarea',
  'button',
])

/** Эти элементы строку не рвут; остальные — рвут, и незнакомый тоже: лучше две строки, чем склейка */
const INLINE: ReadonlySet<string> = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'br',
  'cite',
  'code',
  'data',
  'del',
  'dfn',
  'em',
  'i',
  'img',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
  'wbr',
])

/**
 * Граница span: соседние span часто стоят столбиком или в колонках, а пробела между ними в HTML нет.
 * Знак из области частного использования — в тексте сайта его не бывает
 */
const EDGE = '\uE000'

function isSkipped(tag: string, attributes: ReadonlyMap<string, string>) {
  const role = attributes.get('role')
  return (
    SKIPPED.has(tag) ||
    attributes.has('hidden') ||
    attributes.get('aria-hidden') === 'true' ||
    (tag === 'dialog' && !attributes.has('open')) ||
    // Место для ответа формы («Спасибо, заявка отправлена»): до отправки его не видно
    role === 'status' ||
    role === 'alert' ||
    // Карточки записей со своими страницами (records/RecordList.tsx). Раздел «Услуги» иначе
    // находился бы на любой запрос о своих услугах — рядом с ними самими
    attributes.has('data-own-pages') ||
    // Кнопка-ссылка — мастер Button (ui/Button.tsx)
    (tag === 'a' && attributes.has('data-appearance'))
  )
}

const settle = (text: string) =>
  text
    // Мягкий перенос и пробелы нулевой ширины разорвали бы слово для поиска
    .replace(/[\u00AD\u200B\u2060\uFEFF]/g, '')
    // Пробел на границе — только между словами: «слово» и запятая остаются вместе. Знак перед границей
    // — группой, а не (?<!…): модуль попадает и в редактор страниц, а Safari до 16.4 такой файл не
    // выполнит целиком
    .replace(/([\s«("]?)\uE000+(?=[\p{L}\p{N}\p{Sc}«("])/gu, (_, before: string) => before || ' ')
    .replaceAll(EDGE, '')
    // Неразрывный пробел оставляем: «180 000 ₽» не должно разъехаться по строкам
    .replace(/[^\S\u00A0\u202F]+/g, ' ')
    .trim()

/** Строки видимого текста по блочным элементам и первый абзац (для описания) */
export function visibleText(html: string): { lines: string[]; paragraph: string } {
  const lines: string[] = []
  let paragraph = ''
  let line = ''
  const flush = (tag?: string) => {
    const text = settle(line)
    line = ''
    if (!/[\p{L}\p{N}]/u.test(text)) return
    lines.push(text)
    if (tag === 'p' && paragraph === '') paragraph = text
  }
  const visit = (node: Node) => {
    if (node.nodeName === '#text') {
      line += (node as DefaultTreeAdapterTypes.TextNode).value
      return
    }
    if (!('tagName' in node)) return
    const tag = node.tagName
    if (isSkipped(tag, new Map(node.attrs.map(({ name, value }) => [name, value])))) return
    if (tag === 'br') {
      line += ' '
      return
    }
    const inline = INLINE.has(tag)
    if (!inline) flush()
    else if (tag === 'span') line += EDGE
    for (const child of node.childNodes) visit(child)
    if (!inline) flush(tag)
    else if (tag === 'span') line += EDGE
  }
  for (const node of parseFragment(html).childNodes) visit(node)
  flush()
  return { lines, paragraph }
}
