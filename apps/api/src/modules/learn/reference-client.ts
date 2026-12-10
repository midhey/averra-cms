import { learnReferencePath } from '@averra/schema'

export const referenceScriptPath = `${learnReferencePath}reference.js`

// Один статический ответ для справочника. Данные статей остаются в экранированном HTML.
export const referenceClientScript = String.raw`
(() => {
  function catalogSearch(index) {
    const controls = document.querySelector('.catalog-controls')
    const input = controls.querySelector('[data-catalog-search]')
    const select = controls.querySelector('[data-catalog-select]')
    const status = index.querySelector('[data-catalog-status]')
    const empty = index.querySelector('[data-catalog-empty]')
    const normalize = (text) => text.toLocaleLowerCase('ru').replace(/\s+/g, ' ').trim()
    const courses = Array.from(index.querySelectorAll('[data-catalog-course]'), (course) => {
      const links = new Map(
        Array.from(course.querySelectorAll('.level-nav a'), (link) => [link.hash, link]),
      )
      const levels = Array.from(course.querySelectorAll('[data-catalog-level]'), (level) => ({
        level,
        link: links.get('#' + level.querySelector('.index-cards').id),
        cards: Array.from(level.querySelectorAll('[data-catalog-card]'), (card) => ({
          card,
          text: normalize(card.textContent),
        })),
      }))
      return { course, levels }
    })
    let beforeSearch

    function filter() {
      const query = normalize(input.value)
      if (query && !beforeSearch) {
        beforeSearch = new Map(
          Array.from(index.querySelectorAll('details'), (entry) => [entry, entry.open]),
        )
      } else if (!query && beforeSearch) {
        for (const [entry, open] of beforeSearch) entry.open = open
        beforeSearch = undefined
      }
      let total = 0
      for (const { course, levels } of courses) {
        const selected = select.value === course.dataset.catalogCourse
        let matches = 0
        for (const { level, link, cards } of levels) {
          let count = 0
          for (const { card, text } of cards) {
            card.hidden = !text.includes(query)
            if (!card.hidden) count++
          }
          level.hidden = count === 0
          link.closest('li').hidden = count === 0
          if (query && count > 0) level.open = true
          matches += count
        }
        course.hidden = !selected || matches === 0
        if (selected) total += matches
        // Курс выбран селектом в шапке — он всегда раскрыт, строка курса скрыта
        if (selected) course.open = true
      }
      empty.hidden = total > 0
      status.textContent = query ? 'Найдено карточек: ' + total : ''
    }

    function markLevel() {
      for (const link of index.querySelectorAll('.level-nav a')) {
        if (link.hash === location.hash) link.setAttribute('aria-current', 'location')
        else link.removeAttribute('aria-current')
      }
    }

    input.addEventListener('input', filter)
    select.addEventListener('change', () => {
      filter()
      const chosen = courses.find(
        ({ course }) => course.dataset.catalogCourse === select.value,
      )?.course
      if (chosen) beforeSearch?.set(chosen, true)
    })
    window.addEventListener('hashchange', markLevel)
    markLevel()
    filter()
    index.dataset.catalogJs = ''
    controls.hidden = false
  }

  function articleNavigation(layout) {
    const article = layout.querySelector('article')
    const header = document.querySelector('.site-header.sticky')
    const sections = Array.from(article.querySelectorAll(':scope > section[id]'))
    const links = layout.querySelectorAll('[data-reference-outline] a')
    const meters = layout.querySelectorAll('[data-reading-meter]')
    let frame = 0
    let current = ''
    let percent = -1

    function updateReading() {
      frame = 0
      const headerHeight = header?.offsetHeight ?? 0
      const viewportHeight = window.innerHeight
      const readingLine = headerHeight + 40
      const atEnd = window.scrollY + viewportHeight >= document.documentElement.scrollHeight - 1
      // Внизу страницы заголовок по якорю может не дойти до линии чтения.
      const target = atEnd ? sections.find((item) =>
        '#' + item.id === location.hash && item.getBoundingClientRect().top >= headerHeight,
      ) : undefined
      const visible = sections.findLast((item) => item.getBoundingClientRect().top <= readingLine)
      const section = target ?? (atEnd && window.scrollY > 0 ? sections.at(-1) : visible) ?? sections[0]
      if (section.id !== current) {
        current = section.id
        for (const link of links) {
          if (link.hash === '#' + current) link.setAttribute('aria-current', 'location')
          else link.removeAttribute('aria-current')
        }
      }

      const { top, bottom, height } = article.getBoundingClientRect()
      const scrollable = Math.max(1, height - (viewportHeight - headerHeight))
      const value = bottom <= viewportHeight ? 100 : Math.round((headerHeight - top) * 100 / scrollable)
      const next = Math.min(100, Math.max(0, value))
      if (next !== percent) {
        percent = next
        for (const meter of meters) {
          meter.querySelector('progress').value = percent
          meter.lastElementChild.textContent = percent + '%'
          meter.hidden = false
        }
      }
    }

    function scheduleReading() {
      if (!frame) frame = requestAnimationFrame(updateReading)
    }

    for (const button of layout.querySelectorAll('[data-pane-toggle]')) {
      const key = 'averra:learn:reference:' + button.dataset.paneToggle
      const title = button.dataset.paneTitle
      const setExpanded = (expanded) => {
        button.setAttribute('aria-expanded', String(expanded))
        button.setAttribute('aria-label', (expanded ? 'Свернуть' : 'Развернуть') + ' «' + title + '»')
      }
      try {
        setExpanded(localStorage.getItem(key) !== 'folded')
      } catch {
        // При закрытом хранилище кнопка всё равно работает на текущей странице.
      }
      button.addEventListener('click', () => {
        const expanded = button.getAttribute('aria-expanded') === 'false'
        setExpanded(expanded)
        try {
          if (expanded) localStorage.removeItem(key)
          else localStorage.setItem(key, 'folded')
        } catch {
          // Состояние уже применено на странице.
        }
        scheduleReading()
      })
      button.hidden = false
    }
    window.addEventListener('scroll', scheduleReading, { passive: true })
    window.addEventListener('resize', scheduleReading)
    window.addEventListener('hashchange', scheduleReading)
    new ResizeObserver(scheduleReading).observe(article)
    scheduleReading()
  }

  const index = document.querySelector('[data-reference-index]')
  if (index) catalogSearch(index)
  const article = document.querySelector('[data-reference-article]')
  if (article) articleNavigation(article)

  const menu = document.querySelector('.reference-burger > details')
  menu?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menu.open) return
    menu.open = false
    menu.querySelector('summary').focus()
  })
})()
`
