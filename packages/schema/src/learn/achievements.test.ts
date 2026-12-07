import { expect, it } from 'vitest'
import {
  cabinetAchievements,
  LearnAchievementCondition,
  LearnAchievementIcon,
  LearnAchievementSettings,
  learnAchievementIcons,
} from './achievements'
import { LearnCabinetSettings } from './cabinet-settings'

it('схема значка перечисляет все варианты общего набора', () => {
  expect(LearnAchievementIcon.options).toEqual(Object.keys(learnAchievementIcons))
  expect(LearnAchievementIcon.options).toHaveLength(19)
  expect(LearnAchievementIcon.parse('flag')).toBe('flag')
  expect(LearnAchievementIcon.parse('medal')).toBe('medal')
  expect(LearnAchievementIcon.safeParse('unlisted').success).toBe(false)
})

it('читает старый значок, переименовывает и скрывает встроенные достижения', () => {
  const custom = {
    id: 'custom-practice',
    icon: 'star',
    mediaId: '336517ea-e7ba-444b-b699-c2da9d6d3165',
    title: 'Первый уровень',
    description: 'Завершить уровень в курсе.',
    condition: { type: 'level', slug: 'english', key: 'a1' },
  }
  const settings = LearnCabinetSettings.parse({
    achievementIcons: { 'first-lesson': 'medal' },
    achievements: {
      builtIn: { 'first-lesson': { title: ' С почином ' }, perfect: { disabled: true } },
      custom: [custom, { ...custom, id: 'custom-disabled', disabled: true }],
    },
  })
  const badges = cabinetAchievements(settings)
  expect(badges).toContainEqual(
    expect.objectContaining({ id: 'first-lesson', title: 'С почином', icon: 'medal' }),
  )
  expect(badges).toContainEqual(custom)
  expect(badges.map(({ id }) => id)).not.toContain('perfect')
  expect(badges.map(({ id }) => id)).not.toContain('custom-disabled')
  expect(
    LearnAchievementSettings.safeParse({
      builtIn: {},
      custom: Array.from({ length: 31 }, (_, index) => ({ ...custom, id: `custom-${index}` })),
    }).success,
  ).toBe(false)
  for (const invalid of [
    [custom, custom],
    [{ ...custom, id: 'first-lesson' }],
    [{ ...custom, mediaId: 'https://example.com/image.svg' }],
  ]) {
    expect(LearnAchievementSettings.safeParse({ builtIn: {}, custom: invalid }).success).toBe(false)
  }
})

it('проверяет порог, ключи курса и уровня и поля каждого условия', () => {
  for (const type of ['lessons', 'streak', 'words', 'learned-words', 'xp']) {
    expect(LearnAchievementCondition.safeParse({ type, threshold: 1 }).success).toBe(true)
    expect(LearnAchievementCondition.safeParse({ type, threshold: 0 }).success).toBe(false)
    expect(LearnAchievementCondition.safeParse({ type, threshold: 1.5 }).success).toBe(false)
  }
  for (const condition of [
    { type: 'placement', threshold: 1 },
    { type: 'course', slug: '' },
    { type: 'level', slug: 'english' },
  ]) {
    expect(LearnAchievementCondition.safeParse(condition).success).toBe(false)
  }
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
