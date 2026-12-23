import { learnSpeechText } from '@averra/schema'

type Playback = 'finished' | 'stopped' | 'unavailable'
type ActivePlayback = { promise: Promise<Playback>; cancel(): void }

let currentPlayback: ActivePlayback | undefined

/** Promise.withResolvers своими руками: в Safari он только с 17.4, без него молчит вся озвучка */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

export function playLearnAudio(
  text: string,
  language: string,
  rate: number,
  audio: HTMLAudioElement | null,
): ActivePlayback | undefined {
  currentPlayback?.cancel()
  const started = audio ? playRecording(audio, rate / 0.92) : playSpeech(text, language, rate)
  if (!started) return undefined

  let active = started
  const { promise, resolve } = deferred<Playback>()
  function finish(result: Playback) {
    if (currentPlayback !== playback) return
    currentPlayback = undefined
    resolve(result)
  }
  const playback = {
    promise,
    cancel() {
      finish('stopped')
      active.cancel()
    },
  }
  currentPlayback = playback
  void started.promise.then(async (result) => {
    if (currentPlayback !== playback) return
    if (audio && result === 'unavailable') {
      const speech = playSpeech(text, language, rate)
      if (speech) {
        active = speech
        finish(await speech.promise)
        return
      }
    }
    finish(result)
  })
  return playback
}

function playRecording(audio: HTMLAudioElement, rate: number): ActivePlayback {
  const { promise, resolve } = deferred<Playback>()
  function finish(result: Playback) {
    audio.removeEventListener('ended', ended)
    audio.removeEventListener('error', error)
    resolve(result)
  }
  const ended = () => finish('finished')
  const error = () => finish('unavailable')
  audio.addEventListener('ended', ended)
  audio.addEventListener('error', error)
  try {
    audio.playbackRate = rate
    audio.currentTime = 0
    void audio.play().catch(error)
  } catch {
    error()
  }
  return {
    promise,
    cancel() {
      finish('stopped')
      audio.pause()
    },
  }
}

function playSpeech(text: string, language: string, rate: number): ActivePlayback | undefined {
  if (
    typeof window === 'undefined' ||
    !window.speechSynthesis ||
    !window.SpeechSynthesisUtterance
  ) {
    return undefined
  }
  const synth = window.speechSynthesis
  const { promise, resolve } = deferred<Playback>()
  const cancel = () => {
    resolve('stopped')
    synth.cancel()
  }
  try {
    const utterance = new SpeechSynthesisUtterance(learnSpeechText(text))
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
    utterance.onend = () => resolve('finished')
    utterance.onerror = () => resolve('unavailable')
    synth.speak(utterance)
  } catch {
    resolve('unavailable')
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
  const { promise, resolve } = deferred<RecognitionOutcome>()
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
