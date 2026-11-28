// Тема известна до загрузки React и его стилей; запрет хранилища не мешает входу.
// Файл, а не inline-скрипт: без него админка работает под CSP без 'unsafe-inline' для скриптов
;(() => {
  let theme = 'light'
  try {
    const saved = localStorage.getItem('averra-admin-theme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') theme = saved
  } catch {}
  document.documentElement.dataset.theme = theme
  // Цвет пустого окна тоже выбран до загрузки CSS, чтобы не мигал светлый фон
  document.querySelector('meta[name="color-scheme"]').content =
    theme === 'system' ? 'light dark' : theme
})()
