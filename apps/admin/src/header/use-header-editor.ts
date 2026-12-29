import { Header, sameHeader } from '@averra/schema'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { queryKeys } from '../queries'
import { adoptHeaderLook, onlyHeaderLookChanged } from './look-conflict'
import { type ChromeEditorOptions, type ChromePart, useChromeEditor } from './use-chrome-editor'

const headerPart: ChromePart<Header, { draft: Header; version: string }> = {
  place: 'header',
  schema: Header,
  same: sameHeader,
  adoptLook: adoptHeaderLook,
  onlyLookChanged: onlyHeaderLookChanged,
  queryKey: queryKeys.header,
  async read(siteId) {
    const res = await api.sites[':siteId'].header.$get({ param: { siteId } })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  async save(siteId, version, json) {
    const res = await api.sites[':siteId'].header.$put({
      param: { siteId },
      query: { version },
      json,
    })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  async publish(siteId, version) {
    const res = await api.sites[':siteId'].header.publish.$post({
      param: { siteId },
      query: { version },
    })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  async remove(siteId) {
    const res = await api.sites[':siteId'].header.$delete({ param: { siteId } })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  // У цели пункта одно поле выбора на страницу и блок
  errorPath: (path) => path.replace(/\.(page|block)$/, '.page'),
  words: {
    invalid: 'Шапку не сохранить: поправьте отмеченные поля',
    saved: 'Шапка сохранена. На сайте она появится после публикации',
    published: 'Шапка опубликована. Сайт пересобирается — через минуту она будет на всех страницах',
    changed: 'Черновик шапки изменили в другом месте, пока он был открыт',
    takeDown: {
      title: 'Убрать шапку со всех страниц сайта?',
      description: 'Настройки останутся черновиком.',
      confirmLabel: 'Убрать шапку',
      cancelLabel: 'Оставить',
    },
    takenDown: 'Шапку убрали с сайта. Сайт пересобирается',
    takeDownFailed: 'Не удалось убрать шапку',
  },
}

/** Форма шапки вместе с меню */
export const useHeaderEditor = (options: ChromeEditorOptions<Header>) =>
  useChromeEditor(headerPart, options)

export type HeaderEditor = ReturnType<typeof useHeaderEditor>
