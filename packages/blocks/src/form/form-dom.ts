/**
 * Свойства и методы формы в скриптах сайта — только через атрибуты и прототип. В DOM поле формы
 * с name="action" (method, submit, reset, elements, id, closest, append…) перекрывает одноимённое
 * свойство самой формы: form.action вернул бы поле, а form.submit() упал бы. Ключи полей задаёт
 * владелец сайта, поэтому код не должен зависеть от того, какие ключи он выбрал
 */

/** Адрес отправки по атрибуту action; без атрибута — адрес страницы, как у браузера */
export function formAction(form: HTMLFormElement): string {
  const doc = form.ownerDocument
  const raw = form.getAttribute('action')
  return new URL(raw === null || raw === '' ? doc.URL : raw, doc.baseURI).href
}

/** Явно ли у формы указан адрес отправки */
export const hasFormAction = (form: HTMLFormElement) => Boolean(form.getAttribute('action'))

/** Способ отправки по атрибуту method: get, если не указан */
export const formMethod = (form: HTMLFormElement) =>
  (form.getAttribute('method') ?? 'get').trim().toLowerCase()

/** Id формы по атрибуту */
export const formId = (form: HTMLFormElement) => form.getAttribute('id') ?? ''

/** Поля формы: элементы управления внутри неё (атрибут form= в блоках сайта не используется) */
export const formControls = (form: HTMLFormElement) =>
  Array.from(form.querySelectorAll<HTMLElement>('input, select, textarea, button'))

/** Прототип формы из окна этого документа: в тестах и iframe он свой */
function formPrototype(form: HTMLFormElement) {
  const view = form.ownerDocument.defaultView as (Window & typeof globalThis) | null
  return (view?.HTMLFormElement ?? HTMLFormElement).prototype
}

/** Обычная отправка формы — метод прототипа, а не form.submit */
export const submitForm = (form: HTMLFormElement) => formPrototype(form).submit.call(form)

/** Сброс формы — метод прототипа, а не form.reset */
export const resetForm = (form: HTMLFormElement) => formPrototype(form).reset.call(form)
