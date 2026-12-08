import {
  countRu,
  defaultLearnReferenceSeo,
  LearnLevel,
  type LearnReferenceContent,
  type LearnReferenceSeo,
  learnReferenceArticlePath,
  learnReferenceCourseAnchor,
  learnReferenceCoursePath,
  learnReferencePath,
  parseTextBody,
} from '@averra/schema'
import { html } from 'hono/html'
import {
  type ReferenceLayout,
  referenceBreadcrumbs,
  referenceIcon,
  referencePage,
  referenceTitle,
} from './reference-layout'

type ArticleSummary = {
  key: string
  title: string
  description: string
  example: string | null
  level: string
  courseSlug: string
  courseTitle: string
}
type LessonLink = { courseSlug: string; lessonId: string; unitTitle: string }

const strong = /\*\*([^*\n]+)\*\*/g
const marker = /(?<!\*)\*([^*\s](?:[^*\n]*[^*\s])?)\*(?!\*)/g
const plainTitle = (text: string) => text.replace(marker, '$1')
const plainDescription = (text: string) => plainTitle(text.replace(strong, '$1'))

function markedTitle(title: string) {
  return title.split(marker).map((part, index) => (index % 2 ? html`<mark>${part}</mark>` : part))
}

function inline(text: string) {
  return text
    .split(strong)
    .map((part, index) => (index % 2 ? html`<strong>${part}</strong>` : part))
}

function richText(text: string) {
  return parseTextBody(text).map((part) => {
    if (part.kind === 'list')
      return html`<ul>${part.items.map((item) => html`<li>${inline(item)}</li>`)}</ul>`
    return part.kind === 'heading'
      ? html`<h3>${inline(part.text)}</h3>`
      : html`<p>${inline(part.text)}</p>`
  })
}

const levelCaptions = {
  A1: 'начальный',
  A2: 'базовый',
  B1: 'средний',
  B2: 'выше среднего',
  C1: 'продвинутый',
  C2: 'в совершенстве',
} satisfies Record<(typeof LearnLevel.options)[number], string>

function levelCaption(level: string) {
  const parsed = LearnLevel.safeParse(level)
  return parsed.success ? levelCaptions[parsed.data] : undefined
}

const compare = (a: string, b: string) => a.localeCompare(b, 'ru', { numeric: true })
const byLevel = (topics: ArticleSummary[]) =>
  Array.from(Map.groupBy(topics, ({ level }) => level))
    .sort(([a], [b]) => compare(a, b))
    .map(([level, entries]) => ({
      level,
      caption: levelCaption(level),
      entries: entries.toSorted((a, b) => compare(plainTitle(a.title), plainTitle(b.title))),
    }))
const byCourse = (articles: ArticleSummary[]) =>
  Array.from(
    Map.groupBy(articles, ({ courseSlug }) => courseSlug),
    ([slug, topics]) => ({
      slug,
      title: topics[0]?.courseTitle,
      id: learnReferenceCourseAnchor(slug),
      levels: byLevel(topics).map((level, index) => ({
        ...level,
        id: `${learnReferenceCourseAnchor(slug)}-level-${index + 1}`,
      })),
    }),
  )
const topicCount = (count: number) => countRu(count, ['тема', 'темы', 'тем'])

export function referenceIndex(
  layout: ReferenceLayout,
  articles: ArticleSummary[],
  seo: LearnReferenceSeo,
) {
  const courses = byCourse(articles)
  const levels = [...new Set(articles.map(({ level }) => level))].sort(compare)
  const description = defaultLearnReferenceSeo.description
  return referencePage(layout, {
    title: referenceTitle,
    description,
    seo,
    type: 'CollectionPage',
    breadcrumbs: [
      { label: 'Курсы', href: layout.appUrl },
      { label: referenceTitle, href: learnReferencePath },
    ],
    body: html`
      <header class="paper">
        <div class="container index-hero">
          <div class="intro">
            <p class="note">${topicCount(articles.length)} ${
              levels.length > 1
                ? html`— от <mark>${levels[0]}</mark> до <mark>${levels.at(-1)}</mark>`
                : html`· уровень <mark>${levels[0]}</mark>`
            }</p>
            <h1>${referenceTitle}</h1>
            <p class="lead">${description}</p>
          </div>
          <nav class="level-nav" aria-label="Уровни справочника">
            ${courses.map(
              ({ id, title, levels }) => html`<div>
              ${courses.length > 1 ? html`<a class="course-link" href="#${id}">${title}</a>` : ''}
              <ul class="level-tiles" role="list">
                ${levels.map(
                  ({ id, level, entries }) => html`<li>
                  <a href="#${id}"><strong>${level}</strong><span>${topicCount(entries.length)}</span></a>
                </li>`,
                )}
              </ul>
            </div>`,
            )}
          </nav>
        </div>
      </header>
      <div class="container index-content">
        ${courses.map(
          ({ slug, id, title, levels }) => html`<section class="course" id="${id}">
            <h2 class="${courses.length === 1 ? 'sr-only' : 'course-heading'}">${title}</h2>
            ${levels.map(
              ({ id, level, caption, entries }) => html`<section class="level" id="${id}">
                <header class="level-heading">
                  <h3>${level}</h3>
                  ${caption ? html`<p class="note">${caption}</p>` : ''}
                  <p class="level-count">${topicCount(entries.length)}</p>
                </header>
                <ul class="index-cards" role="list">
                  ${entries.map(
                    (entry) => html`<li>
                    <a href="${learnReferenceArticlePath(entry.key)}" aria-labelledby="topic-${entry.key}" aria-describedby="description-${entry.key}">
                      <strong id="topic-${entry.key}" class="card-title">${markedTitle(entry.title)}</strong>
                      <span id="description-${entry.key}" class="muted">${plainDescription(entry.description)}</span>
                      ${entry.example ? html`<span class="note card-example">${inline(entry.example)}</span>` : ''}
                    </a>
                  </li>`,
                  )}
                </ul>
              </section>`,
            )}
            <a class="text-link text-action" href="${new URL(`courses/${slug}`, layout.appUrl).href}">
              Перейти к урокам ${referenceIcon('arrow')}
            </a>
          </section>`,
        )}
      </div>
    `,
  })
}

function courseTopicGroups(
  levels: ReturnType<typeof byLevel>,
  current: string,
  currentLevel: string,
  courseSlug: string,
) {
  return html`
    ${levels.map(
      ({
        level,
        caption,
        entries,
      }) => html`<details class="disclosure topic-group" data-variant="toc"${level === currentLevel ? ' open' : ''}>
      <summary>${level}${caption ? ` · ${caption}` : ''}</summary>
      <ul class="topic-list" role="list">
        ${entries.map(
          ({ key, title }) => html`<li>
          ${
            key === current
              ? html`<a href="${learnReferenceArticlePath(key)}" aria-current="page">${referenceIcon('chevron')} ${plainTitle(title)}</a>`
              : html`<a href="${learnReferenceArticlePath(key)}">${plainTitle(title)}</a>`
          }
        </li>`,
        )}
      </ul>
    </details>`,
    )}
    <a class="text-link text-action all-topics" href="${learnReferenceCoursePath(courseSlug)}">
      Все темы курса ${referenceIcon('arrow')}
    </a>
  `
}

function outlineLinks(sections: readonly { id: string; number: string; heading: string }[]) {
  return html`<ol class="topic-list" role="list">
    ${sections.map(({ id, number, heading }) => html`<li><a href="#${id}"><span class="section-number" aria-hidden="true">${number}</span> ${heading}</a></li>`)}
    <li><a href="#mistakes">Частые ошибки</a></li>
    <li><a href="#quiz">Проверьте себя</a></li>
    <li><a href="#related">Связанные темы</a></li>
  </ol>`
}

function ruleSection(
  { heading, text, formula, examples }: LearnReferenceContent['sections'][number],
  id: string,
  number: string,
) {
  return html`<section id="${id}">
    <h2 class="section-heading"><span class="section-number" aria-hidden="true">${number}</span> <span>${heading}</span></h2>
    <div class="rule">
      <div class="prose">${richText(text)}</div>
      ${
        formula?.length
          ? html`<div class="formula">
            <p class="formula-label">Формула</p>
            <ul role="list">
              ${formula.map((line) => html`<li>${line}</li>`)}
            </ul>
          </div>`
          : ''
      }
    </div>
    ${
      examples?.length
        ? html`<ul class="study-grid examples" role="list" aria-label="Примеры">
        ${examples.map(
          ([example, translation]) => html`<li>
          <span class="example-text">${inline(example)}</span>
          <span class="muted">${inline(translation)}</span>
        </li>`,
        )}
      </ul>`
        : ''
    }
  </section>`
}

function mistakes(items: LearnReferenceContent['mistakes']) {
  return html`<section id="mistakes">
    <h2>Частые ошибки</h2>
    <ul class="study-grid mistakes" role="list">
      ${items.map(
        ({ wrong, right, note }) => html`<li>
          <p class="mistake-wrong">
            <span class="mistake-symbol" aria-hidden="true">×</span>
            <span class="sr-only">Ошибка</span>
            <s>${inline(wrong)}</s>
          </p>
          <p class="mistake-right">
            <span class="mistake-symbol" aria-hidden="true">✓</span>
            <span class="sr-only">Правильно</span>
            <strong>${inline(right)}</strong>
          </p>
          <p class="muted">${inline(note)}</p>
        </li>`,
      )}
    </ul>
  </section>`
}

function quiz(questions: LearnReferenceContent['quiz']) {
  return html`<section id="quiz">
    <h2>Проверьте себя</h2>
    <div class="study-grid quiz">
      ${questions.map(
        ({ prompt, options, answer, explanation }, index) => html`
        <fieldset>
          <legend><span>${index + 1}.</span> ${prompt}</legend>
          <div class="question-options">
            ${options.map((option) => html`<label><input type="radio" name="question-${index}" /> <span>${option}</span></label>`)}
          </div>
          <details class="disclosure" data-variant="quiet">
            <summary>Проверить ответ</summary>
            <div class="quiz-answer">
              <p><strong>Правильный ответ:</strong> ${options[answer]}</p>
              <span class="stamp" aria-hidden="true">Верно</span>
            </div>
            <p class="muted">${inline(explanation)}</p>
          </details>
        </fieldset>
      `,
      )}
    </div>
  </section>`
}

export function referenceArticlePage(
  layout: ReferenceLayout,
  article: {
    key: string
    courseSlug: string
    courseTitle: string
    hasPlacement: boolean
    content: LearnReferenceContent
    publishedAt: Date | null
  },
  topics: ArticleSummary[],
  related: ArticleSummary[],
  lesson: LessonLink | undefined,
) {
  const { key, courseSlug, courseTitle, hasPlacement, content, publishedAt } = article
  const title = plainTitle(content.title)
  const courseUrl = new URL(`courses/${courseSlug}`, layout.appUrl)
  const sections = content.sections.map((section, index) => ({
    ...section,
    id: `section-${index + 1}`,
    number: String(index + 1).padStart(2, '0'),
  }))
  const groups = courseTopicGroups(byLevel(topics), key, content.level, courseSlug)
  const outline = outlineLinks(sections)
  const breadcrumbs = [
    { label: 'Курсы', href: new URL('courses', layout.appUrl).href },
    { label: referenceTitle, href: learnReferencePath },
    { label: courseTitle, href: learnReferenceCoursePath(courseSlug) },
    { label: title, href: learnReferenceArticlePath(key) },
  ]
  return referencePage(layout, {
    title,
    description: plainDescription(content.description),
    type: 'Article',
    modified: publishedAt,
    breadcrumbs,
    body: html`
      <header class="paper">
        <div class="container article-hero">
          ${referenceBreadcrumbs(breadcrumbs)}
          <div class="intro">
            <p class="note">${content.level} · ${levelCaption(content.level) ?? 'уровень курса'}</p>
            <h1 id="reference-title">${markedTitle(content.title)}</h1>
            <div class="lead prose">${richText(content.intro)}</div>
          </div>
          ${
            lesson
              ? html`<div class="lesson-action">
                <a class="action" href="${new URL(`courses/${lesson.courseSlug}/lessons/${lesson.lessonId}`, layout.appUrl).href}">
                  Урок по теме ${referenceIcon('arrow')}
                </a>
                <p class="muted">Юнит · ${lesson.unitTitle}</p>
              </div>`
              : ''
          }
        </div>
      </header>
      <div class="container article-layout">
        <nav class="side-pane topics-sidebar" aria-label="Темы курса">${groups}</nav>
        <details class="disclosure nav-fold topics-fold" data-variant="card">
          <summary>Все темы</summary>
          <nav aria-label="Темы курса">${groups}</nav>
        </details>
        <details class="disclosure nav-fold outline-fold" data-variant="card">
          <summary>На странице</summary>
          <nav aria-label="На странице">${outline}</nav>
        </details>
        <article class="article" aria-labelledby="reference-title">
          ${sections.map((section) => ruleSection(section, section.id, section.number))}
          ${mistakes(content.mistakes)}
          ${quiz(content.quiz)}
        </article>
        <aside class="side-pane outline-sidebar" aria-label="К статье">
          <nav class="outline-nav" aria-label="На странице">
            <p class="side-heading" aria-hidden="true">На странице</p>
            ${outline}
          </nav>
          <section class="related" id="related">
            <h2 class="side-heading">Связанные темы</h2>
            ${
              related.length
                ? html`<ul class="related-links" role="list">
                ${related.map((entry) => html`<li><a href="${learnReferenceArticlePath(entry.key)}">${plainTitle(entry.title)}</a></li>`)}
              </ul>`
                : html`<a href="${learnReferenceCoursePath(courseSlug)}">Все темы курса</a>`
            }
            <a class="text-link text-action" href="${courseUrl.href}">Перейти к урокам ${referenceIcon('arrow')}</a>
          </section>
          ${
            hasPlacement
              ? html`<section class="placement-card">
                <h2 class="note">Не знаете свой уровень?</h2>
                <p>Тест подскажет, с какой темы начать.</p>
                <a class="text-link text-action" href="${courseUrl.href}/test">Пройти тест ${referenceIcon('arrow')}</a>
              </section>`
              : ''
          }
        </aside>
      </div>`,
  })
}
