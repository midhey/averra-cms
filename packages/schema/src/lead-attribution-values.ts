// Отдельный вход без Zod: модуль сайта остаётся маленьким, правила очистки общие с API.
export const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
] as const
export const ATTRIBUTION_PREFIX = '_av_'
/**
 * Ключ отправки формы: скрипт сайта кладёт в это поле случайный UUID один раз на показ формы,
 * и API по нему узнаёт повтор той же заявки (двойной клик, повтор после обрыва связи). Имя с «_»:
 * ключ поля формы начинается с буквы (FormFieldName), поэтому с полем формы оно не совпадёт
 */
export const SUBMISSION_KEY_FIELD = '_submission'
/**
 * Отметка скрипта сайта: запрос из окна несёт вход посетителя в кабинет. Прежний скрипт его не
 * передавал, и по его запросу не понять, гость это или вошедший, — такая заявка гостевой не считается
 */
export const SESSION_FIELD = '_session'
export const UTM_MAX_LENGTH = 200

export function cleanAttributionValue(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return /[\p{Cc}\p{Zl}\p{Zp}]/u.test(trimmed) ? '' : trimmed.slice(0, max)
}
