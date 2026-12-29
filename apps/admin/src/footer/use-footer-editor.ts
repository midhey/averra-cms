import { Footer, sameFooter } from '@averra/schema'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { adoptFooterLook, onlyFooterLookChanged } from '../header/look-conflict'
import {
  type ChromeEditorOptions,
  type ChromePart,
  useChromeEditor,
} from '../header/use-chrome-editor'
import { queryKeys } from '../queries'

const footerPart: ChromePart<Footer, { draft: Footer; version: string }> = {
  place: 'footer',
  schema: Footer,
  same: sameFooter,
  adoptLook: adoptFooterLook,
  onlyLookChanged: onlyFooterLookChanged,
  queryKey: queryKeys.footer,
  async read(siteId) {
    const res = await api.sites[':siteId'].footer.$get({ param: { siteId } })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  async save(siteId, version, json) {
    const res = await api.sites[':siteId'].footer.$put({
      param: { siteId },
      query: { version },
      json,
    })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  async publish(siteId, version) {
    const res = await api.sites[':siteId'].footer.publish.$post({
      param: { siteId },
      query: { version },
    })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  async remove(siteId) {
    const res = await api.sites[':siteId'].footer.$delete({ param: { siteId } })
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  },
  words: {
    invalid: 'Подвал не сохранить: поправьте отмеченные поля',
    saved: 'Подвал сохранён. На сайте он появится после публикации',
    published: 'Подвал опубликован. Сайт пересобирается — через минуту он будет на всех страницах',
    changed: 'Черновик подвала изменили в другом месте, пока он был открыт',
    takeDown: {
      title: 'Убрать подвал со всех страниц сайта?',
      description: 'Внизу останутся ссылки на документы, настройки — черновиком.',
      confirmLabel: 'Убрать подвал',
      cancelLabel: 'Оставить',
    },
    takenDown: 'Подвал убрали с сайта. Сайт пересобирается',
    takeDownFailed: 'Не удалось убрать подвал',
  },
}

/** Форма подвала: публикация у неё своя, отдельная от шапки */
export const useFooterEditor = (options: ChromeEditorOptions<Footer>) =>
  useChromeEditor(footerPart, options)

export type FooterEditor = ReturnType<typeof useFooterEditor>
