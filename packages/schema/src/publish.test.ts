import { describe, expect, it } from 'vitest'
import {
  BUILD_WARNING_MAX_LENGTH,
  BUILD_WARNINGS_MAX,
  buildWarningsFrom,
  RENDER_WARNING_PREFIX,
  renderWarning,
} from './publish'

describe('предупреждения рендерера в выводе сборщика', () => {
  it('вынимает строки с общим началом, без повторов и посторонних строк', () => {
    const output = [
      'сборка идёт',
      renderWarning('Страница index, свой блок #b1 не выведен: нет поля «name»'),
      `\u001b[33m12:00:01 ${renderWarning('Скрипт сайта не выведен: Unexpected token')}\u001b[39m`,
      renderWarning('Страница index, свой блок #b1 не выведен: нет поля «name»'),
      `${RENDER_WARNING_PREFIX}   `,
      '{"peakRssBytes":1}',
    ].join('\r\n')
    expect(buildWarningsFrom(output)).toEqual([
      'Страница index, свой блок #b1 не выведен: нет поля «name»',
      // Хвост цвета терминала остаётся частью строки: его убирает API до разбора (plain)
      'Скрипт сайта не выведен: Unexpected token\u001b[39m',
    ])
  })

  it('режет длинные строки и большой список', () => {
    expect(buildWarningsFrom(renderWarning('x'.repeat(2000)))[0]).toHaveLength(
      BUILD_WARNING_MAX_LENGTH,
    )
    const many = Array.from({ length: BUILD_WARNINGS_MAX + 10 }, (_, index) =>
      renderWarning(`блок ${index}`),
    ).join('\n')
    const warnings = buildWarningsFrom(many)
    expect(warnings).toHaveLength(BUILD_WARNINGS_MAX)
    expect(warnings.at(-1)).toBe('…и ещё 11')
  })

  it('без предупреждений — пустой список', () => {
    expect(buildWarningsFrom('всё собрано\n')).toEqual([])
  })
})

describe('строка предупреждения', () => {
  it('многострочная причина — одной строкой: разбор вывода построчный', () => {
    const line = renderWarning('Свой блок не выведен:\n  ошибка в строке 3\r\n  и в строке 4')
    expect(line).toBe(
      `${RENDER_WARNING_PREFIX} Свой блок не выведен: ошибка в строке 3 и в строке 4`,
    )
    expect(buildWarningsFrom(line)).toEqual([
      'Свой блок не выведен: ошибка в строке 3 и в строке 4',
    ])
  })
})
