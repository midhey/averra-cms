import { z } from 'zod'
import { Button } from './common'
import {
  type CustomField,
  customBlockKeyOf,
  customBlockProps,
  isCustomBlockType,
} from './custom-blocks'
import { type BlockSchemaNode, blockPropsSchema } from './media-svg'
import type { PageMove } from './page-tree'
import { type RecordField, recordValuesSchema } from './records'
import { sameSiteRest } from './seo'
import { loopedRedirects, type Redirect } from './site-settings'
import { isInternalPath } from './url'

// Перенос страницы: ссылки сайта на её прежний адрес ведут на новый. Поле со ссылкой узнаём по
// схеме (пометка x-link у Href), а не заменой текста по всему JSON: «/ceny» в тексте абзаца,
// в SEO-описании или в коде своего блока — не ссылка, и трогать их нельзя.
//
// Данные — сырые, как лежат в базе: поле, которого эта версия не знает (его записала более новая),
// остаётся на месте. Ничего не поменялось — возвращается тот же объект, и писать в базу нечего

export type SiteLinkMoverOptions = {
  moves: readonly PageMove[]
  /**
   * Прежние адреса из moves, по которым посетитель сейчас попадает на другую страницу: по редиректу
   * после её переноса. Уезжает оттуда черновик, а ссылки сайта — на неё, и менять их нельзя
   */
  foreign?: ReadonlySet<string>
  /** Адрес сайта: по нему узнаются полные ссылки https на этот же сайт */
  siteUrl?: string | null | undefined
  /** Свои блоки сайта: какие их поля — ссылки, знают только определения */
  customBlocks?: readonly { key: string; fields: readonly CustomField[] }[]
}

type Json = Record<string, unknown>

/** Самый короткий предел среди полей-ссылок (RedirectTo): длиннее схема уже не примет */
const LINK_MAX = 2000

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Объект с заменёнными полями — или тот же, если ни одно не изменилось */
function patched<T>(source: T, changes: Json): T {
  if (!isObject(source)) return source
  const changed = Object.entries(changes).filter(
    ([key, value]) => key in source && source[key] !== value,
  )
  return changed.length === 0 ? source : { ...source, ...Object.fromEntries(changed) }
}

/** Список с заменёнными пунктами — или тот же */
function mapped(source: unknown, change: (item: unknown) => unknown): unknown {
  if (!Array.isArray(source)) return source
  const next = source.map(change)
  return next.some((item, index) => item !== source[index]) ? next : source
}

/** Варианты узла: у «или» (anyOf, oneOf) поле ищем во всех */
const options = (node: BlockSchemaNode): BlockSchemaNode[] => [
  node,
  ...[...(node.anyOf ?? []), ...(node.oneOf ?? [])].flatMap(options),
]

/** Обходит значение по схеме и меняет только поля-ссылки */
function mapLinks(
  value: unknown,
  node: BlockSchemaNode | undefined,
  href: (link: string) => string,
): unknown {
  if (!node) return value
  const nodes = options(node)
  if (typeof value === 'string') return nodes.some((item) => item['x-link']) ? href(value) : value
  if (Array.isArray(value)) {
    const items = nodes.find((item) => item.items)?.items
    return mapped(value, (item) => mapLinks(item, items, href))
  }
  if (!isObject(value)) return value
  return patched(
    value,
    Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        mapLinks(child, nodes.find((item) => item.properties?.[key])?.properties?.[key], href),
      ]),
    ),
  )
}

/** Свой блок без определения (удалили): ссылка — только то, что целиком похоже на кнопку */
function mapButtons(value: unknown, href: (link: string) => string): unknown {
  if (Array.isArray(value)) return mapped(value, (item) => mapButtons(item, href))
  if (!isObject(value)) return value
  const button = Button.safeParse(value)
  if (button.success) return patched(value, { href: href(button.data.href) })
  return patched(
    value,
    Object.fromEntries(Object.entries(value).map(([key, child]) => [key, mapButtons(child, href)])),
  )
}

/**
 * Правка ссылок сайта после переноса страниц. Чистая: данные приходят и уходят, в базу пишет тот,
 * кто зовёт. Для любого поля одно и то же значение превращается в одно и то же — черновик, равный
 * опубликованному, остаётся равным
 */
export function siteLinkMover({
  moves,
  foreign = new Set(),
  siteUrl = null,
  customBlocks = [],
}: SiteLinkMoverOptions) {
  const targets = new Map(moves.map(({ from, to }) => [from, to]))
  const fields = new Map(customBlocks.map((block) => [block.key, block.fields]))
  const customSchemas = new Map<string, BlockSchemaNode>()

  /** Адрес страницы: перенесённая — новый, остальные — как были */
  const slug = <T>(value: T): T | string =>
    (typeof value === 'string' ? targets.get(value) : undefined) ?? value

  /**
   * Ссылка: /ceny, /ceny/, /ceny?utm=…, /ceny/#tarify и https://этот-сайт/ceny/. Меняется только
   * адрес страницы, хвост и косая черта в конце — как были. Чужой сайт, tel: и якорь не трогаем.
   * Ссылка, которая с новым адресом не влезет в поле, остаётся прежней: её доведёт редирект
   */
  const href = (link: string): string => {
    const rest = isInternalPath(link) ? link : sameSiteRest(link, siteUrl)
    if (rest === undefined || !link.endsWith(rest)) return link
    const [, path = '', tail = ''] = /^\/(.*?)(\/?(?:[?#].*)?)$/s.exec(rest) ?? []
    const to = foreign.has(path) ? undefined : targets.get(path)
    if (to === undefined) return link
    const next = `${link.slice(0, link.length - rest.length)}/${to}${tail}`
    return next.length > LINK_MAX ? link : next
  }

  const customSchema = (key: string) => {
    const definition = fields.get(key)
    if (!definition) return undefined
    const known =
      customSchemas.get(key) ??
      (z.toJSONSchema(customBlockProps(definition), { io: 'input' }) as BlockSchemaNode)
    customSchemas.set(key, known)
    return known
  }
  const customProps = (key: string, props: unknown) => {
    const schema = customSchema(key)
    return schema ? mapLinks(props, schema, href) : mapButtons(props, href)
  }

  const recordSchemas = new WeakMap<readonly RecordField[], BlockSchemaNode>()
  const recordSchema = (fields: readonly RecordField[]) => {
    const known =
      recordSchemas.get(fields) ??
      (z.toJSONSchema(recordValuesSchema(fields, 'draft'), { io: 'input' }) as BlockSchemaNode)
    recordSchemas.set(fields, known)
    return known
  }

  const block = (item: unknown) => {
    if (!isObject(item) || typeof item.type !== 'string') return item
    const { type, props } = item
    return patched(item, {
      props: isCustomBlockType(type)
        ? customProps(customBlockKeyOf(type), props)
        : mapLinks(props, blockPropsSchema(type), href),
    })
  }

  /** Своя шапка или подвал: { key, props } */
  const place = (custom: unknown) =>
    isObject(custom) && typeof custom.key === 'string'
      ? patched(custom, { props: customProps(custom.key, custom.props) })
      : custom

  const headerLink = (link: unknown) =>
    isObject(link)
      ? patched(link, {
          page: slug(link.page),
          url: typeof link.url === 'string' ? href(link.url) : link.url,
        })
      : link

  /** Строка robots.txt: «Disallow: /ceny/» → с новым адресом. Другое правило — как было */
  const robotsRule = (rule: unknown) => {
    const [, name, path] = (typeof rule === 'string' && /^(\w+: +)(\/.*)$/.exec(rule)) || []
    return name && path ? `${name}${href(path)}` : rule
  }

  /**
   * Таблица редиректов: меняется «куда». Страница могла переехать на адрес, с которого стоял
   * редирект: он и так молчит (файл страницы главнее), а с новым «куда» дал бы петлю — и таблицу
   * с ней не принять. Уходят только те строки, что сами стоят на петле: остальные исправны
   */
  const redirects = (rows: unknown, opened: ReadonlySet<string>) => {
    const next = mapped(rows, (row) =>
      isObject(row) && typeof row.to === 'string' ? patched(row, { to: href(row.to) }) : row,
    )
    if (next === rows || !Array.isArray(next)) return next
    const readable = next.filter(
      (row): row is Redirect =>
        isObject(row) && typeof row.from === 'string' && typeof row.to === 'string',
    )
    const own = (link: string) => sameSiteRest(link, siteUrl)
    const covered = new Set<unknown>(
      loopedRedirects(readable, own).filter(({ from }) => opened.has(from.slice(1))),
    )
    // Сначала разрываем петли там, где уже отвечает файл. Только у оставшихся петель
    // (например, при переносе одних черновиков) убираем строки с новых адресов.
    const taken = new Set(targets.values())
    const rest = readable.filter((row) => !covered.has(row))
    for (const row of loopedRedirects(rest, own)) {
      if (taken.has(row.from.slice(1))) covered.add(row)
    }
    return next.filter((row) => !covered.has(row))
  }

  const canonical = (seo: unknown) =>
    isObject(seo) && typeof seo.canonical === 'string'
      ? patched(seo, { canonical: href(seo.canonical) })
      : seo

  return {
    slug,
    href,
    /** Содержимое страницы: ссылки блоков и canonical */
    content<T>(content: T): T {
      if (!isObject(content)) return content
      return patched(content, {
        blocks: mapped(content.blocks, block),
        seo: canonical(content.seo),
      })
    },
    /**
     * Содержимое записи: ссылки в полях типа и canonical. Значения удалённых полей тоже правим —
     * поле могут вернуть, — но узнаём в них только кнопки целиком: определения поля уже нет
     */
    record<T>(content: T, fields: readonly RecordField[]): T {
      if (!isObject(content)) return content
      const { values } = content
      if (!isObject(values)) return patched(content, { seo: canonical(content.seo) })
      const schema = recordSchema(fields)
      return patched(content, {
        values: patched(
          values,
          Object.fromEntries(
            Object.entries(values).map(([name, value]) => {
              const node = schema.properties?.[name]
              return [name, node ? mapLinks(value, node, href) : mapButtons(value, href)]
            }),
          ),
        ),
        seo: canonical(content.seo),
      })
    },
    /** Шапка: меню, кнопка, поля своей шапки */
    header<T>(header: T): T {
      if (!isObject(header)) return header
      return patched(header, {
        menu: mapped(header.menu, headerLink),
        button: headerLink(header.button),
        custom: place(header.custom),
      })
    },
    /** Подвал: ссылки бывают только в полях своего подвала */
    footer<T>(footer: T): T {
      return isObject(footer) ? patched(footer, { custom: place(footer.custom) }) : footer
    },
    /** Настройки сайта: «куда» редиректов, страница политики, правила robots.txt */
    settings<T>(settings: T, opened: ReadonlySet<string> = new Set(targets.values())): T {
      if (!isObject(settings)) return settings
      const { cookies } = settings
      return patched(settings, {
        redirects: redirects(settings.redirects, opened),
        cookies: isObject(cookies)
          ? patched(cookies, { policyPage: slug(cookies.policyPage) })
          : cookies,
        robotsRules: mapped(settings.robotsRules, robotsRule),
      })
    },
  }
}
export type SiteLinkMover = ReturnType<typeof siteLinkMover>
