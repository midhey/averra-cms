import { type SiteSettings, SiteSettingsPatch, type SiteSettingsPatchInput } from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react'
import { api } from '../api'
import { stableJson } from '../editor/draft-state'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { type FieldErrors, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { useFormErrors } from '../forms/use-form-errors'
import { queryKeys, siteSettingsQuery } from '../queries'
import { fieldError, hasUnsavedChanges } from './seo-format'
import { useReportUnsaved, useSaveAll } from './unsaved'

/** Настройки так, как их отдаёт API: сами настройки, адрес установки и адрес сайта */
export type SettingsView = InferResponseType<(typeof api.sites)[':siteId']['settings']['$get'], 200>

export type Notice = { kind: 'done' | 'error'; text: string }

/**
 * Фокус на первое поле формы с ошибкой — в порядке полей на экране. Имя поля — путь в настройках
 * (verification.yandex, redirects.2.to): так ошибки схемы и API ложатся на свои поля
 */
function focusFirstError(form: HTMLFormElement | null, errors: FieldErrors) {
  if (!form) return
  for (const element of Array.from(form.elements)) {
    const name = element.getAttribute('name')
    if (name && fieldError(errors, name) !== undefined && element instanceof HTMLElement) {
      element.focus()
      return
    }
  }
}

type SettingsFormOptions = {
  siteId: string
  /** Что сохраняет карточка: свои поля настроек */
  patch: SiteSettingsPatchInput
  /** Текст после сохранения: «Основное сохранено» */
  done: string
  /**
   * Сохранено: карточка берёт значения из ответа (API приводит адреса к одному виду). Если за
   * время запроса в карточке что-то набрали, не зовётся: набранное остаётся, его сохранят следующим
   */
  onSaved: (settings: SiteSettings) => void
}

/**
 * Форма одной карточки раздела «SEO»: проверка той же схемой, что у API (SiteSettingsPatch),
 * сохранение только своих полей (PATCH), ошибки у полей и итог. Сохранение пересобирает сайт —
 * экран сборки и обзор узнают о новой сборке, панель — о новом названии
 */
export function useSettingsForm({ siteId, patch, done, onSaved }: SettingsFormOptions) {
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const [notice, setNotice] = useState<Notice>()
  const parsed = SiteSettingsPatch.safeParse(patch)
  const form = useFormErrors(zodFieldErrors(parsed.error))
  // Сохранённое — из того же запроса, что у экрана: после сохранения его заменяет ответ API
  const { data: view } = useSuspenseQuery(siteSettingsQuery(siteId))
  const unsaved = hasUnsavedChanges(patch, view.settings)
  // Что отправили и что в карточке сейчас: правки, набранные за время запроса, ответ не затирает
  const sent = useRef('')
  const latest = useRef(patch)
  latest.current = patch

  const save = useMutation({
    mutationFn: async (body: SiteSettingsPatch) => {
      const res = await api.sites[':siteId'].settings.$patch({ param: { siteId }, json: body })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: async (view) => {
      queryClient.setQueryData(queryKeys.siteSettings(siteId), view)
      form.reset()
      if (stableJson(latest.current) === sent.current) onSaved(view.settings)
      setNotice({ kind: 'done', text: done })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId), exact: true }),
        queryClient.invalidateQueries({ queryKey: queryKeys.currentSite }),
        queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) }),
      ])
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.issues.length > 0) {
        const errors = issueFieldErrors(error.issues)
        form.showServerErrors(errors)
        setNotice({ kind: 'error', text: error.message })
        // Ошибки отрисуются со следующим кадром — фокус после них
        requestAnimationFrame(() => focusFirstError(formRef.current, errors))
      } else {
        setNotice({ kind: 'error', text: `Не удалось сохранить: ${messageOf(error)}` })
      }
    },
  })

  /** Отправить правки карточки, запомнив, какими они ушли */
  function send(body: SiteSettingsPatch) {
    sent.current = stableJson(patch)
    return save.mutateAsync(body)
  }

  /** Показать ошибки полей. false — сохранять нечего из-за ошибки */
  function validate() {
    form.attempt()
    setNotice(undefined)
    return parsed.success
  }
  const focusError = () => {
    if (!parsed.success) focusFirstError(formRef.current, zodFieldErrors(parsed.error))
  }
  // Единая «Сохранить» экрана (SEO) сохраняет карточки по очереди через эти функции
  useReportUnsaved(unsaved, {
    validate,
    focusError,
    save: async () => {
      if (!parsed.success) return false
      try {
        await send(parsed.data)
        return true
      } catch {
        // Причину показал onError: ошибка у поля или сообщение карточки
        return false
      }
    },
  })
  const everything = useSaveAll()

  // У карточек экрана с одной кнопкой нет submit-кнопки, а форма из нескольких полей без неё сама
  // не отправляется: Enter в текстовом поле сохраняет всё сам
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (!everything || event.key !== 'Enter' || event.defaultPrevented) return
    const target = event.target
    if (!(target instanceof HTMLInputElement)) return
    if (['button', 'submit', 'checkbox', 'radio', 'reset', 'file'].includes(target.type)) return
    event.preventDefault()
    everything.saveAll()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // У экрана одна кнопка: Enter в поле сохраняет всё, а не только эту карточку
    if (everything) {
      everything.saveAll()
      return
    }
    if (!unsaved) return
    if (!validate()) {
      focusError()
      return
    }
    if (parsed.success)
      send(parsed.data).catch(() => {
        // Причину показал onError
      })
  }

  return {
    formRef,
    errors: form.errors,
    /** Ошибка поля по имени: своя или у его частей */
    error: (name: string) => fieldError(form.errors, name),
    /** Поле поправили — ошибка от API у него уходит */
    clear: form.clearServerError,
    submit,
    onKeyDown,
    notice,
    pending: save.isPending,
    /** Есть правки, которых нет на сервере */
    unsaved,
    /** У экрана одна кнопка «Сохранить»: карточка своей не рисует */
    singleSave: everything !== null,
  }
}

export type SettingsForm = ReturnType<typeof useSettingsForm>
