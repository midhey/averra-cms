import { type RecordFieldInput, RecordFields } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import {
  changeRecordFieldKind,
  newRecordField,
  recordFieldKindLabel,
  recordFieldKinds,
  suggestFieldName,
} from './record-fields'

const types = [{ key: 'portfolio', title: 'Портфолио' }]
const price: RecordFieldInput = {
  type: 'text',
  name: 'price',
  label: 'Цена',
  required: true,
  inCard: true,
  highlight: true,
}

describe('поля типа записей', () => {
  it('связь предлагается, только когда есть с чем связывать', () => {
    expect(recordFieldKinds(types)).toContain('relation')
    expect(recordFieldKinds([])).not.toContain('relation')
  })

  it('вид словами: у связи — с кем она', () => {
    const relation = changeRecordFieldKind(price, 'relation', types)
    expect(recordFieldKindLabel(relation, types)).toBe('Связь с «Портфолио»')
    // Тип успели удалить: ключ честнее пустоты
    expect(recordFieldKindLabel(relation, [])).toBe('Связь с «portfolio»')
    expect(recordFieldKindLabel(price, types)).toBe('Текст')
  })

  it('другой вид сохраняет подпись и ключ, а признаки карточки — только если их умеет', () => {
    const relation = changeRecordFieldKind(price, 'relation', types)
    expect(relation).toMatchObject({
      name: 'price',
      label: 'Цена',
      required: true,
      recordType: 'portfolio',
      inCard: true,
      highlight: false,
    })
    for (const kind of recordFieldKinds(types)) {
      const next = changeRecordFieldKind(price, kind, types)
      const issues = RecordFields.safeParse([next]).error?.issues ?? []
      // Признаки, которых новый вид не умеет, не должны мешать сохранить: выключить их нечем
      expect(
        issues.filter(({ path }) => path.includes('inCard') || path.includes('highlight')),
        kind,
      ).toEqual([])
    }
  })

  it('ключ из подписи свободен и не занимает название записи', () => {
    expect(suggestFieldName('Срок работ', [])).toBe('srok_rabot')
    expect(suggestFieldName('Срок работ', ['srok_rabot'])).toBe('srok_rabot_2')
    expect(suggestFieldName('Title', [])).toBe('title_2')
    expect(suggestFieldName('!!!', [])).toBe('field')
  })

  it('новое поле — текст, которому не хватает только подписи', () => {
    const filled = { ...newRecordField(), name: 'a', label: 'А' }
    expect(RecordFields.safeParse([filled]).success).toBe(true)
  })
})
