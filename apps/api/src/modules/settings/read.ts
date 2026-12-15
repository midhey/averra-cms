import { readSiteSettings } from '@averra/schema'

// Поля, о которых уже сказали в лог: настройки читаются на каждом 404 сайта, а сообщение нужно
// одно — после отката версии оно повторялось бы на каждый заход
const reported = new Set<string>()

/**
 * Настройки сайта из базы. Поле, которое эта версия не понимает (его записала более новая, а
 * установку откатили), читается значением по умолчанию — и один раз попадает в лог. Непонятная
 * строка таблицы редиректов пропускается одна, остальные действуют; onSkippedRedirect узнаёт её
 * номер (админка предупреждает, что строка не действует)
 */
export function readStoredSettings(stored: unknown, onSkippedRedirect?: (row: number) => void) {
  return readSiteSettings(stored, (field, row) => {
    if (row !== undefined) onSkippedRedirect?.(row)
    const key = row === undefined ? field : `${field}.${row}`
    if (reported.has(key)) return
    reported.add(key)
    console.warn(
      row === undefined
        ? `Настройки сайта: поле «${field}» записано другой версией Averra и этой не понятно — ` +
            'до обновления действует значение по умолчанию, в базе поле не тронуто'
        : `Настройки сайта: строка ${row + 1} таблицы редиректов этой версии Averra не понятна — ` +
            'она не действует, остальные работают; в базе строка не тронута',
    )
  })
}
