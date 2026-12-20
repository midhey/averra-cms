import {
  type LearnReferenceContent,
  learnReferenceArticlePath,
  learnReferenceCoursePath,
  learnReferencePath,
  parseTextBody,
} from '@averra/schema'
import { html } from 'hono/html'
import {
  headTitle,
  inline,
  levelTag,
  markedTitle,
  plainDescription,
  plainTitle,
  type ReferenceCourse,
  shortTitle,
  tape,
  topicCard,
  topicCount,
} from './reference-catalog'
import {
  type ReferenceLayout,
  referenceBreadcrumbs,
  referenceIcon,
  referencePage,
  referenceTitle,
} from './reference-layout'

type LessonLink = { courseSlug: string; lessonId: string; unitTitle: string }

function richText(text: string, heading: 'h2' | 'h3' = 'h3') {
  return parseTextBody(text).map((part) => {
    if (part.kind === 'list')
      return html`<ul>${part.items.map((item) => html`<li>${inline(item)}</li>`)}</ul>`
    if (part.kind === 'heading') {
      return heading === 'h2'
        ? html`<h2>${inline(part.text)}</h2>`
        : html`<h3>${inline(part.text)}</h3>`
    }
    return html`<p>${inline(part.text)}</p>`
  })
}

function courseTopicGroups(
  levels: ReferenceCourse['levels'],
  current: string,
  currentLevel: string,
  courseSlug: string,
) {
  return html`
    ${levels.map(
      ({
        level,
        caption,
        color,
        entries,
      }) => html`<details class="disclosure topic-group level-color" data-level="${color}" data-variant="toc"${level === currentLevel ? ' open' : ''}>
      <summary><span>${level}${caption ? ` · ${caption}` : ''}</span><span class="group-count"><span aria-hidden="true">${entries.length}</span><span class="sr-only">${topicCount(entries.length)}</span></span></summary>
      <ul class="topic-list" role="list">
        ${entries.map(
          ({ key, title }) => html`<li>
          ${
            key === current
              ? html`<a href="${learnReferenceArticlePath(key)}" aria-current="page">${referenceIcon('chevron')} ${shortTitle(title)}</a>`
              : html`<a href="${learnReferenceArticlePath(key)}">${shortTitle(title)}</a>`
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
  return html`<ol class="topic-list outline-list" role="list" data-reference-outline>
    ${sections.map(({ id, number, heading }) => html`<li><a href="#${id}"><span class="section-number" aria-hidden="true">${number}</span> ${heading}</a></li>`)}
    <li><a href="#mistakes">Частые ошибки</a></li>
    <li><a href="#quiz">Проверьте себя</a></li>
  </ol>`
}

function readingMeter(decorative = false) {
  return html`<span class="reading-meter" data-reading-meter hidden${decorative ? html` aria-hidden="true"` : ''}>
    <progress aria-label="Прочитано" value="0" max="100"></progress>
    <span aria-hidden="true">0%</span>
  </span>`
}

function levelSwatches(levels: ReferenceCourse['levels']) {
  return html`<span class="level-swatches" aria-hidden="true">${levels.slice(0, 6).map(({ color }) => html`<span class="level-color" data-level="${color}"></span>`)}</span>`
}

function paneHeader(
  title: string,
  pane: 'topics' | 'outline',
  railContent: ReturnType<typeof html>,
) {
  return html`<div class="pane-header">
    <p class="side-heading">${title}</p>
    <button class="ref-button pane-toggle" data-variant="secondary" data-size="small" type="button" hidden
      aria-controls="reference-${pane}" aria-expanded="true" aria-label="Свернуть «${title}»"
      data-pane-toggle="${pane}" data-pane-title="${title}">
      ${referenceIcon('chevron', 14)}
      <span class="pane-action">Свернуть</span>
      <span class="pane-rail-label">${title}</span>
      <span class="pane-rail-detail">${railContent}</span>
    </button>
  </div>`
}

function articleSample(content: LearnReferenceContent) {
  const example = content.sections.find(({ examples }) => examples?.length)?.examples?.[0]
  if (!example) return ''
  const [sample, explanation] = example
  return html`<div class="article-sample" aria-hidden="true">
    <div class="paper-sheet sample-sheet" data-rule="lined" data-tilt="left">
      ${tape()}
      <header>Пример</header>
      <div><p class="example-text">${inline(sample)}</p><p class="hand-note" data-size="small">${inline(explanation)}</p></div>
    </div>
    <span class="hand-note sample-arrow" data-arrow="up-right">
      <svg data-part="arrow" viewBox="0 0 130 70" stroke-width="4" aria-hidden="true">
        <path d="M6 60C40 62 80 50 110 18 M96 16l16-2-4 16" />
      </svg>
    </span>
  </div>`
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
          ? html`<div class="paper-sheet formula" data-rule="lined" data-tilt="left">
            ${tape('top-right')}
            <header>Формула</header>
            <div><ul role="list">
              ${formula.map((line) => html`<li>${line}</li>`)}
            </ul></div>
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
            ${options.map((option) => html`<label><input type="radio" name="question-${index}" /> <span data-part="option-text">${option}</span></label>`)}
          </div>
          <details class="disclosure" data-variant="quiet">
            <summary>Проверить ответ</summary>
            <div class="quiz-answer">
              <p><strong>Правильный ответ:</strong> ${options[answer]}</p>
              <span class="stamp" data-tone="success" data-size="small" data-tilt="left" aria-hidden="true">Верно</span>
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
  catalog: ReferenceCourse[],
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
  const course = catalog.find(({ slug }) => slug === courseSlug)
  const levels = course?.levels ?? []
  const currentLevel = levels.find(({ level }) => level === content.level)
  const currentTopic = currentLevel?.entries.find((entry) => entry.key === key)
  const summaries = new Map(
    catalog.flatMap(({ levels }) =>
      levels.flatMap(({ entries }) => entries.map((entry) => [entry.key, entry] as const)),
    ),
  )
  const related = content.related
    .filter((entryKey) => entryKey !== key)
    .map((entryKey) => summaries.get(entryKey))
    .filter((entry) => entry !== undefined)
  const groups = courseTopicGroups(levels, key, content.level, courseSlug)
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
      <header class="hero paper-grid">
        <div class="container article-hero">
          ${referenceBreadcrumbs(breadcrumbs)}
          <div class="article-meta">
            ${levelTag(currentTopic ? `№ ${currentTopic.number} · ${content.level}` : content.level, currentLevel?.color ?? 1)}
            ${currentLevel?.caption ? html`<p class="hand-note" data-tilt="left">${currentLevel.caption}</p>` : ''}
          </div>
          <div class="intro">
            <h1 id="reference-title">${markedTitle(headTitle(content.title))}</h1>
            <div class="lead prose">${richText(content.intro, 'h2')}</div>
          </div>
          <div class="article-callout" aria-hidden="true">
            <span class="hand-note hero-wave" data-arrow="wave">
              <svg data-part="arrow" viewBox="0 0 100 40" stroke-width="4" aria-hidden="true">
                <path d="M4 28c10-22 22-22 30 0s22 22 30 0 22-22 30 0" />
              </svg>
            </span>
            <div class="sticker hero-sticker" data-tone="3" data-font="hand" data-tilt="right">
              ${tape()}<p>Шаг за шагом ♡</p>
            </div>
          </div>
          ${articleSample(content)}
          ${
            lesson
              ? html`<div class="lesson-action">
                <a class="ref-button" data-variant="primary" href="${new URL(`courses/${lesson.courseSlug}/lessons/${lesson.lessonId}`, layout.appUrl).href}">
                  Урок по теме: «${lesson.unitTitle}» ${referenceIcon('arrow')}
                </a>
              </div>`
              : ''
          }
        </div>
      </header>
      <div class="container article-layout" data-reference-article>
        <div class="side-pane topics-sidebar">
          ${paneHeader('Все темы', 'topics', levelSwatches(levels))}
          <nav class="pane-body" id="reference-topics" aria-label="Темы курса">${groups}</nav>
        </div>
        <details class="disclosure nav-fold topics-fold" data-variant="card">
          <summary>${levelSwatches(levels)} <span>Все темы</span><span class="group-count muted" aria-hidden="true">${course?.count ?? ''}</span></summary>
          <nav aria-label="Темы курса">${groups}</nav>
        </details>
        <details class="disclosure nav-fold outline-fold" data-variant="card">
          <summary><span>На странице</span>${readingMeter(true)}</summary>
          <nav aria-label="На странице">${outline}</nav>
        </details>
        <article class="article" aria-labelledby="reference-title">
          ${sections.map((section) => ruleSection(section, section.id, section.number))}
          ${mistakes(content.mistakes)}
          ${quiz(content.quiz)}
        </article>
        <aside class="side-pane outline-sidebar" aria-label="К статье">
          ${paneHeader('На странице', 'outline', readingMeter(true))}
          <div class="pane-body outline-body" id="reference-outline">
            <nav class="outline-nav" aria-label="На странице">
              ${readingMeter()}
              ${outline}
            </nav>
            <section class="related" id="related">
              <h2 class="side-heading hand-note">см. также ↘</h2>
              ${
                related.length
                  ? html`<ul class="related-links" role="list">${related.map((entry) => topicCard(entry, true))}</ul>`
                  : html`<a class="text-link text-action" href="${learnReferenceCoursePath(courseSlug)}">Все темы курса ${referenceIcon('arrow')}</a>`
              }
              <a class="text-link text-action" href="${courseUrl.href}">Перейти к урокам ${referenceIcon('arrow')}</a>
            </section>
            ${
              hasPlacement
                ? html`<section class="placement-card">
                  <h2 class="hand-note" data-tone="text">Не знаете свой уровень?</h2>
                  <p>Тест подскажет, с какой темы начать.</p>
                  <a class="text-link text-action" href="${courseUrl.href}/test">Пройти тест ${referenceIcon('arrow')}</a>
                </section>`
                : ''
            }
          </div>
        </aside>
      </div>`,
  })
}
