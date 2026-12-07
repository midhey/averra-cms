import { expect, it } from 'vitest'
import { inspectLearnAudio } from './audio-format'

function page(flags: number, number: number, granule: number, packets: Uint8Array[]) {
  const sizes = packets.map(({ byteLength }) => byteLength)
  const data = new Uint8Array(27 + sizes.length + sizes.reduce((a, b) => a + b, 0))
  const view = new DataView(data.buffer)
  data.set(new TextEncoder().encode('OggS'))
  view.setUint8(5, flags)
  view.setBigInt64(6, BigInt(granule), true)
  view.setUint32(14, 23, true)
  view.setUint32(18, number, true)
  view.setUint8(26, sizes.length)
  data.set(sizes, 27)
  let at = 27 + sizes.length
  for (const packet of packets) {
    data.set(packet, at)
    at += packet.length
  }
  let crc = 0
  for (const byte of data) {
    crc ^= byte << 24
    for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0)
  }
  view.setUint32(22, crc, true)
  return data
}

function opus(granule = 9_600) {
  const head = new Uint8Array(19)
  const tags = new Uint8Array(16)
  head.set(new TextEncoder().encode('OpusHead'))
  head.set([1, 1, 56, 1], 8)
  tags.set(new TextEncoder().encode('OpusTags'))
  const silence = Uint8Array.of(0xf8, 0xff, 0xfe)
  return Buffer.concat([
    page(2, 0, 0, [head]),
    page(0, 1, 0, [tags]),
    page(
      0,
      2,
      4_800,
      Array.from({ length: 5 }, () => silence),
    ),
    page(
      4,
      3,
      granule,
      Array.from({ length: 5 }, () => silence),
    ),
  ])
}

it('определяет Opus по контейнеру и считает длительность в шкале 48 кГц с pre-skip', () => {
  expect(inspectLearnAudio(opus())).toEqual({ mimeType: 'audio/ogg', durationMs: 194 })
  expect(inspectLearnAudio(opus(9_000))).toEqual({ mimeType: 'audio/ogg', durationMs: 181 })
})

it('отклоняет поддельный granule, битую контрольную сумму и усечённые данные', () => {
  expect(inspectLearnAudio(opus(4_801))).toBeUndefined()
  expect(inspectLearnAudio(opus(9_601))).toBeUndefined()
  const bytes = opus()
  expect(inspectLearnAudio(bytes.subarray(0, bytes.length - 1))).toBeUndefined()
  bytes[bytes.length - 1] = 0
  expect(inspectLearnAudio(bytes)).toBeUndefined()
  expect(inspectLearnAudio(new TextEncoder().encode('OggS OpusHead'))).toBeUndefined()
})
