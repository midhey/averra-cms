export const referenceCss = `
* { box-sizing: border-box }
[hidden] { display: none !important }
html {
  --header-height: calc(var(--size-control) + 2 * var(--space-2) + 1px);
  --sticky-header-height: 0px;
  scroll-padding-block-start: calc(var(--sticky-header-height) + var(--space-4));
}
html:has(.site-header.sticky) { --sticky-header-height: var(--header-height) }
body {
  --gutter: clamp(1rem, 3vw, 2.5rem);
  --column-gap: clamp(1rem, 2.4vw, 2.5rem);
  --aside-top: calc(var(--sticky-header-height) + var(--space-4));
  display: flex;
  flex-direction: column;
  min-block-size: 100dvh;
  margin: 0;
  overflow-wrap: anywhere;
}
main { flex: 1; min-inline-size: 0 }
p, ul, ol { margin: 0 }
[role=list] { padding: 0; list-style: none }
.sr-only:not(:focus) {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.skip {
  position: absolute;
  z-index: 6;
  inset-block-start: var(--space-2);
  inset-inline-start: var(--gutter);
}
.skip:focus { background: var(--color-surface); padding: var(--space-2) var(--space-3) }
.container { inline-size: min(77.5rem, 100% - 2 * var(--gutter)); margin-inline: auto }
.muted { color: var(--color-text-muted) }
.text-action {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-block-size: var(--size-control);
}
svg { flex: none }

.site-header {
  background: var(--color-background);
  border-block-end: 1px solid var(--color-border);
}
.site-header.sticky { position: sticky; inset-block-start: 0; z-index: 4 }
@supports (backdrop-filter: blur(1px)) {
  .site-header.sticky { background: transparent }
  .site-header.sticky::before {
    position: absolute;
    z-index: -1;
    inset: 0;
    background: color-mix(in srgb, var(--color-background) 90%, transparent);
    backdrop-filter: blur(12px);
    content: "";
  }
}
.top, .brand, .cabinet-nav { display: flex; align-items: center }
.top { gap: var(--space-5); padding-block: var(--space-2) }
.brand {
  min-inline-size: 0;
  min-block-size: var(--size-control);
  gap: var(--space-2);
  color: inherit;
  text-decoration: none;
}
.top > :is(.brand, .logoText) { max-inline-size: 33% }
.brand-name {
  overflow: hidden;
  font: var(--font-heading-weight) var(--font-size-title)/1.15 var(--font-heading);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.brand img { max-inline-size: 4.5rem; block-size: 2.25rem; object-fit: contain }
.brand img[data-image-only] { inline-size: auto; max-inline-size: min(15rem, 55vw); block-size: 2.5rem }
.brand img[data-image-only][data-size=small] { block-size: 2rem }
/* Разделы — как .nav кабинета (learn.module.scss): 15 px, серые, у текущего плашка с чертой */
.cabinet-nav { flex: 1; flex-wrap: wrap; gap: .25rem }
.cabinet-nav a {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-block-size: var(--size-control-small);
  padding: .5rem .875rem;
  border-radius: var(--radius-control);
  color: var(--color-text-muted);
  font-size: .9375rem;
  font-weight: 600;
  line-height: 1.55;
  text-decoration: none;
}
.cabinet-nav a:hover { background: var(--button-secondary-hover, var(--color-control-hover)) }
.cabinet-nav [aria-current] {
  background: color-mix(in srgb, var(--color-text) 8%, var(--color-background));
  box-shadow: inset 0 -2px 0 var(--color-primary);
  color: var(--color-text);
  font-weight: var(--font-weight-bold);
}
.site-header .reference-burger { display: none; padding-inline: 0 }
.reference-burger > details > nav { inset-inline: calc(-1 * var(--gutter)) }
@media (width < 64rem) {
  .site-header .top { display: none }
  .site-header .reference-burger { display: flex }
}

h1, h2, h3 {
  margin: 0;
  font-family: var(--font-heading);
  font-weight: var(--font-heading-weight);
  line-height: 1.18;
}
h1 { font-size: var(--font-size-display); line-height: 1.06; letter-spacing: -.02em }
h2 { font-size: var(--font-size-headline) }
h3 { font-size: var(--font-size-title) }
/* Обрезаем только по ширине: выпадающий список курса уходит ниже шапки */
.hero { position: relative; z-index: 3; border-block-end: 1px solid var(--color-border); overflow-x: clip }
.index-hero, .article-hero {
  display: grid;
  align-items: start;
  gap: var(--space-4) var(--column-gap);
  padding-block: var(--space-5) clamp(1.5rem, 4vw, 3rem);
}
.intro { display: grid; min-inline-size: 0; gap: var(--space-3) }
.lead { max-inline-size: 65ch; font-size: var(--font-size-lead) }
mark {
  padding-inline: .08em;
  color: inherit;
  background: linear-gradient(transparent 54%, var(--color-surface-accent) 54% 92%, transparent 92%);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.index-hero {
  position: relative;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  align-items: center;
}
.index-hero > .crumbs { grid-column: 1 / -1 }
.index-hero > .intro { position: relative; z-index: 1 }
.catalog-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-block-start: var(--space-2);
}
.catalog-controls label { flex: 1 1 12rem; min-inline-size: 0; max-inline-size: 20rem }
.catalog-controls :is(input, select, [data-part="trigger"]) {
  display: block;
  inline-size: 100%;
  min-inline-size: 0;
  min-block-size: var(--size-control);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-control-border);
  border-radius: var(--radius-control);
  color: var(--color-text);
  background: var(--paper);
  font: inherit;
}
.catalog-controls :is(select, [data-part="trigger"]) { font-weight: var(--font-weight-semibold); text-overflow: ellipsis }
.catalog-controls input::placeholder { color: var(--color-text-placeholder) }
.catalog-box {
  position: relative;
  inline-size: min(100%, 24rem);
  aspect-ratio: 2 / 1;
  justify-self: end;
  margin-block-start: var(--space-5);
  pointer-events: none;
}
.catalog-box > .hand-note {
  position: absolute;
  inset: -1em auto auto 0;
  font-size: var(--font-size-lead);
}
.catalog-divider {
  position: absolute;
  inset-block-end: calc(18% + var(--folder-position) * 4%);
  inset-inline-start: calc(4% + var(--folder-position) * 4%);
  display: flex;
  align-items: flex-start;
  inline-size: 72%;
  block-size: 52%;
  border-radius: var(--radius-card) var(--radius-card) 0 0;
  background: var(--level);
  box-shadow: var(--note-shadow);
}
.catalog-divider > .level-tag {
  margin-inline-start: calc(var(--space-1) + var(--folder-position) * 11%);
  transform: translateY(-96%);
}
.catalog-box-front {
  position: absolute;
  inset: auto 0 0;
  block-size: 38%;
  border-radius: var(--radius-card);
  background: color-mix(in oklab, var(--sticker-1) 42%, var(--color-action));
  box-shadow: inset 0 .3rem 0 var(--tape), var(--note-shadow);
}
.catalog-box-front {
  display: grid;
  place-items: center;
}
.catalog-box-front > span {
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-inner);
  background: var(--paper);
  color: var(--color-text);
  font-size: var(--font-size-caption);
  font-weight: var(--font-weight-semibold);
  letter-spacing: .08em;
  text-transform: uppercase;
}
@media (width < 48rem) {
  .index-hero { grid-template-columns: minmax(0, 1fr) }
  .index-hero .lead { max-inline-size: min(80%, 42ch) }
  .catalog-controls label { max-inline-size: none }
  .catalog-box {
    inset: var(--space-4) -3rem auto auto;
    position: absolute;
    inline-size: clamp(8.5rem, 29vw, 13rem);
    aspect-ratio: 1.75;
    opacity: .85;
  }
  .catalog-box > .hand-note { display: none }
  .catalog-divider > .level-tag { padding: 0 var(--space-1); font-size: var(--font-size-small) }
}
@media (width < 34rem) {
  .index-hero .intro > h1 { font-size: clamp(1.9rem, 8.2vw, 2.5rem) }
  .index-hero .lead { max-inline-size: 100% }
  .catalog-controls { display: grid }
  .catalog-box { inset-block-start: var(--space-5) }
  .catalog-box-front > span { display: none }
}

.index-content, .article-layout { padding-block: var(--space-5) var(--space-8) }
.index-content { display: grid; gap: var(--space-4) }
.catalog-empty { padding-block: var(--space-6); text-align: center; color: var(--color-text-muted) }
.catalog-course > summary {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}
.catalog-course > summary h2 {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  font-size: var(--font-size-title);
}
.catalog-course > summary h2 > span { font: var(--font-size-caption)/1.35 var(--font-body) }
.course-layout {
  --level-nav-height: calc(var(--size-control) + 2 * var(--space-2) + 1px);
  display: grid;
  align-items: start;
  gap: var(--space-4) var(--column-gap);
  padding-block-start: var(--space-3);
}
.level-nav {
  position: sticky;
  z-index: 2;
  inset-block-start: var(--sticky-header-height);
  min-inline-size: 0;
  padding-block: var(--space-2);
  border-block-end: 1px solid var(--color-border);
  background: var(--color-background);
}
.level-nav > .hand-note, .level-caption { display: none }
.level-nav > ul {
  display: flex;
  gap: var(--space-2);
  overflow-x: auto;
  scrollbar-width: none;
}
.level-nav > ul::-webkit-scrollbar { display: none }
.level-nav li { flex: none; max-inline-size: 100% }
.level-nav a {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-block-size: var(--size-control);
  padding-inline: var(--space-2);
  border-radius: var(--radius-control);
  color: var(--color-text);
  text-decoration: none;
}
.level-nav a:hover, .level-nav a[aria-current] {
  background: var(--color-surface-accent);
  color: var(--color-action);
}
.level-nav a:focus-visible { outline-offset: -2px }
.level-nav a[aria-current] .level-tag { text-decoration: underline }
.level-count { color: var(--color-text-muted); font: var(--font-size-caption)/1.3 var(--font-body) }
.catalog-groups { display: grid; gap: var(--space-5); min-inline-size: 0 }
.catalog-level > summary h3 {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: var(--space-2);
  inline-size: 100%;
  border-block-end: 2px solid var(--level);
}
.level-tag { max-inline-size: 100%; white-space: normal }
.catalog-level > summary .level-tag { padding: var(--space-2) var(--space-3); font-size: var(--font-size-title) }
.catalog-level > summary .level-count { flex: none; padding: var(--space-1) var(--space-2) }
.index-cards, .study-grid { display: grid; gap: var(--space-4) }
.index-cards {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 15.5rem), 1fr));
  padding: var(--space-4) var(--space-1);
  scroll-margin-block-start: calc(var(--level-nav-height) + var(--size-control));
}
.topic-card {
  block-size: 100%;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
}
.topic-card > header {
  justify-content: flex-start;
  padding: var(--space-1) var(--space-3) 0;
}
.topic-card > div { display: grid; gap: var(--space-2); padding-inline: var(--space-3) }
.card-title, .example-text { font: var(--font-heading-weight) var(--font-size-title)/1.25 var(--font-heading) }
.card-title { color: var(--color-text); text-decoration: none }
.topic-card:is(:hover, :focus-within) .card-title {
  text-decoration: underline 2px var(--color-link-line);
  text-underline-offset: .2em;
}
.card-example { display: block; max-inline-size: 100%; line-height: var(--paper-rule-size) }
.card-description { font-size: var(--font-size-caption) }
@media (width >= 64rem) {
  .course-layout { grid-template-columns: minmax(10rem, 13.5rem) minmax(0, 1fr) }
  .level-nav { inset-block-start: var(--aside-top); border: 0 }
  .level-nav > .hand-note { display: block; margin-block-end: var(--space-2) }
  .level-nav > ul { display: grid; overflow: visible }
  .level-nav a { padding-inline: var(--space-1); gap: var(--space-1) }
  .level-caption { display: inline; font-size: var(--font-size-caption) }
  .level-nav .level-count { margin-inline-start: auto }
  .index-cards { scroll-margin-block-start: var(--size-control) }
}

.article-hero {
  grid-template-areas: "crumbs crumbs" "meta sticker" "intro intro" "sample sample" "lesson lesson";
  grid-template-columns: minmax(0, 1fr) auto;
}
.article-hero > .crumbs { grid-area: crumbs }
.article-meta {
  grid-area: meta;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  align-self: center;
}
.article-hero .intro { grid-area: intro }
.article-callout {
  grid-area: sticker;
  display: flex;
  align-items: center;
  justify-content: end;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-1);
  pointer-events: none;
}
.hero-wave { font-size: var(--font-size-caption) }
.hero-sticker {
  inline-size: clamp(6rem, 23vw, 9rem);
  padding: var(--space-3);
}
.article-sample { grid-area: sample; position: relative; padding: var(--space-2) var(--space-3) }
.sample-sheet { inline-size: min(100%, 19rem) }
.sample-sheet .hand-note { display: block; font-size: var(--font-size-caption) }
.sample-arrow {
  position: absolute;
  inset: auto 0 calc(-1 * var(--space-2)) auto;
  font-size: var(--font-size-lead);
}
.lesson-action {
  grid-area: lesson;
  display: grid;
  justify-items: start;
  gap: var(--space-2);
  font-size: var(--font-size-caption);
}
.article-hero:not(:has(.article-sample)) { grid-template-rows: auto auto auto 0 auto; row-gap: var(--space-3) }
@media (width < 40rem) {
  .article-hero { gap: var(--space-3) var(--space-2) }
  .sample-sheet { inline-size: auto }
  .article-sample { margin-inline: var(--space-1); padding-inline: 0 }
  .sample-arrow { display: none }
  .lesson-action { justify-items: stretch }
}
@media (width >= 56.25rem) {
  .article-hero {
    grid-template-areas: "crumbs crumbs" "meta sticker" "intro sample" "lesson sample";
    grid-template-columns: minmax(0, 1fr) minmax(0, 22rem);
  }
  .article-hero:not(:has(.article-sample)) { grid-template-rows: auto; row-gap: var(--space-4) }
  .article-hero h1 { max-inline-size: 23ch }
  .hero-wave { margin-inline-end: auto; font-size: var(--font-size-title) }
  .sample-arrow { font-size: var(--font-size-title) }
}

.article-layout {
  --rail-width: 3.5rem;
  display: grid;
  grid-template-areas: "topics-fold" "outline-fold" "article" "outline";
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3) var(--column-gap);
}
.topics-fold { grid-area: topics-fold }
.outline-fold { grid-area: outline-fold }
.topics-sidebar { display: none; grid-area: topics }
.outline-sidebar { grid-area: outline; min-inline-size: 0 }
.outline-body { display: grid; gap: var(--space-5) }
.outline-nav, .pane-header, .pane-rail-label, .pane-rail-detail { display: none }
.side-heading {
  color: var(--color-text-muted);
  font: var(--font-weight-bold) var(--font-size-small)/1.35 var(--font-body);
  letter-spacing: .06em;
  text-transform: uppercase;
}
.pane-header { align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-2) }
.pane-toggle { padding-inline: var(--space-2); font-size: var(--font-size-caption) }
.topics-sidebar [aria-expanded=true] svg, .outline-sidebar [aria-expanded=false] svg { transform: rotate(180deg) }
.level-swatches { display: flex; gap: var(--space-1) }
.level-swatches > span {
  inline-size: .625rem;
  block-size: .625rem;
  border-radius: var(--radius-inner);
  background: var(--level);
}
.topic-group + .topic-group { margin-block-start: var(--space-2) }
.topic-group[data-variant=toc] > summary {
  padding-inline: var(--space-2);
  border-radius: var(--radius-control);
  color: var(--level-ink);
  background: var(--level);
  letter-spacing: normal;
  text-transform: none;
}
.group-count { margin-inline-start: auto; font-variant-numeric: tabular-nums }
.topic-list { display: grid; gap: var(--space-1); padding-block: var(--space-1); font-size: var(--font-size-caption) }
.topic-list a {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-control);
  color: var(--color-text);
  text-decoration: none;
}
.topic-list a:hover { background: var(--color-surface-accent); color: var(--color-action) }
.topic-list [aria-current] {
  background: var(--color-surface-accent);
  font-weight: var(--font-weight-bold);
}
.topic-list [aria-current=page] { align-items: center }
.topic-list a svg { color: var(--color-action) }
.outline-list a { border-inline-start: 2px solid var(--color-border); border-radius: 0 var(--radius-control) var(--radius-control) 0 }
.outline-list [aria-current=location] { border-inline-start-color: var(--hand-ink) }
.all-topics { margin-block-start: var(--space-2); font-size: var(--font-size-caption) }
.reading-meter {
  display: flex;
  flex: 1;
  gap: var(--space-2);
  align-items: center;
  min-inline-size: 0;
  color: var(--color-action);
  font-size: var(--font-size-small);
  font-weight: var(--font-weight-bold);
  font-variant-numeric: tabular-nums;
}
.reading-meter progress {
  appearance: none;
  flex: 1;
  inline-size: 100%;
  min-inline-size: 0;
  block-size: .3rem;
  overflow: hidden;
  border: 0;
  border-radius: var(--radius-pill);
  color: var(--hand-ink);
  background: var(--color-border);
  accent-color: var(--hand-ink);
}
.reading-meter progress::-webkit-progress-bar { background: var(--color-border) }
.reading-meter progress::-webkit-progress-value { background: var(--hand-ink) }
.reading-meter progress::-moz-progress-bar { background: var(--hand-ink) }
.related { margin-block-start: var(--space-3) }
.related-links {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  gap: var(--space-5) var(--space-3);
  padding: var(--space-5) var(--space-1) var(--space-3);
}
.topic-card[data-compact] > header {
  position: absolute;
  inset-block-end: 100%;
  inset-inline: var(--space-2) var(--space-2);
  padding: 0;
  border: 0;
}
.topic-card[data-compact] .level-tag { padding-block: var(--space-1); font-size: var(--font-size-small) }
.topic-card[data-compact] > div { padding: var(--space-3) }
.topic-card[data-compact] .card-title { font-size: var(--font-size-lead) }
.topic-card[data-compact] .card-example { font-size: var(--font-size-caption); line-height: 1.35 }
.related-note { font-size: var(--font-size-caption) }
.related .text-action { display: flex; inline-size: fit-content; font-size: var(--font-size-caption) }
.placement-card {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-card);
  color: var(--color-primary-text);
  background: var(--color-primary);
  font-size: var(--font-size-caption);
}
.placement-card a { justify-self: start; color: inherit }
.placement-card a:hover { color: inherit; text-decoration-color: currentcolor }
.placement-card a:focus-visible { outline-color: var(--learn-inverse-focus) }

.article {
  grid-area: article;
  display: grid;
  min-inline-size: 0;
  gap: clamp(2rem, 3.2vw, 3.5rem);
  container-type: inline-size;
}
.article section { display: grid; gap: var(--space-4) }
.section-heading { display: flex; align-items: baseline; gap: var(--space-3) }
.section-number {
  color: var(--hand-ink);
  font: var(--font-weight-semibold) .68em/1 var(--font-heading);
  font-variant-numeric: tabular-nums;
  flex: none;
  white-space: nowrap;
}
.topic-list .section-number { font-size: 1em }
.rule { display: grid; gap: var(--space-4) var(--column-gap); align-items: start }
.prose { display: grid; gap: var(--space-3) }
.prose > :is(p, ul) { max-inline-size: 70ch }
.prose ul { padding-inline-start: var(--space-5) }
.formula { border: 1px solid var(--color-border) }
.formula ul { font-family: var(--font-heading); font-size: var(--font-size-lead) }
.formula li { white-space: pre-wrap }
.study-grid > * {
  min-inline-size: 0;
  padding: var(--space-4);
  background: var(--paper);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
}
.examples li, .mistakes li { display: grid; align-content: start; gap: var(--space-1) }
.examples .muted, .mistakes .muted, .quiz .muted { font-size: var(--font-size-caption) }
.mistakes li { gap: var(--space-2) }
.mistake-wrong, .mistake-right { display: flex; align-items: baseline; gap: var(--space-2) }
.mistake-wrong { color: var(--color-danger-text) }
.mistake-symbol { flex: none; font-weight: var(--font-weight-bold) }
.mistake-right .mistake-symbol { color: var(--color-success-text) }
.quiz { align-items: start }
.quiz fieldset { margin: 0 }
.quiz legend {
  float: left;
  max-inline-size: 100%;
  padding: 0;
  margin-block-end: var(--space-3);
  font: var(--font-heading-weight) var(--font-size-lead)/1.3 var(--font-heading);
}
.quiz legend span { color: var(--color-text-muted); font: var(--font-size-caption)/1.3 var(--font-body) }
.question-options { clear: both; display: flex; flex-wrap: wrap; gap: var(--space-2) }
.question-options label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-inline-size: 0;
  max-inline-size: 100%;
  min-block-size: var(--size-control);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-control-border);
  border-radius: var(--radius-control);
  background: var(--color-background);
  cursor: pointer;
}
.question-options input { flex: none; margin: 0; accent-color: var(--color-primary) }
.question-options label:has(input:checked) {
  border-color: var(--color-primary);
  background: var(--color-surface-accent);
  box-shadow: inset 0 0 0 1px var(--color-primary);
}
.quiz details {
  margin-block-start: var(--space-3);
  padding-block-start: var(--space-2);
  border-block-start: 1px dashed var(--color-border);
}
.quiz-answer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-block: var(--space-2);
}
.quiz-answer .stamp { --stamp-size: 4rem }
@container (width >= 34rem) {
  .rule:has(.formula) { grid-template-columns: repeat(2, minmax(0, 1fr)) }
  .examples { grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr)) }
  .mistakes { grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)) }
  .quiz { grid-template-columns: repeat(2, minmax(0, 1fr)) }
}

@media (width >= 56.25rem) {
  .article-layout {
    --outline-width: clamp(12rem, 18vw, 15.5rem);
    grid-template-areas: "topics-fold topics-fold" "article outline";
    grid-template-columns: minmax(0, 1fr) var(--outline-width);
    row-gap: var(--space-5);
  }
  .article-layout:has(.outline-sidebar [aria-expanded=false]) { --outline-width: var(--rail-width) }
  .outline-fold { display: none }
  .outline-nav { display: grid; gap: var(--space-2) }
  .side-pane {
    position: sticky;
    inset-block-start: var(--aside-top);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: var(--space-2);
    min-inline-size: 0;
    max-block-size: calc(100dvh - var(--aside-top) - var(--space-4));
  }
  .pane-header { display: flex; padding: var(--space-1) }
  .pane-body { overflow: auto; overscroll-behavior: contain; padding: var(--space-1) }
  .side-pane:has(.pane-toggle[aria-expanded=false]) :is(.pane-body, .side-heading, .pane-action) { display: none }
  .side-pane:has(.pane-toggle[aria-expanded=false]) .pane-header { display: block }
  .pane-toggle[aria-expanded=false] {
    display: flex;
    flex-direction: column;
    inline-size: 100%;
    padding: var(--space-3) var(--space-1);
  }
  .pane-toggle[aria-expanded=false] :is(.pane-rail-label, .pane-rail-detail) { display: block }
  .pane-rail-label { writing-mode: vertical-rl; text-transform: uppercase; letter-spacing: .08em }
  .pane-rail-detail :is(.level-swatches, .reading-meter) { flex-direction: column }
  .pane-rail-detail progress { flex: auto; inline-size: 4.5rem; block-size: .3rem; writing-mode: vertical-lr }
  .related-links { grid-template-columns: minmax(0, 1fr) }
  .topics-sidebar { display: none }
}
@media (width >= 75rem) {
  .article-layout {
    --topics-width: clamp(12rem, 17vw, 15.5rem);
    grid-template-areas: "topics article outline";
    grid-template-columns: var(--topics-width) minmax(0, 1fr) var(--outline-width);
  }
  .article-layout:has(.topics-sidebar [aria-expanded=false]) { --topics-width: var(--rail-width) }
  .topics-fold { display: none }
  .topics-sidebar { display: grid }
}

/* Подвал — тот же цвет, что у кабинета: тема решает, акцент это или цвет текста */
.site-footer {
  --logo-inverse-ink: var(--learn-footer-ink);
  color: var(--learn-footer-ink);
  background: var(--learn-footer-fill);
  font-size: var(--font-size-caption);
}
.site-footer a { color: inherit }
.site-footer :focus-visible { outline-color: var(--learn-footer-ink) }
.site-footer address { margin-block-start: var(--space-1); font-style: normal }
.footer-main, .footer-legal {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-5);
}
.footer-main { justify-content: space-between; padding-block: var(--space-6) var(--space-5) }
.contact-icons { display: flex; flex-wrap: wrap; gap: var(--space-2) }
.contact-icons a {
  display: grid;
  inline-size: var(--size-control);
  block-size: var(--size-control);
  place-items: center;
  border: 1px solid color-mix(in srgb, currentcolor 35%, transparent);
  border-radius: var(--radius-control);
  font-weight: var(--font-weight-bold);
  text-decoration: none;
}
.contact-icons a:hover { background: color-mix(in srgb, currentcolor 12%, transparent) }
.footer-legal {
  padding-block: var(--space-3) var(--space-4);
  border-block-start: 1px solid color-mix(in srgb, currentcolor 20%, transparent);
}
.footer-legal span { margin-inline-end: auto }
.footer-legal a { display: inline-flex; min-block-size: var(--size-control); align-items: center; gap: var(--space-1) }
@media (width < 64rem) { .footer-legal .footer-site { display: none } }

/* Картотека по макету RefIndex3: во всю ширину с полями 40 px, слева оглавление 220 px */
@media (width >= 64rem) {
  .container { inline-size: calc(100% - 5rem) }
  .index-hero { padding-block: 3rem 2.25rem; grid-template-columns: minmax(0, 1fr) auto; gap: 3rem }
  .index-hero .intro { gap: .625rem }
  .index-hero .intro > .hand-note { font-size: 1.75rem }
  .index-hero h1 { font-size: 4rem; line-height: 1.02 }
  .index-hero .lead { max-inline-size: 60ch; font-size: 1.125rem }
  .catalog-controls { margin-block-start: .625rem; flex-wrap: nowrap }
  .catalog-controls label { flex: none; max-inline-size: none }
  .catalog-controls input { inline-size: 18.75rem }
  .catalog-controls :is(input, select) { padding: .6875rem .875rem; background: var(--color-surface) }
  .catalog-box { inline-size: 26.25rem; aspect-ratio: auto; block-size: 13.125rem; margin: 0 }
  .catalog-box > .hand-note { inset: -1.5rem auto auto -9rem; font-size: 1.375rem; rotate: -6deg }
  .course-layout { grid-template-columns: 13.75rem minmax(0, 1fr); column-gap: 2.5rem }
  .level-nav { padding-block-start: 2.25rem }
  .level-nav > .hand-note { font-size: 1.5rem; margin-block-end: .375rem }
  .level-nav > ul { gap: .25rem }
  .level-nav a { gap: .625rem; padding: .5rem .625rem; border-radius: var(--radius-control) }
  .catalog-groups { gap: 2.125rem; padding-block-start: 2.25rem }
}
.title-pencil {
  color: var(--hand-ink);
  font-family: var(--font-hand);
  font-size: .625em;
  font-weight: 400;
  vertical-align: middle;
}
/* Курс выбирают селектом в шапке (макет): со скриптом строки курсов не нужны */
[data-catalog-js] .catalog-course > summary { display: none }
.catalog-box-front {
  background: color-mix(in srgb, color-mix(in srgb, var(--level-4) 50%, var(--level-3)) 80%, var(--color-text));
  box-shadow: inset 0 .375rem 0 color-mix(in srgb, white 18%, transparent), 0 .875rem 1.75rem color-mix(in srgb, var(--color-text) 18%, transparent);
}
.catalog-box-front > span { font-weight: 800; letter-spacing: .1em; font-size: .75rem }

/* Оглавление: квадрат цвета уровня, код, подпись и число; текущий уровень — подложка */
.level-nav a::before {
  inline-size: .75rem;
  block-size: .75rem;
  flex: none;
  border-radius: 3px;
  background: var(--level);
  content: "";
}
.level-nav a:hover, .level-nav a[aria-current] {
  background: color-mix(in srgb, var(--color-border) 70%, var(--color-background));
  color: var(--color-text);
}
.level-nav a[aria-current] .level-code { text-decoration: none }
.level-caption { color: var(--color-text-muted); font-size: .875rem }
.level-nav .level-count { font-size: .8125rem }

/* Группа уровня: язычок «A1 начальный», линия цвета уровня, справа «19 карточек ▾» */
.catalog-level > summary h3 { align-items: end; border-block-end: 0 }
.level-heading {
  padding: .5rem 1.125rem;
  border-radius: .5rem .5rem 0 0;
  background: var(--level);
  color: var(--level-ink);
  font: var(--font-heading-weight) 1.625rem/1.3 var(--font-heading);
}
.level-heading-note { font: 500 1.375rem/1 var(--font-hand); font-style: var(--font-hand-style) }
.catalog-level > summary h3::after {
  flex: 1;
  order: 1;
  block-size: 2px;
  background: var(--level);
  content: "";
}
.catalog-level > summary .level-count { order: 2; padding: 0 0 0 .875rem; font-size: .875rem }

/* Карточка: шапка «№ 01 · A1» с красной чертой, название 21 px, пример рукописью, подпись внизу */
.index-cards {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16.25rem), 1fr));
  gap: 1.375rem 1.125rem;
  padding: 1.375rem 0 0;
}
.index-cards > li:nth-child(4n + 2) .topic-card { rotate: -1deg }
.index-cards > li:nth-child(4n + 3) .topic-card { rotate: .6deg }
.index-cards > li:nth-child(4n) .topic-card { rotate: -.5deg }
.topic-card:not([data-compact]) {
  display: flex;
  flex-direction: column;
  min-block-size: 12.25rem;
  border: 1px solid var(--color-border-subtle);
  border-radius: 4px;
  box-shadow: 0 2px 0 var(--color-border-subtle), 0 4px 0 var(--color-border);
}
.topic-card:not([data-compact]) > header {
  justify-content: space-between;
  padding: .5rem 1.25rem;
  border-block-end: 2px solid var(--paper-margin);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: .75rem;
  font-weight: 800;
  letter-spacing: .08em;
}
.topic-card:not([data-compact]) > div {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: .375rem;
  padding: .375rem 1.25rem 1rem;
}
.topic-card:not([data-compact]) .card-title { font-size: 1.3125rem; line-height: 1.75rem }
.topic-card:not([data-compact]) .card-example { color: var(--color-primary); font-size: 1.4375rem; line-height: 1.75rem }
.card-meta { margin-block-start: auto; color: var(--color-text-muted); font-size: .875rem; line-height: 1.75rem }

/* Статья (макет RefArticle2): «см. также» рукописью, заголовки разделов 32 px */
.side-heading.hand-note {
  color: var(--hand-ink);
  font: 400 1.5rem/1.2 var(--font-hand);
  font-style: var(--font-hand-style);
  letter-spacing: 0;
  text-transform: none;
}
@media (width >= 64rem) {
  .section-heading { font-size: 2rem }
  .article-hero h1 { font-size: 4rem; line-height: 1.04 }
}

/* Телефон (макет RefIndex3Mobile): уровни — пилюли с рамкой, карточки ниже */
@media (width < 64rem) {
  .level-nav a {
    padding: .375rem .75rem;
    border: 1px solid var(--color-control-border);
    border-radius: var(--radius-pill);
    background: var(--color-surface);
    font-size: .875rem;
  }
  .level-nav a[aria-current] { border-color: var(--color-text) }
  .topic-card:not([data-compact]) { min-block-size: 8.5rem }
}

/* Селект курса — со своей стрелкой ▾ и жирной подписью, как на макете */
.catalog-controls :is(select, [data-part="trigger"]) {
  appearance: none;
  padding-inline-end: 2.5rem;
  background-color: var(--color-surface);
  background-image:
    linear-gradient(45deg, transparent 50%, var(--color-text) 50%),
    linear-gradient(135deg, var(--color-text) 50%, transparent 50%);
  background-position: right 1.125rem center, right .8125rem center;
  background-repeat: no-repeat;
  background-size: .3125rem .3125rem;
  font-weight: 700;
}
`
