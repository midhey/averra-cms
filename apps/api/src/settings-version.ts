import { settingsVersion } from '@averra/schema'
import { draftChanged } from './errors'

/** 409 на сохранение настроек, которые с тех пор поменяли: админка предложит загрузить свежие */
export const settingsChanged = () =>
  draftChanged('Настройки изменили в другом месте (другая вкладка или коллега), пока вы их правили')

/**
 * Поменялось ли сохранённое с тех пор, как его открыли. Сверять — в транзакции записи, под
 * блокировкой строки: иначе между сверкой и записью проскочит чужая. Без версии (прежняя вкладка
 * админки, скрипт) сверки нет. В базе уже ровно присланное — тоже не конфликт: это повтор после
 * потерянного ответа
 */
export const versionDiffers = (expected: string | undefined, saved: string, sent: string) =>
  expected !== undefined && expected !== saved && sent !== saved

/** То же для группы настроек: сверяются только поля, которые сохраняют (fields) */
export const settingsDiffer = (
  expected: string | undefined,
  saved: object,
  sent: object,
  fields: readonly string[] = Object.keys(sent),
) => versionDiffers(expected, settingsVersion(saved, fields), settingsVersion(sent, fields))
