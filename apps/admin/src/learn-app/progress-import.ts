import type { LearnProgressImport, LearnStudentState } from '@averra/schema'
import { englishBookProgress } from './english-book-progress'

/**
 * Прогресс из файла другого приложения. Каждый формат — отдельный адаптер, а курсы сайта для него
 * задаёт настройка кабинета. Без настройки чужие файлы не читаются: формат одного клиента не
 * должен срабатывать в кабинетах остальных
 */
export function foreignProgress(
  json: unknown,
  setting: LearnProgressImport | undefined,
): LearnStudentState | undefined {
  if (!setting) return undefined
  switch (setting.format) {
    case 'englishbook':
      return englishBookProgress(json, setting.courses)
  }
}
