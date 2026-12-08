export const referenceCss = `
* { box-sizing: border-box }
html { --header-offset: 9rem }
html:has(.site-header.sticky) { scroll-padding-block-start: var(--header-offset) }
body {
  --gutter: clamp(1rem, 3vw, 2.5rem);
  --column-gap: clamp(1.5rem, 2.4vw, 3rem);
  --topics-width: clamp(13rem, 16vw, 17.5rem);
  --outline-width: clamp(12rem, 16vw, 17.5rem);
  --aside-top: var(--space-4);
  display: flex;
  flex-direction: column;
  min-block-size: 100dvh;
  margin: 0;
  background: var(--color-background);
  color: var(--color-text);
  font: 1rem/1.55 var(--font-body), system-ui, sans-serif;
  overflow-wrap: anywhere;
}
body:has(.site-header.sticky) { --aside-top: var(--header-offset) }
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
  z-index: 5;
  inset-block-start: var(--space-2);
  inset-inline-start: var(--gutter);
}
.skip:focus { background: var(--color-surface); padding: var(--space-2) var(--space-3) }
.container { inline-size: calc(100% - 2 * var(--gutter)); margin-inline: auto }
.muted { color: var(--color-text-muted) }
.text-action {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-block-size: 2.75rem;
  font-weight: 700;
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
    background: color-mix(in srgb, var(--color-background) 88%, transparent);
    backdrop-filter: blur(12px);
    content: "";
  }
}
.top, .brand, .cabinet-nav { display: flex; align-items: center }
.top { flex-wrap: wrap; gap: var(--space-1) var(--space-3); padding-block: var(--space-2) }
.brand {
  flex: 1;
  min-inline-size: 0;
  min-block-size: 2.75rem;
  gap: var(--space-2);
  color: inherit;
  text-decoration: none;
}
.brand-name {
  font: var(--font-heading-weight) var(--font-size-title)/1.15 var(--font-heading);
  letter-spacing: -.01em;
  white-space: pre-line;
}
.brand img { flex: none; max-inline-size: 4.5rem; block-size: 2.25rem; object-fit: contain }
.cabinet-nav { flex: 1 0 100%; flex-wrap: wrap; order: 1; gap: var(--space-1) }
.cabinet-nav a, .account-action, .action {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-block-size: 2.75rem;
  border-radius: var(--radius-card);
  text-decoration: none;
}
.cabinet-nav a, .account-action {
  padding: var(--space-2);
  color: var(--color-text);
  font-size: var(--font-size-caption);
  font-weight: 600;
}
.cabinet-nav a:hover, .account-action:hover {
  background: var(--color-surface-accent);
  text-decoration: underline;
}
.cabinet-nav [aria-current] {
  background: var(--color-surface-accent);
  box-shadow: inset 0 -2px 0 var(--color-primary);
  font-weight: 750;
}
.account-action {
  padding-inline: var(--space-3);
  color: var(--color-action);
  border: 1px solid var(--color-primary);
}
.action {
  padding: var(--space-2) var(--space-4);
  background: var(--color-primary);
  color: var(--color-primary-text);
  font-weight: 700;
}
.action:hover { text-decoration: underline }
.action:focus-visible {
  outline-color: var(--learn-inverse-focus);
  outline-offset: -4px;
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
.paper {
  --paper-line: color-mix(in srgb, var(--color-border) 45%, var(--color-background));
  border-block-end: 1px solid var(--color-border);
  background-color: var(--color-background);
  background-image:
    linear-gradient(var(--paper-line) 1px, transparent 1px),
    linear-gradient(90deg, var(--paper-line) 1px, transparent 1px);
  background-size: 1.75rem 1.75rem;
}
.article-hero, .index-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: end;
  gap: var(--space-4) var(--column-gap);
  padding-block: clamp(1.5rem, 3.2vw, 3rem);
}
.article-hero > nav { align-self: start }
.intro { display: grid; gap: var(--space-3) }
.intro > .note {
  font-size: clamp(1.375rem, 1.15rem + .55vw, 1.875rem);
  transform: rotate(-1deg);
  transform-origin: left center;
}
.note {
  color: var(--learn-note-ink);
  font-family: var(--font-accent);
  font-style: var(--learn-note-style);
  font-size: var(--font-size-lead);
  font-weight: 600;
  line-height: 1.2;
}
mark {
  padding-inline: .08em;
  background: linear-gradient(transparent 54%, var(--color-surface-accent) 54% 92%, transparent 92%);
  color: var(--color-text);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
.lead { max-inline-size: 70ch; font-size: var(--font-size-lead) }
.lesson-action { display: grid; justify-items: start; gap: var(--space-2); font-size: var(--font-size-caption) }

.index-content, .article-layout { padding-block: clamp(1.5rem, 2.5vw, 2.5rem) var(--space-8) }
.level-nav, .course { display: grid; gap: var(--space-5) }
.level-tiles { display: flex; flex-wrap: wrap; gap: var(--space-2) }
.level-tiles a, .index-cards a, .related-links a {
  display: block;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  color: var(--color-text);
  text-decoration: none;
}
.level-tiles a {
  min-inline-size: 5rem;
  padding: var(--space-2) var(--space-3);
  line-height: 1.3;
}
.level-tiles strong, .level-tiles span { display: block }
.level-tiles strong { font: var(--font-heading-weight) var(--font-size-title)/1.2 var(--font-heading) }
.level-tiles span, .level-count { color: var(--color-text-muted); font-size: var(--font-size-caption) }
.course-link { display: inline-block; margin-block-end: var(--space-2); font-weight: 700 }
.course + .course { margin-block-start: var(--space-7) }
.level-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2) var(--space-4);
  margin-block-end: var(--space-3);
}
.level-heading h3 { font-size: var(--font-size-headline) }
.level-count { margin-inline-start: auto }
.index-cards, .study-grid { display: grid; gap: var(--space-3) }
.index-cards a {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  block-size: 100%;
  padding: var(--space-4);
}
.card-title, .example-text { font: var(--font-heading-weight) var(--font-size-title)/1.25 var(--font-heading) }
.card-example { margin-block-start: auto; padding-block-start: var(--space-1) }
.level-tiles a:hover, .index-cards a:hover, .related-links a:hover {
  border-color: var(--color-primary);
}
.level-tiles a:hover strong, .index-cards a:hover .card-title, .related-links a:hover {
  text-decoration: underline;
}
.course > .text-action { justify-self: start }

.article-layout {
  display: grid;
  grid-template-areas: "topics-fold" "outline-fold" "article" "outline";
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3) var(--column-gap);
}
.topics-fold { grid-area: topics-fold }
.outline-fold { grid-area: outline-fold }
.topics-sidebar { display: none; grid-area: topics }
.outline-sidebar {
  display: grid;
  grid-area: outline;
  align-content: start;
  gap: var(--space-5);
  margin-block-start: var(--space-5);
}
.outline-nav { display: none }
.side-heading, .formula-label {
  color: var(--color-text-muted);
  font: 750 var(--font-size-caption)/1.35 var(--font-body);
  letter-spacing: .06em;
  text-transform: uppercase;
}
.side-heading { margin-block-end: var(--space-2) }
.topic-group + .topic-group { margin-block-start: var(--space-2) }
.topic-list { display: grid; gap: var(--space-1); font-size: var(--font-size-caption) }
.topic-list a {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-card);
  color: var(--color-text);
  text-decoration: none;
}
.topic-list a:hover { background: var(--color-surface-accent); text-decoration: underline }
.topic-list [aria-current=page] {
  align-items: center;
  background: var(--color-surface-accent);
  font-weight: 750;
}
.topic-list a svg { color: var(--color-action) }
.all-topics { margin-block-start: var(--space-2); font-size: var(--font-size-caption) }
.related-links { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-block-end: var(--space-2) }
.related-links a { padding: var(--space-2) var(--space-3); font-size: var(--font-size-caption) }
.related .text-action { display: flex; inline-size: fit-content; font-size: var(--font-size-caption) }
.placement-card {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-card);
  background-color: var(--color-primary);
  background-color: light-dark(var(--color-primary), var(--color-surface));
  color: var(--color-primary-text);
  color: light-dark(var(--color-primary-text), var(--color-text));
  font-size: var(--font-size-caption);
}
.placement-card .note, .placement-card a { color: inherit }
.placement-card .note { font-size: var(--font-size-title) }
.placement-card a { justify-self: start }
.placement-card a:focus-visible {
  outline-color: var(--learn-inverse-focus);
  outline-color: light-dark(var(--learn-inverse-focus), var(--color-focus-ring));
}

.article {
  display: grid;
  grid-area: article;
  min-inline-size: 0;
  gap: clamp(2rem, 3.2vw, 3.5rem);
}
.article section { display: grid; gap: var(--space-4) }
.section-heading { display: flex; align-items: baseline; gap: var(--space-3) }
.section-number {
  color: var(--learn-note-ink);
  font: 600 .68em/1 var(--font-heading);
  font-variant-numeric: tabular-nums;
  flex: none;
  white-space: nowrap;
}
.topic-list .section-number { font-size: 1em }
.rule { display: grid; gap: var(--space-4) var(--column-gap); align-items: start }
.prose { display: grid; gap: var(--space-3) }
.prose > :is(p, ul) { max-inline-size: 70ch }
.prose ul { padding-inline-start: var(--space-5) }
.formula {
  position: relative;
  padding: var(--space-3) var(--space-4) var(--space-4) var(--space-6);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: 0 var(--space-2) var(--space-5) color-mix(in srgb, var(--color-text) 9%, transparent);
}
.formula::before {
  position: absolute;
  inset-block: 0;
  inset-inline-start: var(--space-4);
  border-inline-start: 2px solid color-mix(in srgb, var(--learn-note-ink) 50%, transparent);
  content: "";
}
.formula-label { margin-block-end: var(--space-2) }
.formula ul {
  --line-height: 1.875rem;
  background-image: repeating-linear-gradient(
    transparent 0 calc(var(--line-height) - 1px),
    color-mix(in srgb, var(--color-border) 60%, transparent) 0 var(--line-height)
  );
  font: var(--font-size-lead)/var(--line-height) var(--font-heading);
}
.formula li { white-space: pre-wrap }
.study-grid > * {
  min-inline-size: 0;
  padding: var(--space-4);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
}
.examples li, .mistakes li { display: grid; align-content: start; gap: var(--space-1) }
.examples .muted, .mistakes .muted, .quiz .muted { font-size: var(--font-size-caption) }
.mistakes li { gap: var(--space-2) }
.mistake-wrong, .mistake-right { display: flex; align-items: baseline; gap: var(--space-2) }
.mistake-wrong { color: var(--learn-note-ink) }
.mistake-symbol { flex: none; font-weight: 750 }
.mistake-right .mistake-symbol { color: var(--color-action) }

.quiz { align-items: start }
.quiz fieldset { margin: 0 }
.quiz legend {
  float: left;
  max-inline-size: 100%;
  padding: 0;
  margin-block-end: var(--space-3);
  font: var(--font-heading-weight) var(--font-size-lead)/1.3 var(--font-heading);
}
.quiz legend span {
  color: var(--color-text-muted);
  font: var(--font-size-caption)/1.3 var(--font-body);
}
.question-options { clear: both; display: flex; flex-wrap: wrap; gap: var(--space-2) }
.question-options label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-inline-size: 0;
  max-inline-size: 100%;
  min-block-size: 2.75rem;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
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
.stamp {
  display: grid;
  place-items: center;
  inline-size: 4rem;
  aspect-ratio: 1;
  border: 3px double var(--color-action);
  border-radius: 50%;
  color: var(--color-action);
  font-size: .75rem;
  font-weight: 800;
  letter-spacing: .07em;
  text-transform: uppercase;
  transform: rotate(-12deg);
}

.site-footer { color: var(--color-primary-text); background: var(--color-primary); font-size: var(--font-size-caption) }
.site-footer a { color: inherit }
.site-footer :focus-visible { outline-color: var(--learn-inverse-focus) }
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
  inline-size: 2.75rem;
  block-size: 2.75rem;
  place-items: center;
  border: 1px solid color-mix(in srgb, currentcolor 35%, transparent);
  border-radius: var(--radius-card);
  font-weight: 750;
  text-decoration: none;
}
.contact-icons a:hover { text-decoration: underline; border-color: currentcolor }
.footer-legal {
  padding-block: var(--space-3) var(--space-4);
  border-block-start: 1px solid color-mix(in srgb, currentcolor 20%, transparent);
}
.footer-legal span { margin-inline-end: auto }
.footer-legal a { display: inline-flex; min-block-size: 2.75rem; align-items: center; gap: var(--space-1) }
@media (min-width: 640px) {
  .top { gap: var(--space-5); padding-block: var(--space-3) }
  .brand { flex: initial; max-inline-size: 50% }
  .cabinet-nav { flex: 1; order: initial }
  .cabinet-nav a { padding-inline: var(--space-3) }
  .article-layout { row-gap: var(--space-5) }
  .index-cards { grid-template-columns: repeat(auto-fill, minmax(min(100%, 17.5rem), 1fr)) }
  .examples { grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr)) }
  .mistakes { grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr)) }
  .quiz { grid-template-columns: repeat(2, minmax(0, 1fr)) }
}
@media (min-width: 900px) {
  html { --header-offset: 5.75rem }
  .index-hero { grid-template-columns: repeat(2, minmax(0, 1fr)) }
  .level-nav { justify-self: end }
  .article-hero, .article-layout { grid-template-columns: minmax(0, 1fr) var(--outline-width) }
  .article-hero > nav { grid-column: 1 / -1 }
  .article-layout { grid-template-areas: "topics-fold topics-fold" "article outline" }
  .outline-fold { display: none }
  .outline-nav { display: block }
  .outline-sidebar { margin-block-start: 0 }
  .side-pane {
    position: sticky;
    inset-block-start: var(--aside-top);
    max-block-size: calc(100dvh - var(--aside-top) - var(--space-4));
    margin-inline: calc(-1 * var(--space-1));
    padding: var(--space-1);
    overflow: auto;
  }
  .rule:has(.formula) { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) }
  .formula { transform: rotate(-.6deg) }
}
@media (min-width: 1200px) {
  .article-hero, .article-layout {
    grid-template-columns: var(--topics-width) minmax(0, 1fr) var(--outline-width);
  }
  .article-hero > nav { grid-column: auto }
  .article-layout { grid-template-areas: "topics article outline" }
  .topics-fold { display: none }
  .topics-sidebar { display: block }
}
`
