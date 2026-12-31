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

// Одинаковая запись для пробы контейнера и приёма фразы в Learn. Меняем поля до
// подсчёта контрольных сумм, чтобы проверять сам формат, а не повреждение страницы.
export function opus({ granule = 9_600, preSkip = 312, codec = 'OpusHead', channels = 1 } = {}) {
  const head = new Uint8Array(19)
  const tags = new Uint8Array(16)
  head.set(new TextEncoder().encode(codec))
  head.set([1, channels], 8)
  new DataView(head.buffer).setUint16(10, preSkip, true)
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
