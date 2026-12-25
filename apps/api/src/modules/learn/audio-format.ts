import { type LearnAudioFailureReason, learnAudioLimits } from '@averra/schema'

export type AudioInfo = { mimeType: 'audio/ogg' | 'audio/mpeg'; durationMs: number }

function signature(bytes: Uint8Array, at: number, text: string) {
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

function oggOpusDuration(bytes: Uint8Array) {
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

const mpeg1Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
const mpeg2Bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
const sampleRates = [44_100, 48_000, 32_000, 0]

function mp3Duration(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  if (signature(bytes, at, 'ID3')) {
    if (bytes.length < 10) return undefined
    const version = view.getUint8(3)
    if (version < 2 || version > 4) return undefined
    const size = bytes.subarray(6, 10)
    if (size.some((byte) => byte > 127)) return undefined
    at = 10 + size.reduce((length, byte) => length * 128 + byte, 0)
    if (version === 4 && view.getUint8(5) & 16) at += 10
  }
  const end =
    bytes.length >= 128 && signature(bytes, bytes.length - 128, 'TAG')
      ? bytes.length - 128
      : bytes.length
  let streamRate = 0
  let samples = 0
  while (at < end) {
    if (at + 4 > end || bytes[at] !== 255) return undefined
    const mode = view.getUint8(at + 1)
    const version = (mode >> 3) & 3
    if ((mode & 224) !== 224 || version === 1 || ((mode >> 1) & 3) !== 1) return undefined
    const frame = view.getUint8(at + 2)
    const mpeg1 = version === 3
    const rate = (sampleRates[(frame >> 2) & 3] ?? 0) / (mpeg1 ? 1 : version === 2 ? 2 : 4)
    const bitrate = (mpeg1 ? mpeg1Bitrates : mpeg2Bitrates)[frame >> 4]
    if (!rate || !bitrate || (streamRate && streamRate !== rate)) return undefined
    streamRate = rate
    const frameBytes =
      Math.floor(((mpeg1 ? 144_000 : 72_000) * bitrate) / rate) + ((frame >> 1) & 1)
    const mono = view.getUint8(at + 3) >> 6 === 3
    const sideInfo = mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17
    if (frameBytes < 4 + sideInfo + (mode & 1 ? 0 : 2) || at + frameBytes > end) return undefined
    samples += mpeg1 ? 1152 : 576
    at += frameBytes
  }
  return streamRate ? (samples * 1000) / streamRate : undefined
}

export function inspectLearnAudio(bytes: Uint8Array): AudioInfo | undefined {
  const ogg = signature(bytes, 0, 'OggS')
  const duration = ogg ? oggOpusDuration(bytes) : mp3Duration(bytes)
  if (!duration) return undefined
  return { mimeType: ogg ? 'audio/ogg' : 'audio/mpeg', durationMs: Math.ceil(duration) }
}

/** Обрывок или тишина вместо фразы видны по длительности: она должна подходить числу букв */
export function learnAudioDurationFits(text: string, durationMs: number) {
  const characters = Array.from(text.replace(/\s/gu, '')).length
  return (
    durationMs <= learnAudioLimits.durationMs &&
    durationMs >= Math.max(100, characters * 15) &&
    durationMs <= 2_000 + characters * 300
  )
}

/** Причина отказа для владельца: слишком длинную запись исправит только правка текста */
export function learnAudioFailureReason(info: AudioInfo | undefined): LearnAudioFailureReason {
  return info && info.durationMs > learnAudioLimits.durationMs ? 'long' : 'failed'
}
