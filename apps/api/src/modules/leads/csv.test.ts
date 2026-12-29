import { describe, expect, it } from 'vitest'
import { CSV_BOM, csvCell, csvLine } from '../../csv'
import { leadCsvRow, leadsCsvHeader } from './csv'

describe('CSV заявок', () => {
  it.each([
    ['=1+1', `"'=1+1"`],
    ['+7 900 123-45-67', `"'+7 900 123-45-67"`],
    ['-2', `"'-2"`],
    ['@SUM(A1)', `"'@SUM(A1)"`],
    ['\t=1', `"'\t=1"`],
    ['\r=1', `"'\r=1"`],
  ])('начало формулы «%s» обезврежено апострофом', (value, cell) => {
    expect(csvCell(value)).toBe(cell)
  })

  it('обычные значения — в кавычках, кавычки удвоены, формула внутри строки не трогается', () => {
    expect(csvCell('Анна')).toBe('"Анна"')
    expect(csvCell('Сказал "да"')).toBe('"Сказал ""да"""')
    expect(csvCell('a=1')).toBe('"a=1"')
    expect(csvCell('строка 1\nстрока 2')).toBe('"строка 1\nстрока 2"')
  })

  it('разделитель «;» и CRLF в конце строки', () => {
    expect(csvLine(['a', 'b'])).toBe('"a";"b"\r\n')
  })

  // Порядок колонок выбирает выгрузка (exportColumns в repo.ts, проверен в leads.test.ts),
  // здесь — как строка заявки ложится под заданные подписи
  it('строка под заголовком: флажок — «да»/«нет», дата по Москве, нет поля — пустая ячейка, форма подвала подписана', () => {
    const columns = ['Имя', 'Перезвонить', 'Город'].map((label) => ({ label, nth: 1 }))
    const first = leadCsvRow(
      {
        createdAt: new Date('2026-10-15T09:30:00.000Z'),
        status: 'processed',
        pageSlug: 'o-nas',
        source: 'block',
        formTitle: 'Заявка',
        attribution: {
          utm_source: '=1+1',
          utm_campaign: 'x',
          pageUrl: 'https://site.test/o-nas',
          referrerDomain: 'search.test',
        },
        data: [
          { name: 'name', label: 'Имя', type: 'name', value: 'Анна' },
          { name: 'agree', label: 'Перезвонить', type: 'checkbox', value: true },
        ],
      },
      columns,
    )
    const second = leadCsvRow(
      {
        createdAt: new Date('2026-10-14T09:30:00.000Z'),
        status: 'new',
        pageSlug: 'index',
        source: 'footer',
        formTitle: 'Другая',
        data: [{ name: 'city', label: 'Город', type: 'text', value: 'Тверь' }],
      },
      columns,
    )
    expect(CSV_BOM + csvLine(leadsCsvHeader(columns)) + csvLine(first) + csvLine(second)).toBe(
      '\uFEFF"Дата (МСК)";"Статус";"Страница";"Форма";"Имя";"Перезвонить";"Город";"utm_source";"utm_medium";"utm_campaign";"utm_content";"utm_term";"Адрес страницы";"Домен Referer"\r\n' +
        '"15.10.2026, 12:30";"обработана";"/o-nas";"Заявка";"Анна";"да";"";"\'=1+1";"";"x";"";"";"https://site.test/o-nas";"search.test"\r\n' +
        '"14.10.2026, 12:30";"новая";"/";"Другая (подвал сайта)";"";"";"Тверь";"";"";"";"";"";"";""\r\n',
    )
  })
})
