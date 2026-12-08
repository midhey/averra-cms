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
  referenceBreadcrumbs,
  referenceIcon,
  referencePage,
  referenceTitle,
} from './reference-layout'

function courseSection(
  { id, slug, title, count, levels }: ReferenceCourse,
  appUrl: string,
  open: boolean,
) {
  return html`<details class="disclosure catalog-course" data-variant="quiet" data-catalog-course="${slug}"${open ? ' open' : ''}>
    <summary><h2>${title} <span class="muted">${topicCount(count)}</span></h2></summary>
    <div class="course-layout" id="${id}">
      <nav class="level-nav" aria-label="Уровни справочника">
        <p class="hand-note" aria-hidden="true">оглавление</p>
        <ul role="list">
          ${levels.map(
            ({ id, level, color, caption, entries }) => html`<li>
              <a href="#${id}">
                ${levelTag(level, color, 'tab')}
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
            <summary><h3>
              ${levelTag(caption ? `${level} · ${caption}` : level, color, 'tab')}
              <span class="level-count">${topicCount(entries.length)}</span>
            </h3></summary>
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
          ${referenceBreadcrumbs(breadcrumbs)}
          <div class="intro">
            <p class="hand-note" data-tilt="left">картотека · ${cardCount(count)}</p>
            <h1>${referenceTitle}</h1>
            <p class="lead">Каждая тема — на своей карточке: правило, примеры, ошибки и мини-тест.</p>
            <div class="catalog-controls" role="search" aria-label="Темы справочника" hidden>
              ${
                courses.length > 1
                  ? html`<label>
                      <span class="sr-only">Курс</span>
                      <select data-catalog-select>
                        <option value="">Все курсы</option>
                        ${courses.map(({ slug, title, count }) => html`<option value="${slug}">${title} · ${count}</option>`)}
                      </select>
                    </label>`
                  : ''
              }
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
