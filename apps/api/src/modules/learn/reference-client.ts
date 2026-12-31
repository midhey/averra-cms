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
    const header = document.querySelector('.site-header[data-sticky]')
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

  // Свой список вместо нативного на компьютере — та же разметка и логика, что у SelectMenu
  // кабинета (apps/admin/src/ui/SelectMenu.tsx). Select остаётся источником значения и фокуса
  function selectMenu(wrapper) {
    const select = wrapper.querySelector('select')
    const media = matchMedia('(pointer: fine) and (min-width: 40rem)')
    const trigger = document.createElement('span')
    trigger.dataset.part = 'trigger'
    trigger.setAttribute('aria-hidden', 'true')
    let list
    let active = -1
    const label = select.labels?.[0]?.textContent?.trim() || select.getAttribute('aria-label') || ''
    const options = () => Array.from(select.options)
    const syncLabel = () => {
      trigger.textContent = select.selectedOptions[0]?.label ?? ''
    }
    function close(refocus) {
      if (!list) return
      list.remove()
      list = undefined
      document.removeEventListener('pointerdown', outside)
      if (refocus) select.focus()
    }
    function outside(event) {
      if (!wrapper.contains(event.target)) close(false)
    }
    function mark() {
      for (const [position, item] of Array.from(list.children).entries()) {
        if (position === active) item.dataset.active = ''
        else delete item.dataset.active
      }
      list.setAttribute('aria-activedescendant', list.children[active]?.id ?? '')
      list.children[active]?.scrollIntoView({ block: 'nearest' })
    }
    function pick(position) {
      const option = options()[position]
      if (!option || option.disabled) return
      if (select.value !== option.value) {
        select.value = option.value
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
      close(true)
    }
    function step(from, delta) {
      const all = options()
      for (let position = from + delta; position >= 0 && position < all.length; position += delta)
        if (!all[position].disabled) return position
      return from
    }
    function open() {
      if (list || select.disabled) return
      list = document.createElement('div')
      list.dataset.part = 'list'
      list.setAttribute('role', 'listbox')
      list.tabIndex = -1
      if (label) list.setAttribute('aria-label', label)
      for (const [position, option] of options().entries()) {
        const item = document.createElement('div')
        item.id = (select.id || 'select') + '-option-' + position
        item.setAttribute('role', 'option')
        item.tabIndex = -1
        item.textContent = option.label
        item.setAttribute('aria-selected', String(option.selected))
        if (option.disabled) item.setAttribute('aria-disabled', 'true')
        item.addEventListener('pointerenter', () => {
          if (option.disabled) return
          active = position
          mark()
        })
        item.addEventListener('click', () => pick(position))
        list.append(item)
      }
      list.addEventListener('keydown', (event) => {
        const keys = {
          ArrowDown: () => { active = step(active, 1); mark() },
          ArrowUp: () => { active = step(active, -1); mark() },
          Home: () => { active = step(-1, 1); mark() },
          End: () => { active = step(options().length, -1); mark() },
          Enter: () => pick(active),
          ' ': () => pick(active),
          Escape: () => close(true),
          Tab: () => close(false),
        }
        const action = keys[event.key]
        if (!action) return
        if (event.key !== 'Tab') event.preventDefault()
        action()
      })
      wrapper.append(list)
      active = Math.max(0, select.selectedIndex)
      mark()
      list.focus({ preventScroll: true })
      document.addEventListener('pointerdown', outside)
    }
    function apply() {
      if (media.matches) {
        wrapper.dataset.enhanced = ''
        syncLabel()
        select.after(trigger)
      } else {
        close(false)
        delete wrapper.dataset.enhanced
        trigger.remove()
      }
    }
    wrapper.addEventListener('keydown', () => delete wrapper.dataset.pointer)
    trigger.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      wrapper.dataset.pointer = ''
      if (list) close(true)
      else {
        select.focus({ preventScroll: true })
        open()
      }
    })
    select.addEventListener('keydown', (event) => {
      if (!wrapper.hasAttribute('data-enhanced')) return
      if (['Enter', ' ', 'F4'].includes(event.key) || (event.altKey && event.key === 'ArrowDown')) {
        event.preventDefault()
        open()
      }
    })
    select.addEventListener('change', syncLabel)
    media.addEventListener('change', apply)
    apply()
  }

  for (const wrapper of document.querySelectorAll('[data-select]')) selectMenu(wrapper)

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
