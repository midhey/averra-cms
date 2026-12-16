import {
  ATTRIBUTION_PREFIX,
  cleanAttributionValue,
  SUBMISSION_KEY_FIELD,
  UTM_KEYS,
  UTM_MAX_LENGTH,
} from '@averra/schema/lead-attribution'
import { formAction, formMethod } from './form-dom'

const STORAGE_KEY = 'averra_lead_attribution'

/** Случайный UUID v4. randomUUID есть только в защищённом контексте (HTTPS, localhost) */
export function newSubmissionKey(crypto: Crypto | undefined) {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID()
  if (typeof crypto?.getRandomValues !== 'function') return undefined
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

/** Метки живут в одной вкладке; недоступное хранилище не мешает обычному POST. */
export function startLeadAttribution(
  doc: Document = document,
  win: Window & typeof globalThis = window,
) {
  const url = new URL(win.location.href)
  let saved: unknown = {}
  try {
    saved = JSON.parse(win.sessionStorage.getItem(STORAGE_KEY) ?? '{}')
  } catch {
    // Хранилище может быть запрещено настройками браузера.
  }
  const previous =
    typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {}
  const current = UTM_KEYS.some((key) => url.searchParams.has(key))
  let referrerDomain = cleanAttributionValue(previous.referrerDomain, 253)
  try {
    const referrer = new URL(doc.referrer)
    if (referrer.origin !== url.origin && ['http:', 'https:'].includes(referrer.protocol)) {
      referrerDomain = referrer.hostname
    }
  } catch {
    // При прямом заходе Referer пуст.
  }
  const attribution = {
    tags: UTM_KEYS.map(
      (key) =>
        [
          key,
          cleanAttributionValue(
            current ? url.searchParams.get(key) : previous[key],
            UTM_MAX_LENGTH,
          ),
        ] as const,
    ),
    referrerDomain,
  }
  try {
    win.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...Object.fromEntries(attribution.tags), referrerDomain }),
    )
  } catch {
    // Метки текущей страницы всё равно попадут в форму.
  }

  function fill(form: HTMLFormElement) {
    const action = new URL(formAction(form))
    if (formMethod(form) !== 'post' || !action.pathname.startsWith('/api/forms/')) return
    const values = {
      ...Object.fromEntries(attribution.tags),
      page_url: `${url.origin}${url.pathname}`,
      referrer: attribution.referrerDomain ? `https://${attribution.referrerDomain}/` : '',
    }
    for (const [key, value] of Object.entries(values)) {
      const name = `${ATTRIBUTION_PREFIX}${key}`
      let input = form.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)
      if (!input) {
        input = doc.createElement('input')
        input.type = 'hidden'
        input.name = name
        form.appendChild(input)
      }
      input.value = value
    }
    // Ключ отправки — один на показ формы: двойной клик и повтор после обрыва связи несут тот же
    // ключ, и API не сохранит вторую такую же заявку. Уже поставленный ключ не меняется
    const keyInput = form.querySelector<HTMLInputElement>(
      `input[type="hidden"][name="${SUBMISSION_KEY_FIELD}"]`,
    )
    if (!keyInput) {
      const key = newSubmissionKey(win.crypto)
      if (key) {
        const input = doc.createElement('input')
        input.type = 'hidden'
        input.name = SUBMISSION_KEY_FIELD
        input.value = key
        form.appendChild(input)
      }
    }
  }
  doc.querySelectorAll<HTMLFormElement>('form').forEach(fill)
  // Формы окон появляются после загрузки страницы; capture опережает их fetch-обработчик.
  doc.addEventListener(
    'submit',
    (event) => {
      const form = event.target
      if (form instanceof win.HTMLFormElement) fill(form)
    },
    true,
  )
}
