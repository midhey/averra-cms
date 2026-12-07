import { expect, it } from 'vitest'
import {
  learnAudioKeyInput,
  learnAudioLanguage,
  learnAudioPhraseId,
  learnLessonAudioPhrases,
  normalizeLearnAudioText,
} from './audio'
import { LearnLessonContent } from './course'

it('нормализует фразу и однозначно включает язык, голос и скорость в ключ', () => {
  const phrase = { language: 'en-US', text: '  Mia: Cafe\u0301.\r\n  Rob: I\u00a0agree.  ' }
  const profile = { voice: 'af_heart', speed: 1 } as const
  expect(normalizeLearnAudioText(phrase.text)).toBe('Café. I agree.')
  expect(learnAudioPhraseId(phrase)).toBe('["en-us","Café. I agree."]')
  const input = learnAudioKeyInput(phrase, profile)
  expect(input).toBe('["en-us","af_heart",1,"Café. I agree."]')
  expect(learnAudioKeyInput({ language: 'EN-us', text: 'Café. I agree.' }, profile)).toBe(input)
  expect(learnAudioKeyInput({ ...phrase, language: 'en-GB' }, profile)).not.toBe(input)
  expect(learnAudioKeyInput(phrase, { ...profile, voice: 'bf_emma' })).not.toBe(input)
  expect(learnAudioKeyInput(phrase, { ...profile, speed: 0.85 })).not.toBe(input)
})

it('перечисляет каждую реплику, диалог целиком, слова, примеры и фразы упражнений', () => {
  const lesson = LearnLessonContent.parse({
    title: 'Дома',
    blocks: [
      { id: 'rule', type: 'theory', props: { text: 'Спряжение глаголов' } },
      {
        id: 'e',
        type: 'examples',
        props: {
          items: [
            ['Hi!', 'Привет!'],
            ['  Hi!  ', 'Привет!'],
          ],
        },
      },
      { id: 'p', type: 'phrases', props: { items: [['At home', 'Дома']] } },
      {
        id: 'd',
        type: 'dialogue',
        props: {
          title: 'У двери',
          lines: [
            {
              speaker: 'Mia',
              text: 'Hi!',
              translation: 'Привет!',
            },
            {
              speaker: 'Rob',
              text: 'Come in.',
              translation: 'Входи.',
            },
          ],
        },
      },
      {
        id: 'v',
        type: 'vocabulary',
        props: { items: [{ word: 'door', translation: 'дверь', example: 'Open the door.' }] },
      },
      {
        id: 'listen',
        type: 'exercise',
        props: {
          id: 'l',
          type: 'listen',
          audio: 'Mia: I am here.',
          prompt: 'Где Миа?',
          options: ['Здесь', 'Там'],
          answer: 0,
        },
      },
      {
        id: 'dictation',
        type: 'exercise',
        props: { id: 'd', type: 'dictation', audio: 'Close the window.' },
      },
      {
        id: 'speak',
        type: 'exercise',
        props: { id: 's', type: 'speak', phrase: 'Can I come in?' },
      },
    ],
  })
  expect(learnLessonAudioPhrases(lesson)).toEqual(
    [
      'Hi!',
      'At home',
      'Hi! Come in.',
      'Come in.',
      'door',
      'I am here.',
      'Close the window.',
      'Can I come in?',
    ].map((text) => ({ text, language: learnAudioLanguage })),
  )
})
