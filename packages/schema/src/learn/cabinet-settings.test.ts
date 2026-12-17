import { expect, it } from 'vitest'
import {
  LearnCabinetHome,
  LearnCabinetSettings,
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

it('принимает логотип со светлым вариантом и необязательным тёмным', () => {
  const light = '275e2d57-beea-401f-ba32-10192c3fd5bc'
  const dark = '4a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
  const settings = { achievementIcons: {} }
  expect(LearnCabinetSettings.parse(settings)).toEqual(settings)
  expect(LearnCabinetSettings.parse({ ...settings, logo: { light } }).logo).toEqual({ light })
  expect(LearnCabinetSettings.parse({ ...settings, logo: { light, dark } }).logo).toEqual({
    light,
    dark,
  })
  for (const logo of [{ dark }, { light, dark: 'битый id' }, { light, alt: 'Школа' }]) {
    expect(LearnCabinetSettingsUpdate.safeParse({ logo }).success).toBe(false)
  }
  expect(LearnCabinetSettingsUpdate.parse({ logo: null })).toEqual({ logo: null })
})

it('пример задания в коллаже: ответ в звёздочках, от двух до четырёх вариантов', () => {
  const sample = { sentence: 'I *am* a student.', options: ['am', 'is', 'are'] }
  expect(LearnCabinetHome.parse({ sample }).sample).toEqual(sample)
  expect(
    LearnCabinetHome.safeParse({ sample: { ...sample, sentence: 'I am a student.' } }).success,
  ).toBe(false)
  expect(LearnCabinetHome.safeParse({ sample: { ...sample, options: ['am'] } }).success).toBe(false)
  expect(LearnCabinetHome.parse({ sample: { ...sample, mood: '  ' } }).sample?.mood).toBeUndefined()
})

it('принимает необязательные имя и подпись преподавателя в пределах длины', () => {
  expect(LearnCabinetSettings.parse({ achievementIcons: {} })).not.toHaveProperty('tutor')
  expect(
    LearnCabinetSettingsUpdate.parse({ tutor: { name: '  Валерия ', note: ' ' } }).tutor,
  ).toEqual({ name: 'Валерия', note: undefined })
  const tutor = { name: 'а'.repeat(60), note: 'б'.repeat(80) }
  expect(LearnCabinetSettingsUpdate.parse({ tutor }).tutor).toEqual(tutor)
  for (const value of [
    { name: `${tutor.name}а` },
    { note: `${tutor.note}б` },
    { tutorFormPath: '/zapis/' },
  ]) {
    expect(LearnCabinetSettingsUpdate.safeParse({ tutor: value }).success).toBe(false)
  }
})

it('принимает перенос прогресса с курсами формата и сброс настройки', () => {
  const progressImport = { format: 'englishbook', courses: { main: 'english', it: 'english-it' } }
  expect(LearnCabinetSettingsUpdate.parse({ progressImport })).toEqual({ progressImport })
  expect(LearnCabinetSettingsUpdate.parse({ progressImport: null })).toEqual({
    progressImport: null,
  })
  expect(
    LearnCabinetSettingsUpdate.safeParse({ progressImport: { format: 'other', courses: {} } })
      .success,
  ).toBe(false)
  expect(
    LearnCabinetSettingsUpdate.safeParse({
      progressImport: { format: 'englishbook', courses: { extra: 'english' } },
    }).success,
  ).toBe(false)
  expect(
    LearnCabinetSettings.safeParse({ achievementIcons: {}, progressImport: null }).success,
  ).toBe(false)
})
