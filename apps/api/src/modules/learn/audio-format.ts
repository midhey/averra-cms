import { type LearnAudioFailureReason, learnAudioLimits } from '@averra/schema'
import { oggOpusDuration, signature } from '../../voice/ogg-opus'

export type AudioInfo = { mimeType: 'audio/ogg' | 'audio/mpeg'; durationMs: number }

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
