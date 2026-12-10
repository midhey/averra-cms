import {
  countRu,
  LearnLevel,
  learnReferenceArticlePath,
  learnReferenceCourseAnchor,
} from '@averra/schema'
import { html } from 'hono/html'

type ArticleSummary = {
  key: string
  title: string
  description: string
  example: string | null
  /** Число разделов и заданий мини-теста — подпись карточки «3 раздела · 6 заданий» */
  sections?: number | undefined
  tasks?: number | undefined
  level: string
  courseSlug: string
  courseTitle: string
}

type Topic = ArticleSummary & { number: string; color: number }

const strong = /\*\*([^*\n]+)\*\*/g
const marker = /(?<!\*)\*([^*\s](?:[^*\n]*[^*\s])?)\*(?!\*)/g
export const plainTitle = (text: string) => text.replace(marker, '$1')
// Название на карточке — до первого двоеточия или тире: «Глагол to be: am, is, are — правило…»
// становится «Глагол to be». Полное название остаётся у статьи и в подсказке ссылки
export const headTitle = (text: string) => text.split(/: | — /)[0]?.trim() || text
export const shortTitle = (text: string) => plainTitle(headTitle(text))
export const plainDescription = (text: string) => plainTitle(text.replace(strong, '$1'))

export function markedTitle(title: string) {
  return title.split(marker).map((part, index) => (index % 2 ? html`<mark>${part}</mark>` : part))
}

export function inline(text: string) {
  return text
    .split(strong)
    .map((part, index) => (index % 2 ? html`<strong>${part}</strong>` : part))
}

const levelCaptions = {
  A1: 'начальный',
  A2: 'базовый',
  B1: 'средний',
  B2: 'выше среднего',
  C1: 'продвинутый',
  C2: 'в совершенстве',
} satisfies Record<(typeof LearnLevel.options)[number], string>

const compare = (a: string, b: string) => a.localeCompare(b, 'ru', { numeric: true })
export const topicCount = (count: number) => countRu(count, ['тема', 'темы', 'тем'])
export const cardCount = (count: number) => countRu(count, ['карточка', 'карточки', 'карточек'])

export function referenceCatalog(articles: ArticleSummary[]) {
  const courses = Map.groupBy(articles, ({ courseSlug }) => courseSlug)
  const courseIds = new Set(Array.from(courses.keys(), learnReferenceCourseAnchor))
  return Array.from(courses, ([slug, topics]) => {
    const id = learnReferenceCourseAnchor(slug)
    let number = 0
    const levels = [...Map.groupBy(topics, ({ level }) => level)]
      .sort(([a], [b]) => compare(a, b))
      .map(([level, entries], index) => {
        const parsed = LearnLevel.safeParse(level)
        const color = parsed.success ? LearnLevel.options.indexOf(parsed.data) + 1 : (index % 6) + 1
        const levelId = `${id}-level-${index + 1}`
        return {
          // Адрес курса должен остаться прежним, даже если его ключ оканчивается на -level-1.
          id: courseIds.has(levelId) ? `${id}--level-${index + 1}` : levelId,
          level,
          color,
          caption: parsed.success ? levelCaptions[parsed.data] : undefined,
          entries: entries
            .toSorted((a, b) => compare(plainTitle(a.title), plainTitle(b.title)))
            .map((entry) => ({ ...entry, color, number: String(++number).padStart(2, '0') })),
        }
      })
    return { id, slug, title: topics[0]?.courseTitle, count: topics.length, levels }
  })
}

export type ReferenceCourse = ReturnType<typeof referenceCatalog>[number]

export function levelTag(label: string, color: number, shape: 'tag' | 'tab' = 'tag') {
  return html`<span class="level-tag" data-level="${color}" data-shape="${shape}">${label}</span>`
}

export function tape(position: 'top' | 'top-right' = 'top') {
  return html`<span class="tape" data-position="${position}" aria-hidden="true"></span>`
}

const sectionForms = ['раздел', 'раздела', 'разделов'] as const
const taskForms = ['задание', 'задания', 'заданий'] as const

export function topicCard(entry: Topic, compact = false) {
  const { key, number, color, title, level, description, example, sections, tasks } = entry
  if (compact)
    return html`<li>
    <div class="paper-sheet topic-card" data-rule="plain" data-compact>
      <header>${levelTag(`№ ${number} · ${level}`, color, 'tab')}</header>
      <div>
        <a class="card-title" href="${learnReferenceArticlePath(key)}" title="${plainTitle(title)}">${shortTitle(title)}</a>
        ${example ? html`<p class="hand-note card-example" data-tone="text">${inline(example)}</p>` : ''}
        <span class="hand-note related-note" data-size="small" aria-hidden="true">см. также ↗</span>
      </div>
    </div>
  </li>`
  const meta = [
    sections ? countRu(sections, sectionForms) : '',
    tasks ? countRu(tasks, taskForms) : '',
  ].filter(Boolean)
  // Карточка картотеки (макет RefIndex3): номер и уровень в шапке, короткое название, пример
  // рукописью и «3 раздела · 6 заданий» внизу. Описание — для поиска и диктора
  return html`<li data-catalog-card>
    <div class="paper-sheet topic-card level-color" data-rule="lined" data-level="${color}">
      <header><span>№ ${number}</span><span>${level}</span></header>
      <div>
        <a class="card-title" href="${learnReferenceArticlePath(key)}" title="${plainTitle(title)}" aria-describedby="description-${key}">${shortTitle(title)}</a>
        ${example ? html`<p class="hand-note card-example" data-tone="text">${inline(example)}</p>` : ''}
        <p id="description-${key}" class="sr-only card-description">${plainDescription(description)}</p>
        ${meta.length ? html`<p class="card-meta">${meta.join(' · ')}</p>` : ''}
      </div>
    </div>
  </li>`
}
