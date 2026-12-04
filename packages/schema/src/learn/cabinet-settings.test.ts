import { expect, it } from 'vitest'
import {
  LearnCabinetHome,
  LearnCabinetSettingsUpdate,
  learnCabinetHomeLimits,
} from './cabinet-settings'

it('поддерживает прежние настройки и необязательное оформление главной', () => {
  const original = { achievementIcons: { perfect: 'star' } }
  expect(LearnCabinetSettingsUpdate.parse(original)).toEqual(original)
  expect(LearnCabinetSettingsUpdate.parse({ home: {} })).toEqual({ home: {} })
  expect(
    LearnCabinetHome.parse({ style: 'plain', title: '  *Тема* <b>урока</b>  ', note: ' ' }),
  ).toEqual({
    style: 'plain',
    title: '*Тема* <b>урока</b>',
    note: undefined,
  })
})

it('проверяет предел каждого текста, вид и известные поля', () => {
  for (const [field, limit] of Object.entries(learnCabinetHomeLimits)) {
    expect(LearnCabinetHome.safeParse({ [field]: 'а'.repeat(limit) }).success).toBe(true)
    expect(LearnCabinetHome.safeParse({ [field]: 'а'.repeat(limit + 1) }).success).toBe(false)
  }
  expect(LearnCabinetHome.safeParse({ style: 'unknown' }).success).toBe(false)
  expect(LearnCabinetHome.safeParse({ html: '<b>Урок</b>' }).success).toBe(false)
  expect(LearnCabinetSettingsUpdate.safeParse({ home: null }).success).toBe(false)
})
