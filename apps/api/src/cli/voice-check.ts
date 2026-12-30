import { z } from 'zod'
import { loadConfig } from '../config'
import { checkVoice } from '../voice/check'
import { voiceHost } from '../voice/client'
import { args, CliError, check, run } from './common'

const usage =
  'Как запустить (на сервере): docker compose exec api node dist/server/voice-check.js --timeout 300'

// Служебная: её зовёт averra.sh voice on. Базу не открывает — нужен только адрес контейнера озвучки
await run(async () => {
  const { timeout } = check(
    z.object({ timeout: z.coerce.number().int().min(1).max(3600).default(300) }),
    args({ timeout: { type: 'string' } }, usage),
    usage,
  )
  const config = loadConfig({ dev: true })
  if (!config.VOICE_URL) {
    throw new CliError('Озвучка на сервере не включена: VOICE_URL пуст (averra.sh voice on)')
  }
  const host = voiceHost({ url: config.VOICE_URL, diskPath: '.' })
  const ms = await checkVoice(host.speak, { timeoutMs: timeout * 1000 }).catch((error: unknown) => {
    throw new CliError(error instanceof Error ? error.message : 'Озвучка не отвечает')
  })
  console.log(`Пробная фраза записана за ${(ms / 1000).toFixed(1).replace('.', ',')} с`)
})
