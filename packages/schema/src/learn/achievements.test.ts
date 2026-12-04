import { expect, it } from 'vitest'
import { LearnAchievementIcon, learnAchievementIcons } from './achievements'
import { LearnCabinetSettings } from './cabinet-settings'

it('схема значка перечисляет все варианты общего набора', () => {
  expect(LearnAchievementIcon.options).toEqual(Object.keys(learnAchievementIcons))
  expect(LearnAchievementIcon.options).toHaveLength(19)
  expect(LearnAchievementIcon.parse('flag')).toBe('flag')
  expect(LearnAchievementIcon.parse('medal')).toBe('medal')
  expect(LearnAchievementIcon.safeParse('unlisted').success).toBe(false)
})

it('настройки принимают значения только для известных достижений и значков', () => {
  const settings = { achievementIcons: { 'first-lesson': 'medal', perfect: 'rocket' } }
  expect(LearnCabinetSettings.parse(settings)).toEqual(settings)
  expect(LearnCabinetSettings.parse({ achievementIcons: {} })).toEqual({ achievementIcons: {} })
  expect(
    LearnCabinetSettings.safeParse({ achievementIcons: { 'first-lesson': 'unlisted' } }).success,
  ).toBe(false)
  expect(
    LearnCabinetSettings.safeParse({ achievementIcons: { 'unknown-achievement': 'medal' } })
      .success,
  ).toBe(false)
})
