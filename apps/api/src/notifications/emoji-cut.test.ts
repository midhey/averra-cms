import type { InstallationFacts } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { toMailLine } from '../mail/templates/line'
import { NOTIFICATION_LIMITS } from '../mail/templates/notification'
import { fitMessage } from './events'
import { fitValues } from './telegram/format'
import { serviceSignals } from './watch'

// Обрезка по длине не разрывает эмодзи: половину суррогатной пары не принимает jsonb, и письмо или
// уведомление не встало бы в очередь

const face = '😀'
const wellFormed = (value: string) => expect(value.isWellFormed()).toBe(true)

describe('обрезка текста с эмодзи на границе', () => {
  it('строка письма', () => {
    const line = toMailLine(`${'а'.repeat(8)}${face}бб`, 10, '—')
    wellFormed(line)
    expect(line).toBe(`${'а'.repeat(8)}…`)
  })

  it('абзацы и значения полей уведомления', () => {
    const { line, value } = NOTIFICATION_LIMITS
    const message = fitMessage({
      title: 'Заголовок',
      lines: [`${'а'.repeat(line - 2)}${face}бб`],
      fields: [{ label: 'Поле', value: `${'а'.repeat(value - 2)}${face}бб` }],
    })
    wellFormed(message.lines[0] ?? '')
    wellFormed(message.fields[0]?.value ?? '')
  })

  it('значения в Telegram', () => {
    wellFormed(fitValues([`аа${face}бб`], 4)[0] ?? '')
  })

  it('конец текста ошибки сборки', () => {
    const facts = {
      backup: { enabled: false, unreadable: false, last: null, lastOk: null },
      mail: { enabled: false, failing: 0 },
      disk: [],
    } as unknown as InstallationFacts
    const { signals } = serviceSignals(
      facts,
      [{ siteId: 'site-1', siteName: 'Сайт', error: `x${face}${'б'.repeat(499)}` }],
      { installation: 'Averra', adminUrl: 'https://admin.example' },
      new Date(),
    )
    const data = signals.find((signal) => signal.event === 'build.failed')?.data as {
      error: string
    }
    wellFormed(data.error)
  })
})
