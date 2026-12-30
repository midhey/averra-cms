import { beforeAll, describe, expect, it } from 'vitest'
import { form } from './blocks'
import { CONTACT_PATTERN, CONTACT_TITLE } from './contact-kind'
import {
  CONSENT_FIELD,
  EMAIL_PATTERN,
  FormField,
  fieldRules,
  formAnchorIssues,
  formFieldInput,
  formFieldTypes,
  HONEYPOT_FIELD,
  LeadSettings,
  leadValuesSchema,
  NOT_BLANK_PATTERN,
  patternRegExp,
} from './forms'
import { setupZodMessages } from './zod-messages'

beforeAll(setupZodMessages)

const field = (overrides: Partial<FormField> & Pick<FormField, 'type'>): FormField => ({
  name: overrides.type,
  label: 'Поле',
  required: false,
  ...overrides,
})

/**
 * Что сказал бы браузер о значении поля по его атрибутам: required, maxlength и pattern —
 * pattern собирается так же, как в браузере (^(?:…)$ с флагом v). Тип email браузер проверяет
 * ещё и сам, его образцы ниже подобраны так, чтобы это совпадало
 */
function browserAccepts(input: ReturnType<typeof formFieldInput>, raw: string) {
  // Значение type="email" браузер сам очищает от пробелов по краям (HTML: value sanitization)
  const value = input.element === 'input' && input.type === 'email' ? raw.trim() : raw
  if (input.element === 'checkbox') return !input.required || value !== ''
  if (value === '') return !input.required
  if (input.element === 'select') return input.options.includes(value)
  // Однострочное поле браузер не даст ввести с переводом строки — такие образцы не для него
  if (value.length > input.maxLength) return false
  if (input.element === 'input' && input.pattern) {
    return patternRegExp(input.pattern).test(value)
  }
  return true
}

function serverAccepts(fieldValue: FormField, value: string) {
  const values = value === '' ? {} : { [fieldValue.name]: value }
  return leadValuesSchema([fieldValue]).safeParse({ ...values, [CONSENT_FIELD]: 'yes' }).success
}

describe('id текста успеха', () => {
  it('блок с тем же id — ошибка; у блока без формы рядом — нет', () => {
    const text = { id: 'lead-sent', type: 'text' }
    expect(formAnchorIssues([text, { id: 'lead', type: 'form' }])).toEqual([
      { path: ['blocks', 0, 'id'], message: expect.stringContaining('«lead-sent»') },
    ])
    expect(formAnchorIssues([text, { id: 'lead', type: 'text' }])).toEqual([])
  })
})

describe('браузер и сервер проверяют поле одинаково', () => {
  const samples: Record<Exclude<FormField['type'], 'select' | 'checkbox'>, string[]> = {
    name: ['Анна', 'Анна-Мария Иванова', 'а'.repeat(100), 'а'.repeat(101), '', '   '],
    phone: [
      '+7 (900) 123-45-67',
      '89001234567',
      '12345',
      '1234',
      '+7 abc 1234567',
      '------',
      '1'.repeat(30),
      '1'.repeat(31),
      '',
    ],
    email: [
      'anna@example.ru',
      'a.b+c@mail.example.ru',
      "o'neil@example.ru",
      // IDN: как набрал человек и как отправляет Chrome (punycode)
      'anna@пример.рф',
      'anna@xn--e1afmkfd.xn--p1ai',
      'anna@example',
      'anna',
      'a b@c.ru',
      'a..b@example.ru',
      '.anna@example.ru',
      'anna@example.r',
      'a!b@example.ru',
      'a,b@example.ru',
      '   ',
      '',
    ],
    text: ['Любой текст', 'т'.repeat(200), 'т'.repeat(201), '', '  ', ' т '],
    textarea: ['Строка', 'т'.repeat(2000), 'т'.repeat(2001), ''],
  }

  for (const [type, values] of Object.entries(samples)) {
    for (const required of [true, false]) {
      it(`${type}, ${required ? 'обязательное' : 'необязательное'}`, () => {
        const definition = field({ type: type as FormField['type'], required })
        const input = formFieldInput(definition)
        for (const value of values) {
          expect(serverAccepts(definition, value), `сервер: «${value}»`).toBe(
            browserAccepts(input, value),
          )
        }
      })
    }
  }

  it('выбор из списка: только варианты', () => {
    const definition = field({
      type: 'select',
      required: true,
      options: [{ label: 'Ремонт' }, { label: 'Дизайн' }],
    })
    const input = formFieldInput(definition)
    expect(input).toMatchObject({ element: 'select', options: ['Ремонт', 'Дизайн'] })
    for (const value of ['Ремонт', 'Дизайн', 'Другое', '']) {
      expect(serverAccepts(definition, value), value).toBe(browserAccepts(input, value))
    }
  })

  it('флажок: обязательный должен быть отмечен, необязательный — false без значения', () => {
    const required = field({ type: 'checkbox', required: true })
    expect(serverAccepts(required, 'yes')).toBe(true)
    expect(serverAccepts(required, '')).toBe(false)
    const optional = field({ type: 'checkbox' })
    expect(leadValuesSchema([optional]).parse({ consent: 'yes' })).toEqual({
      checkbox: false,
      consent: true,
    })
    expect(leadValuesSchema([optional]).parse({ checkbox: 'yes', consent: 'yes' })).toEqual({
      checkbox: true,
      consent: true,
    })
  })

  it.each(['no', '0', 'false', 'on', 'true', ' yes', 'YES'])(
    'флажок со значением %j, которого форма не шлёт, — ошибка, а не догадка',
    (value) => {
      for (const required of [true, false]) {
        const result = leadValuesSchema([field({ type: 'checkbox', required })]).safeParse({
          checkbox: value,
          consent: 'yes',
        })
        expect(result.error?.issues[0]).toMatchObject({
          path: ['checkbox'],
          message: 'Неверное значение флажка: отметьте его в форме или снимите отметку',
        })
      }
    },
  )

  it('maxlength в браузере — предел схемы сервера', () => {
    for (const type of formFieldTypes) {
      const input = formFieldInput(field({ type, options: [{ label: 'a' }] }))
      if ('maxLength' in input) expect(input.maxLength).toBe(fieldRules[type].max)
    }
  })

  it('атрибуты полей: тип, автозаполнение, обязательность', () => {
    expect(formFieldInput(field({ type: 'phone', required: true }))).toMatchObject({
      element: 'input',
      type: 'tel',
      required: true,
      autoComplete: 'tel',
      inputMode: 'tel',
    })
    expect(formFieldInput(field({ type: 'email' }))).toMatchObject({
      type: 'email',
      required: false,
    })
    expect(formFieldInput(field({ type: 'textarea' }))).toEqual({
      element: 'textarea',
      name: 'textarea',
      required: false,
      maxLength: 2000,
    })
  })

  it('обязательное однострочное поле без своего шаблона — не из одних пробелов', () => {
    expect(formFieldInput(field({ type: 'name', required: true }))).toMatchObject({
      pattern: NOT_BLANK_PATTERN,
    })
    expect(formFieldInput(field({ type: 'text', required: true }))).toMatchObject({
      pattern: NOT_BLANK_PATTERN,
    })
    expect(formFieldInput(field({ type: 'text' }))).not.toHaveProperty('pattern')
    // У телефона и почты шаблон свой, и он тоже не пускает одни пробелы
    expect(formFieldInput(field({ type: 'email', required: true }))).toMatchObject({
      pattern: EMAIL_PATTERN,
    })
  })

  it('pattern собирается с флагом v, как в браузере', () => {
    for (const type of formFieldTypes) {
      const pattern = fieldRules[type].pattern
      if (pattern) expect(() => patternRegExp(pattern.source)).not.toThrow()
    }
  })
})

describe('заявка на сервере', () => {
  const fields = [
    field({ name: 'name', type: 'name', required: true }),
    field({ name: 'comment', type: 'textarea' }),
    field({ name: 'email', type: 'email' }),
  ]
  const parse = (values: Record<string, unknown>) =>
    leadValuesSchema(fields).safeParse({ consent: 'yes', ...values })

  it('перевод строки в однострочном поле — ошибка, а не тихая чистка', () => {
    const result = parse({ name: 'Анна\r\nBcc: x@evil.ru' })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['name'])
    expect(parse({ email: 'a@b.ru\nBcc: x@evil.ru' }).success).toBe(false)
  })

  it('в многострочном переводы строк можно, \\r\\n считается одним символом', () => {
    const result = parse({ name: 'Анна', comment: `${'а'.repeat(1000)}\r\n${'б'.repeat(999)}` })
    expect(result.success).toBe(true)
    expect(result.data?.comment).toBe(`${'а'.repeat(1000)}\n${'б'.repeat(999)}`)
  })

  it('в многострочном нет управляющих символов, кроме перевода строки и табуляции', () => {
    for (const comment of ['a\u0000b', 'a\u0008b', 'a\u000bb', 'a\u001fb', 'a\u007fb']) {
      const result = parse({ name: 'Анна', comment })
      expect(result.error?.issues[0], JSON.stringify(comment)).toMatchObject({
        path: ['comment'],
        message: 'Без управляющих символов',
      })
    }
    expect(parse({ name: 'Анна', comment: 'а\tб\nв' }).success).toBe(true)
  })

  it('пробелы по краям обрезаются, пустое необязательное — нет значения', () => {
    expect(parse({ name: '  Анна  ', comment: '   ' }).data).toEqual({
      name: 'Анна',
      comment: undefined,
      email: undefined,
      consent: true,
    })
  })

  it('обязательное из одних пробелов — «Заполните поле»', () => {
    const result = parse({ name: '   ' })
    expect(result.error?.issues[0]).toMatchObject({ path: ['name'], message: 'Заполните поле' })
  })

  it('неизвестные поля отбрасываются', () => {
    const result = parse({ name: 'Анна', admin: 'true', [HONEYPOT_FIELD]: '' })
    expect(result.data).not.toHaveProperty('admin')
    expect(result.data).not.toHaveProperty(HONEYPOT_FIELD)
  })

  it('без согласия заявка не проходит', () => {
    const result = leadValuesSchema(fields).safeParse({ name: 'Анна' })
    expect(result.error?.issues[0]).toMatchObject({
      path: [CONSENT_FIELD],
      message: 'Нужно согласие на обработку персональных данных',
    })
  })

  it.each(['no', '0', 'false', '', '   ', 'on', 'true', ' yes ', 'YES', 'yes\n'])(
    'согласие — только значение флажка: %j — согласия нет',
    (consent) => {
      const result = leadValuesSchema(fields).safeParse({ name: 'Анна', consent })
      expect(result.success).toBe(false)
      expect(result.error?.issues).toEqual([
        expect.objectContaining({
          path: [CONSENT_FIELD],
          message: 'Нужно согласие на обработку персональных данных',
        }),
      ])
    },
  )

  it('согласие значением флажка — true', () => {
    expect(parse({ name: 'Анна' }).data?.[CONSENT_FIELD]).toBe(true)
  })
})

describe('блок «Форма»', () => {
  const valid = form.example

  it('пример проходит схему и получает значения по умолчанию', () => {
    const props = form.props.parse(valid)
    expect(props.submitLabel).toBe('Отправить заявку')
    expect(props.fields[0]).toMatchObject({ name: 'name', required: true })
  })

  it('без ссылки на политику не проходит', () => {
    const { policyUrl: _, ...rest } = valid
    expect(form.props.safeParse(rest).success).toBe(false)
    expect(form.props.safeParse({ ...valid, policyUrl: 'javascript:alert(1)' }).success).toBe(false)
  })

  it('ссылка на текст согласия необязательна, но только безопасная', () => {
    const { consentUrl: _, ...withoutConsent } = valid
    expect(form.props.safeParse(withoutConsent).success).toBe(true)
    expect(form.props.safeParse({ ...valid, consentUrl: 'javascript:alert(1)' }).success).toBe(
      false,
    )
  })

  it('ключи полей уникальны, служебные заняты', () => {
    const twice = { ...valid, fields: [valid.fields[0], valid.fields[0]] }
    const result = form.props.safeParse(twice)
    expect(result.error?.issues[0]?.path).toEqual(['fields', 1, 'name'])
    for (const name of [HONEYPOT_FIELD, CONSENT_FIELD, 'Name', '1a', 'имя']) {
      const fields = [{ name, type: 'text', label: 'Поле' }]
      expect(form.props.safeParse({ ...valid, fields }).success, name).toBe(false)
    }
  })

  it('варианты — только у выбора из списка, и у него они обязательны', () => {
    const select = { name: 'service', type: 'select', label: 'Услуга' }
    expect(form.props.safeParse({ ...valid, fields: [select] }).success).toBe(false)
    const withOptions = { ...select, options: [{ label: 'Ремонт' }] }
    expect(form.props.safeParse({ ...valid, fields: [withOptions] }).success).toBe(true)
    const textWithOptions = { ...withOptions, type: 'text' }
    expect(form.props.safeParse({ ...valid, fields: [textWithOptions] }).success).toBe(false)
    const repeated = { ...select, options: [{ label: 'А' }, { label: 'А' }] }
    expect(form.props.safeParse({ ...valid, fields: [repeated] }).success).toBe(false)
  })

  it.each(['\n', '\r', '\r\n', '\u0000', '\t', '\u007f', '\u0085', '\u2028', '\u2029'])(
    'вариант выбора с %j не проходит блок — сервер такое значение не примет',
    (char) => {
      const option = { label: `Ремонт${char}ванной` }
      const select = { name: 'service', type: 'select', label: 'Услуга', options: [option] }
      const result = form.props.safeParse({ ...valid, fields: [select] })
      expect(result.error?.issues[0]).toMatchObject({
        path: ['fields', 0, 'options', 0, 'label'],
        message: 'Без переводов строки и управляющих символов',
      })
      // И правда не примет: значение выбора проверяется как одна строка
      const definition = field({ type: 'select', options: [option] })
      expect(serverAccepts(definition, option.label)).toBe(false)
    },
  )
})

describe('настройки заявок', () => {
  it('адресов уведомлений в них больше нет: их ведёт модуль уведомлений', () => {
    const base = { retentionDays: 180, confirmToVisitor: true }
    expect(LeadSettings.safeParse(base).success).toBe(true)
    expect(LeadSettings.safeParse({ ...base, recipients: [] }).success).toBe(false)
  })

  it('срок — от 7 дней до 5 лет', () => {
    const base = { confirmToVisitor: false }
    expect(LeadSettings.safeParse({ ...base, retentionDays: 6 }).success).toBe(false)
    expect(LeadSettings.safeParse({ ...base, retentionDays: 1826 }).success).toBe(false)
    expect(LeadSettings.safeParse({ ...base, retentionDays: 30 }).success).toBe(true)
  })
})

describe('контакт по способу связи', () => {
  const fields = [
    field({
      name: 'channel',
      type: 'select',
      required: true,
      options: [
        { label: 'Telegram', contact: 'telegram' },
        { label: 'ВКонтакте', contact: 'vk' },
        { label: 'Телефон', contact: 'phone' },
        { label: 'Почта', contact: 'email' },
        { label: 'Голубь' },
      ],
    }),
    field({ name: 'contact', type: 'text', required: true, contactBy: 'channel' }),
  ]
  const parse = (channel: string, contact: string) =>
    leadValuesSchema(fields).safeParse({ channel, contact, consent: 'yes' })

  it.each([
    ['Telegram', '@nickname'],
    ['Telegram', 'nick_name'],
    ['Telegram', 'https://t.me/nickname'],
    ['Telegram', 't.me/nickname/'],
    ['Telegram', '+7 (900) 123-45-67'],
    ['ВКонтакте', 'vk.com/nick.name'],
    ['ВКонтакте', 'https://m.vk.ru/id123'],
    ['ВКонтакте', '@nickn'],
    ['Телефон', '8 900 123-45-67'],
    ['Телефон', '+7(900)1234567'],
    ['Почта', 'anna@example.ru'],
    ['Голубь', 'на крыше, третий этаж'],
  ])('%s: «%s» принимается', (channel, contact) => {
    expect(parse(channel, contact).success).toBe(true)
  })

  it.each([
    ['Telegram', 'ab', 'Напишите ник вроде @nickname или номер телефона'],
    ['Telegram', '@abc', 'Напишите ник вроде @nickname или номер телефона'],
    ['Telegram', 'ник в телеграме', 'Напишите ник вроде @nickname или номер телефона'],
    ['ВКонтакте', 'ab', 'Вставьте ссылку на страницу, например vk.com/nickname'],
    ['ВКонтакте', 'abcd', 'Вставьте ссылку на страницу, например vk.com/nickname'],
    [
      'ВКонтакте',
      'https://example.com/nick',
      'Вставьте ссылку на страницу, например vk.com/nickname',
    ],
    ['Телефон', '12345', 'Похоже, в номере не хватает цифр: нужно от 10 до 15'],
    ['Телефон', 'abcdefghijk', 'Похоже, в номере не хватает цифр: нужно от 10 до 15'],
    ['Почта', 'anna', 'Проверьте адрес: в нём должны быть @ и точка'],
    ['Почта', 'anna@example', 'Проверьте адрес: в нём должны быть @ и точка'],
  ])('%s: «%s» — ошибка у поля контакта', (channel, contact, message) => {
    const result = parse(channel, contact)
    expect(result.success).toBe(false)
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['contact'], message })])
  })

  it('ошибка другого поля не прячет ошибку контакта: форму правят за один раз', () => {
    const withName = [field({ name: 'name', type: 'name', required: true }), ...fields]
    const result = leadValuesSchema(withName).safeParse({
      name: '',
      channel: 'Telegram',
      contact: 'ab',
      consent: 'yes',
    })
    expect(result.error?.issues.map((issue) => issue.path[0]).sort()).toEqual(['contact', 'name'])
  })

  it('контакт, не прошедший свою проверку, даёт одну ошибку, а не две', () => {
    const long = parse('Telegram', 'a'.repeat(300))
    expect(long.error?.issues.filter((issue) => issue.path[0] === 'contact')).toHaveLength(1)
    const multiline = parse('Telegram', '@nick\nname')
    expect(multiline.error?.issues.filter((issue) => issue.path[0] === 'contact')).toHaveLength(1)
  })

  it('не объект — обычный отказ, а не исключение', () => {
    for (const value of [null, undefined, 'строка', 5]) {
      expect(leadValuesSchema(fields).safeParse(value).success).toBe(false)
    }
  })

  it('канал не выбран или не из списка — ошибка самого выбора, контакт не проверяется', () => {
    const none = leadValuesSchema(fields).safeParse({ contact: 'ab', consent: 'yes' })
    expect(none.error?.issues.map((issue) => issue.path)).toEqual([['channel']])
    const wrong = parse('Факс', 'ab')
    expect(wrong.error?.issues.map((issue) => issue.path)).toEqual([['channel']])
  })

  it('в браузере — только общее правило: не короче 5 знаков, без пробелов по краям', () => {
    const input = formFieldInput(fields[1] as FormField)
    expect(input).toMatchObject({
      element: 'input',
      pattern: CONTACT_PATTERN,
      title: CONTACT_TITLE,
    })
    if (input.element !== 'input' || !input.pattern) throw new Error('нет pattern')
    const accepts = (value: string) => patternRegExp(input.pattern as string).test(value)
    expect(accepts('ab')).toBe(false)
    expect(accepts('@abc')).toBe(false)
    expect(accepts(' abcde')).toBe(false)
    expect(accepts('@nick')).toBe(true)
    expect(accepts('+7 900 123-45-67')).toBe(true)
    // То, что браузер пропустил, но сервер по выбранному способу не примет — страница ошибки
    expect(accepts('abcdef') && !parse('Телефон', 'abcdef').success).toBe(true)
  })

  it('блок: contactBy должен указывать на выбор с видами связи', () => {
    const base = { policyUrl: '/privacy', title: 'Запись' }
    const ok = form.props.safeParse({ ...base, fields })
    expect(ok.success).toBe(true)
    const noSelect = form.props.safeParse({
      ...base,
      fields: [field({ name: 'contact', type: 'text', contactBy: 'channel' })],
    })
    expect(noSelect.error?.issues[0]).toMatchObject({
      path: ['fields', 0, 'contactBy'],
      message: 'Поля «channel» в форме нет',
    })
    const notSelect = form.props.safeParse({
      ...base,
      fields: [
        field({ name: 'channel', type: 'text' }),
        field({ name: 'contact', type: 'text', contactBy: 'channel' }),
      ],
    })
    expect(notSelect.error?.issues[0]?.message).toBe('Поле «channel» — не выбор из списка')
    const noKinds = form.props.safeParse({
      ...base,
      fields: [
        field({ name: 'channel', type: 'select', options: [{ label: 'Один' }] }),
        field({ name: 'contact', type: 'text', contactBy: 'channel' }),
      ],
    })
    expect(noKinds.error?.issues[0]?.message).toBe('У вариантов поля «channel» не указан вид связи')
  })

  it('contactBy — только у строки текста, вид связи — только у вариантов выбора', () => {
    expect(FormField.safeParse(field({ type: 'phone', contactBy: 'channel' })).success).toBe(false)
    expect(
      FormField.safeParse(field({ type: 'text', options: [{ label: 'a', contact: 'phone' }] }))
        .success,
    ).toBe(false)
  })
})
