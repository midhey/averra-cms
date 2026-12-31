export function signature(bytes: Uint8Array, at: number, text: string) {
  return Array.from(text).every((char, index) => bytes[at + index] === char.charCodeAt(0))
}

const oggCrcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte << 24
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0)
  return crc
})

function oggChecksum(view: DataView, start: number, end: number) {
  let crc = 0
  for (let at = start; at < end; at++) {
    const byte = at >= start + 22 && at < start + 26 ? 0 : view.getUint8(at)
    crc = (crc << 8) ^ (oggCrcTable[(crc >>> 24) ^ byte] ?? 0)
  }
  return crc >>> 0
}

function opusPacketSamples(header: DataView, size: number) {
  // TOC из RFC 6716, §3.1. Granule сам по себе не подтверждает длительность аудиопакетов.
  const toc = header.getUint8(0)
  const config = toc >> 3
  const frame =
    config < 12
      ? ([480, 960, 1920, 2880][config % 4] ?? 0)
      : config < 16
        ? 480 << (config % 2)
        : 120 << (config % 4)
  const code = toc & 3
  const count = code === 0 ? 1 : code < 3 ? 2 : size >= 2 ? header.getUint8(1) & 63 : 0
  const samples = frame * count
  return samples <= 5760 ? samples : 0
}

/** Длительность в миллисекундах без начального пропуска. Нечитаемая или пустая запись — undefined. */
export function oggOpusDuration(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const header = new Uint8Array(19)
  const packet = new DataView(header.buffer)
  let sequence = 0
  let serial = 0
  let packetSize = 0
  let packets = 0
  let preSkip = 0
  let samples = 0
  let previousGranule = 0
  let lastPacketSamples = 0

  for (let start = 0; start < bytes.length; sequence++) {
    if (start + 27 > bytes.length || !signature(bytes, start, 'OggS') || bytes[start + 4] !== 0)
      return undefined
    const flags = view.getUint8(start + 5)
    const bos = (flags & 2) !== 0
    const eos = (flags & 4) !== 0
    if (flags > 7 || bos !== (sequence === 0) || Boolean(flags & 1) !== packetSize > 0)
      return undefined
    const pageSerial = view.getUint32(start + 14, true)
    if (bos) serial = pageSerial
    if (serial !== pageSerial || view.getUint32(start + 18, true) !== sequence) return undefined
    const segments = view.getUint8(start + 26)
    const payload = start + 27 + segments
    if (!segments || payload > bytes.length) return undefined
    let end = payload
    for (let lace = start + 27; lace < payload; lace++) end += view.getUint8(lace)
    if (end > bytes.length || view.getUint32(start + 22, true) !== oggChecksum(view, start, end))
      return undefined

    const priorPackets = packets
    let at = payload
    for (let lace = start + 27; lace < payload; lace++) {
      const size = view.getUint8(lace)
      if (packetSize < header.length)
        header.set(bytes.subarray(at, at + Math.min(size, header.length - packetSize)), packetSize)
      packetSize += size
      at += size
      if (size === 255) continue

      if (packets === 0) {
        if (
          !bos ||
          segments !== 1 ||
          packetSize !== 19 ||
          !signature(header, 0, 'OpusHead') ||
          header[8] !== 1 ||
          (header[9] !== 1 && header[9] !== 2) ||
          header[18] !== 0
        )
          return undefined
        preSkip = packet.getUint16(10, true)
      } else if (packets === 1) {
        if (packetSize < 16 || !signature(header, 0, 'OpusTags') || lace + 1 !== payload)
          return undefined
      } else {
        lastPacketSamples = packetSize && opusPacketSamples(packet, packetSize)
        if (!lastPacketSamples) return undefined
        samples += lastPacketSamples
      }
      packets++
      packetSize = 0
    }

    // RFC 7845, §4: шкала Ogg Opus всегда 48 кГц, включая записи с входом 24 кГц.
    const granule = Number(view.getBigInt64(start + 6, true))
    if (eos) {
      if (
        packetSize !== 0 ||
        end !== bytes.length ||
        packets === priorPackets ||
        granule <= Math.max(previousGranule, preSkip) ||
        granule > samples ||
        samples - granule > lastPacketSamples
      )
        return undefined
      return (granule - preSkip) / 48
    }
    if (granule !== (packets === priorPackets ? -1 : samples)) return undefined
    if (granule >= 0) previousGranule = granule
    start = end
  }
  return undefined
}
