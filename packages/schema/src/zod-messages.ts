import { z } from 'zod'

/**
 * Сообщения об ошибках схем по-русски: самые частые случаи — своими словами, остальное берёт
 * русская локаль Zod. Настройка глобальная для Zod, поэтому её включает каждый процесс при
 * старте — админка, API, команды терминала и MCP: одна схема — одно сообщение везде
 */
export function setupZodMessages() {
  z.config(z.locales.ru())
  z.config({
    customError: (issue) => {
      if (issue.code === 'too_small' && issue.origin === 'string' && issue.minimum === 1) {
        return 'Поле не может быть пустым'
      }
      if (issue.code === 'too_big' && issue.origin === 'string') {
        return `Не больше ${issue.maximum} символов`
      }
      if (issue.code === 'too_small' && issue.origin === 'array') {
        return `Минимум элементов: ${issue.minimum}`
      }
      if (issue.code === 'too_big' && issue.origin === 'array') {
        return `Максимум элементов: ${issue.maximum}`
      }
      // Число набирают в обычном поле, и «1 500» или «12 м» приходит строкой: стандартное
      // «ожидалось число, получено string» человеку не говорит, что поправить
      if (issue.code === 'invalid_type' && issue.expected === 'number') {
        return typeof issue.input === 'string'
          ? 'Нужно число: только цифры, без пробелов и букв'
          : undefined
      }
      if (issue.code === 'invalid_type' && issue.expected === 'int') return 'Нужно целое число'
      // Обязательный текст ещё не набрали (адрес ссылки при набранном тексте кнопки): то же, что
      // пустая строка, а не «ожидалось string, получено undefined»
      if (
        issue.code === 'invalid_type' &&
        issue.expected === 'string' &&
        issue.input === undefined
      ) {
        return 'Поле не может быть пустым'
      }
      return undefined
    },
  })
}
