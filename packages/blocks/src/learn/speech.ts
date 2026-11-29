type Playback = 'finished' | 'stopped' | 'unavailable'

let currentSpeech: (() => void) | undefined

export function playSpeech(text: string, language: string, rate: number) {
  if (
    typeof window === 'undefined' ||
    !window.speechSynthesis ||
    !window.SpeechSynthesisUtterance
  ) {
    return undefined
  }
  currentSpeech?.()
  const synth = window.speechSynthesis
  const { promise, resolve } = Promise.withResolvers<Playback>()
  const finish = (status: Playback) => {
    if (currentSpeech === cancel) currentSpeech = undefined
    resolve(status)
  }
  const cancel = () => {
    if (currentSpeech !== cancel) return
    finish('stopped')
    synth.cancel()
  }
  currentSpeech = cancel
  try {
    // Метки говорящих в аудировании поясняют реплики и мешают, если синтезатор их читает.
    const spoken = text.replace(/(^|\n|\.\s+)([A-Z][a-z]+):\s*/g, '$1')
    const utterance = new SpeechSynthesisUtterance(spoken)
    utterance.lang = language
    utterance.rate = rate
    const prefix = language.toLowerCase().split('-')[0]
    const voices = synth
      .getVoices()
      .filter((voice) => voice.lang.toLowerCase().split('-')[0] === prefix)
    const voice =
      voices.find((candidate) => candidate.lang.toLowerCase() === language.toLowerCase()) ??
      voices[0]
    if (voice) utterance.voice = voice
    utterance.onend = () => finish('finished')
    utterance.onerror = () => finish('unavailable')
    synth.speak(utterance)
  } catch {
    finish('unavailable')
  }
  return { promise, cancel }
}

type RecognitionResult = ArrayLike<ArrayLike<{ transcript: string }>>
type Recognition = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { results: RecognitionResult }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}
type RecognitionConstructor = new () => Recognition

type RecognitionOutcome =
  | { status: 'heard'; transcripts: string[] }
  | { status: 'empty' | 'denied' | 'unavailable' | 'stopped' }

export function recordSpeech(language: string, timeoutMs = 9_000) {
  if (typeof window === 'undefined') return undefined
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  const Constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  if (!Constructor) return undefined

  let recognition: Recognition
  try {
    recognition = new Constructor()
  } catch {
    return undefined
  }
  recognition.lang = language
  recognition.interimResults = false
  recognition.maxAlternatives = 5
  const { promise, resolve } = Promise.withResolvers<RecognitionOutcome>()
  const finish = (outcome: RecognitionOutcome) => {
    clearTimeout(timer)
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    resolve(outcome)
  }
  const stop = (status: 'stopped' | 'empty') => {
    finish({ status })
    recognition.abort()
  }
  const timer = setTimeout(() => stop('empty'), timeoutMs)
  recognition.onresult = ({ results }) => {
    const transcripts = Array.from(results[0] ?? [], ({ transcript }) => transcript.trim()).filter(
      Boolean,
    )
    finish(transcripts.length > 0 ? { status: 'heard', transcripts } : { status: 'empty' })
  }
  recognition.onerror = ({ error }) => {
    finish({
      status: error === 'not-allowed' || error === 'service-not-allowed' ? 'denied' : 'unavailable',
    })
  }
  recognition.onend = () => finish({ status: 'empty' })
  try {
    recognition.start()
  } catch {
    finish({ status: 'unavailable' })
  }
  return { promise, cancel: () => stop('stopped') }
}
