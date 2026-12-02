import type { AdminSiteVariables } from '@averra/tokens/admin-theme'
import { useSyncExternalStore } from 'react'

export type AdminColorMode = 'light' | 'dark' | 'system'
export type AdminAppearance = 'averra' | 'site'

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Выбор уже применён. Закрытое хранилище влияет только на следующий запуск.
  }
}

export function setAdminColorMode(mode: AdminColorMode) {
  document.documentElement.dataset.theme = mode
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute('content', mode === 'system' ? 'light dark' : mode)
  save('averra-admin-theme', mode)
}

export function setAdminAppearance(appearance: AdminAppearance) {
  document.documentElement.dataset.themeAppearance = appearance
  save('averra-admin-appearance', appearance)
}

export function applyAdminSiteVariables(variables: AdminSiteVariables) {
  const root = document.documentElement
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
  root.dataset.sitePalette = ''
  save('averra-admin-site-palette-v1', JSON.stringify(variables))
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-theme-appearance'],
  })
  return () => observer.disconnect()
}

function readMode(): AdminColorMode {
  const mode = document.documentElement.dataset.theme
  return mode === 'dark' || mode === 'system' ? mode : 'light'
}

function readAppearance(): AdminAppearance {
  return document.documentElement.dataset.themeAppearance === 'site' ? 'site' : 'averra'
}

/** При открытии профиля в DOM уже записан выбор, восстановленный в theme-init.js. */
export function useAdminTheme() {
  const mode = useSyncExternalStore(subscribe, readMode)
  const appearance = useSyncExternalStore(subscribe, readAppearance)
  return { mode, appearance }
}
