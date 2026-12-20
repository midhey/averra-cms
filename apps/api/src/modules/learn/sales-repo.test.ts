import { describe, expect, it } from 'vitest'
import { periodBounds } from './sales-repo'

describe('Границы месяца в «Продажах»', () => {
  it('считает месяц по Москве: оплата 1 июля в 01:30 MSK — июльская', () => {
    const paid = new Date('2026-06-30T22:30:00Z')
    const july = periodBounds('month', new Date('2026-07-01T00:30:00Z'))
    expect(july.since?.toISOString()).toBe('2026-06-30T21:00:00.000Z')
    expect(july.until).toBeUndefined()
    expect(paid >= (july.since ?? paid)).toBe(true)

    const june = periodBounds('previous', new Date('2026-07-15T12:00:00Z'))
    expect(june).toEqual({
      since: new Date('2026-05-31T21:00:00Z'),
      until: new Date('2026-06-30T21:00:00Z'),
    })
    // Оплата 1 июля по Москве в июнь не попадает: конец июня — 30.06 21:00 UTC
    expect(paid >= (june.until ?? paid)).toBe(true)
  })

  it('в первые часы 1-го числа по Москве «Этот месяц» — уже новый', () => {
    // 31.12 22:00 UTC — это 1 января 01:00 MSK
    expect(periodBounds('month', new Date('2026-12-31T22:00:00Z')).since).toEqual(
      new Date('2026-12-31T21:00:00Z'),
    )
    expect(periodBounds('previous', new Date('2026-12-31T22:00:00Z'))).toEqual({
      since: new Date('2026-11-30T21:00:00Z'),
      until: new Date('2026-12-31T21:00:00Z'),
    })
  })

  it('«Всё время» без границ', () => {
    expect(periodBounds('all', new Date())).toEqual({ since: undefined, until: undefined })
  })
})
