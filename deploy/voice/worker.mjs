// Дочерний процесс server.mjs: держит модель и записывает фразы. Движок — тот же, что у
// коннектора на компьютере, поэтому голос на сервере и на ПК одинаковый
import { kokoroEngine, PhraseTooLong, VOICES } from './averra-voice.mjs'

const engine = kokoroEngine({
  runtime: process.env.VOICE_RUNTIME,
  models: process.env.VOICE_MODELS,
  // Один поток: озвучка не должна отнимать процессор у сайта
  threads: Number(process.env.VOICE_THREADS ?? 1),
})
// Ошибку получит первая фраза, а не процесс
engine.catch(() => {})

process.on('message', async (phrase) => {
  let ready
  try {
    ready = await engine
  } catch {
    process.send({ failed: true })
    process.exit(1)
  }
  try {
    if (!VOICES.has(phrase.voice)) throw new Error()
    process.send({ audio: await ready.generate(phrase, 'ogg') })
  } catch (error) {
    process.send({ rejected: true, long: error instanceof PhraseTooLong })
  }
})
