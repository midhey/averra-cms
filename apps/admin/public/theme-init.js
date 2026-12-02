// Тема известна до загрузки React и его стилей; запрет хранилища не мешает входу.
// Файл, а не inline-скрипт: без него админка работает под CSP без 'unsafe-inline' для скриптов
;(() => {
  const root = document.documentElement
  let theme = 'light'
  let appearance = 'averra'
  try {
    const saved = localStorage.getItem('averra-admin-theme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') theme = saved
    if (localStorage.getItem('averra-admin-appearance') === 'site') appearance = 'site'
  } catch {}
  root.dataset.theme = theme
  root.dataset.themeAppearance = appearance
  // Цвет пустого окна тоже выбран до загрузки CSS, чтобы не мигал светлый фон
  document.querySelector('meta[name="color-scheme"]').content =
    theme === 'system' ? 'light dark' : theme

  try {
    const palette = JSON.parse(localStorage.getItem('averra-admin-site-palette-v1'))
    const colorRoles = [
      'background',
      'accent',
      'accent-hover',
      'on-accent',
      'focus',
      'border',
      'wash',
    ]
    const colorKeys = [
      ...['light', 'dark'].flatMap((mode) =>
        colorRoles.map((role) => `--admin-site-${mode}-${role}`),
      ),
      '--admin-site-light-sidebar',
    ]
    const radius = '--admin-site-radius'
    // В localStorage могут оказаться произвольные данные. Берём только полный набор цветов и радиус.
    if (
      !palette ||
      typeof palette !== 'object' ||
      Object.keys(palette).length !== colorKeys.length + 1 ||
      !colorKeys.every((key) => {
        const value = palette[key]
        return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value)
      }) ||
      !['0', '4px', '8px', '16px'].includes(palette[radius])
    ) {
      return
    }
    for (const key of [...colorKeys, radius]) root.style.setProperty(key, palette[key])
    root.dataset.sitePalette = ''
    if (appearance === 'site') {
      const dark =
        theme === 'dark' ||
        (theme === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches)
      const background = dark ? '--admin-site-dark-background' : '--admin-site-light-background'
      root.style.backgroundColor = `var(--color-background, var(${background}))`
    }
  } catch {
    // Повреждённый кеш не должен мешать входу. При загрузке сайт пришлёт тему заново.
  }
})()
