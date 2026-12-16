import {
  defaultLearnReferenceSeo,
  type LearnReferenceSeo,
  learnReferencePath,
} from '@averra/schema'
import { html } from 'hono/html'
import {
  cardCount,
  levelTag,
  type ReferenceCourse,
  topicCard,
  topicCount,
} from './reference-catalog'
import {
  type ReferenceLayout,
  referenceIcon,
  referencePage,
  referenceTitle,
} from './reference-layout'

/**
 * Заголовок внутри <summary> диктор не слышит как заголовок: у summary роль «кнопка» (правило
 * dev/blocks.md, «Вопросы и ответы»). Поэтому summary — с текстом, а заголовок для навигации —
 * скрытый, первым внутри раскрытого содержимого: он есть там, где есть что читать
 */
function courseSection(
  { id, slug, title, count, levels }: ReferenceCourse,
  appUrl: string,
  open: boolean,
) {
  return html`<details class="disclosure catalog-course" data-variant="quiet" data-catalog-course="${slug}"${open ? ' open' : ''}>
    <summary><span class="catalog-course-title">${title} <span class="muted">${topicCount(count)}</span></span></summary>
    <h2 class="sr-only">${title}</h2>
    <div class="course-layout" id="${id}">
      <nav class="level-nav" aria-label="Уровни справочника">
        <p class="hand-note" aria-hidden="true">оглавление</p>
        <ul role="list">
          ${levels.map(
            ({ id, level, color, caption, entries }) => html`<li>
              <a href="#${id}" class="level-color" data-level="${color}">
                <strong class="level-code">${level}</strong>
                ${caption ? html`<span class="level-caption">${caption}</span>` : ''}
                <span class="level-count"><span aria-hidden="true">${entries.length}</span><span class="sr-only">${topicCount(entries.length)}</span></span>
              </a>
            </li>`,
          )}
        </ul>
      </nav>
      <div class="catalog-groups">
        ${levels.map(
          (
            { id, level, color, caption, entries },
            index,
          ) => html`<details class="disclosure catalog-level level-color" data-variant="quiet" data-level="${color}" data-catalog-level${index === 0 ? ' open' : ''}>
            <summary><span class="catalog-level-title">
              <span class="level-heading">${level}${caption ? html` <span class="level-heading-note">${caption}</span>` : ''}</span>
              <span class="level-count">${cardCount(entries.length)} <span aria-hidden="true">▾</span></span>
            </span></summary>
            <h3 class="sr-only">${level}${caption ? ` ${caption}` : ''}</h3>
            <ul class="index-cards" id="${id}" role="list">${entries.map((entry) => topicCard(entry))}</ul>
          </details>`,
        )}
        <a class="text-link text-action" href="${new URL(`courses/${slug}`, appUrl).href}">
          Перейти к урокам ${referenceIcon('arrow')}
        </a>
      </div>
    </div>
  </details>`
}

export function referenceIndex(
  layout: ReferenceLayout,
  courses: ReferenceCourse[],
  seo: LearnReferenceSeo,
) {
  const count = courses.reduce((sum, course) => sum + course.count, 0)
  const levels = [
    ...new Map(
      courses.flatMap(({ levels }) => levels.map((entry) => [entry.level, entry] as const)),
    ).values(),
  ].slice(0, 6)
  const description = defaultLearnReferenceSeo.description
  const breadcrumbs = [
    { label: 'Курсы', href: new URL('courses', layout.appUrl).href },
    { label: referenceTitle, href: learnReferencePath },
  ]
  return referencePage(layout, {
    title: referenceTitle,
    description,
    seo,
    type: 'CollectionPage',
    breadcrumbs,
    body: html`
      <header class="hero paper-grid">
        <div class="container index-hero">
          <div class="intro">
            <p class="hand-note" data-tilt="left">картотека · ${cardCount(count)}</p>
            <h1>${referenceTitle} <span class="title-pencil" aria-hidden="true">✎</span></h1>
            <p class="lead">Каждая тема — на своей карточке: правило, примеры, ошибки и мини-тест.</p>
            <div class="catalog-controls" role="search" aria-label="Темы справочника" hidden>
              <label>
                <span class="sr-only">Курс</span>
                <span class="select-menu" data-select>
                  <select data-catalog-select>
                    ${courses.map(({ slug, title, count }) => html`<option value="${slug}">${title} · ${count}</option>`)}
                  </select>
                </span>
              </label>
              <label>
                <span class="sr-only">Найти карточку</span>
                <input type="search" data-catalog-search placeholder="Найти карточку…" />
              </label>
            </div>
          </div>
          <div class="catalog-box" aria-hidden="true">
            <p class="hand-note" data-tilt="left">язычки — это уровни ↘</p>
            ${levels.toReversed().map(({ level, color }, index) => html`<div class="catalog-divider level-color" data-level="${color}" style="--folder-position:${levels.length - index - 1}">${levelTag(level, color, 'tab')}</div>`)}
            <span class="catalog-box-front"><span>Справочник</span></span>
          </div>
        </div>
      </header>
      <div class="container index-content" data-reference-index>
        <p class="sr-only" role="status" data-catalog-status></p>
        <p class="catalog-empty" data-catalog-empty hidden>Карточки не найдены</p>
        ${courses.map((course, index) => courseSection(course, layout.appUrl, index === 0))}
      </div>
    `,
  })
}
