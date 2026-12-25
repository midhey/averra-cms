import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const PACKAGES = {
  'kokoro-js': [
    '1.2.1',
    'oq0HZJWis3t8lERkMJh84WLU86dpYD0EuBPtqYnLlQzyFP1OkyBRDcweAqCfhNOpltyN9j/azp1H6uuC47gShw==',
  ],
  '@huggingface/transformers': [
    '3.8.1',
    'tsTk4zVjImqdqjS8/AOZg2yNLd1z9S5v+7oUPpXaasDRwEDhB+xnglK1k5cad26lL5/ZIaeREgWWy0bs9y9pPA==',
  ],
  'onnxruntime-node': [
    '1.21.0',
    'NeaCX6WW2L8cRCSqy3bInlo5ojjQqu2fD3D+9W5qb5irwxhEyWKXeH2vZ8W9r6VxaMPUan+4/7NDwZMtouZxEw==',
  ],
  '@audio/encode-opus': [
    '1.3.3',
    'mh5SidCABPGlI5zxqG6RokJ1l7OpGaIS7k57CGSmOLpFSFhqLSy1fJ7Wpep6CA7cNb8jowWap0HAuhNkV1Kn+Q==',
  ],
  '@audio/resample-polyphase': [
    '1.1.1',
    '7Pxn/OlWXJ+PI6gIQ7E6IerXioNy9b5Ur9v0r/x6pzhJcDFIj6hMoYhUqqbAMOT07JUOtN5yE10Tc9vlgzOohw==',
  ],
}
const MODEL_REVISION = '1939ad2a8e416c0acfeecc08a694d14ef25f2231'
const MODEL_BASE = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${MODEL_REVISION}/`
const MODEL_FILES = {
  'onnx/model.onnx': [
    325_532_232,
    '8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb',
  ],
  'tokenizer.json': [3497, '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34'],
  'tokenizer_config.json': [
    113,
    'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20',
  ],
}
export const VOICES = new Set(['af_heart', 'af_bella', 'am_michael', 'bf_emma', 'bm_george'])
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const WINDOWS = process.platform === 'win32'
const BATCH = 25
// Столько же неудачную фразу не выдаёт API: сбой мог быть случайным. Длинную — до правки текста
const RETRY_FAILED_MS = 60 * 60_000
// Столько API держит запрос пустой очереди (learnAudioLimits.queueWaitSeconds)
const QUEUE_WAIT = 20
const HELP = `Коннектор озвучки Averra
  node averra-voice.mjs connect <адрес админки> --code XXXX-XXXX [--name "Домашний ПК"]
  node averra-voice.mjs run [--device auto|gpu|cpu]
  node averra-voice.mjs watch [--device auto|gpu|cpu] [--every 30m]
  node averra-voice.mjs status
  node averra-voice.mjs disconnect
  node averra-voice.mjs sample --text "Hello!" [--device auto|gpu|cpu]`

class VoiceError extends Error {}
class DeviceError extends VoiceError {}

class HttpError extends VoiceError {
  constructor(action, status) {
    super(
      `${action} — HTTP ${status}.${status === 401 || status === 403 ? ' Проверьте привязку компьютера в админке.' : ''}`,
    )
    this.status = status
  }
}

const messageFor = (error) =>
  error instanceof VoiceError
    ? error.message
    : 'Операция не завершилась. Проверьте доступ к файлам и настройки ПК.'

function privatePath() {
  return WINDOWS
    ? join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'averra-voice')
    : join(homedir(), '.config', 'averra-voice')
}

function cachePath() {
  return WINDOWS
    ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'averra-voice')
    : join(homedir(), '.cache', 'averra-voice')
}

async function runProcess(command, args, options, signal) {
  const result = await new Promise((resolve) => {
    const child = spawn(command, args, { ...options, signal, stdio: 'ignore', windowsHide: true })
    child.on('error', () => {})
    child.once('close', resolve)
  })
  signal.throwIfAborted()
  return result === 0
}

async function secureDirectory(directory, signal) {
  await mkdir(directory, { mode: 0o700, recursive: true })
  if (!(await lstat(directory)).isDirectory())
    throw new VoiceError('Нужна отдельная папка настроек Averra.')
  if (!WINDOWS) return chmod(directory, 0o700)

  // В Windows chmod не ограничивает чтение файла. Новые файлы наследуют доступ только владельца.
  const script = `
$ErrorActionPreference = 'Stop'
$directory = $env:AVERRA_VOICE_CONFIG_DIR
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = Get-Acl -LiteralPath $directory
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in $acl.GetAccessRules($true, $false, [System.Security.Principal.SecurityIdentifier])) {
  $acl.RemoveAccessRuleSpecific($rule)
}
$rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow')
$acl.AddAccessRule($rule)
Set-Acl -LiteralPath $directory -AclObject $acl
`
  const shell = join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ]
  if (
    !(await runProcess(
      shell,
      args,
      { env: { ...process.env, AVERRA_VOICE_CONFIG_DIR: directory } },
      signal,
    ))
  )
    throw new VoiceError('Не удалось ограничить доступ к папке настроек текущим пользователем.')
}

function adminOrigin(value) {
  const url = URL.canParse(value) ? new URL(value) : undefined
  const loopback = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
  )
    throw new VoiceError(
      'Укажите адрес админки по HTTPS целиком, например https://admin.example.ru.',
    )
  return url.origin
}

function connection(data) {
  if (
    typeof data?.token !== 'string' ||
    !/^cms_voice_[\w-]+$/.test(data.token) ||
    typeof data.siteId !== 'string' ||
    !UUID.test(data.siteId)
  )
    throw new VoiceError(
      'В данных привязки нет токена компьютера или сайта. Получите новый код в админке.',
    )
  return { siteId: data.siteId, token: data.token }
}

async function readConnection(path) {
  let data
  try {
    data = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw new VoiceError('Не удалось прочитать настройки привязки компьютера.')
  }
  return { ...connection(data), origin: adminOrigin(data.origin) }
}

async function pair({ origin, code, name, configDir, configFile, secure, request, signal }) {
  await secure(configDir, signal)
  const paired = await request(origin, '/api/learn/audio/pair', {
    action: 'Привязка компьютера',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, name }),
    statuses: [201, 404],
    json: [201],
  })
  if (paired.status === 404)
    throw new VoiceError('Код привязки недействителен. Получите новый код в админке.')
  const data = connection(paired.data)
  const temporary = `${configFile}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify({ origin, ...data }, null, 2)}\n`, {
      flag: 'wx',
      mode: 0o600,
    })
    await rename(temporary, configFile)
  } catch {
    throw new VoiceError(
      'Компьютер появился в админке, но токен не сохранился. Отзовите доступ и повторите привязку.',
    )
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

function voiceRequest(fetchUrl, wait, log, signal) {
  return async (origin, path, { action, statuses, json = [], retry = false, ...init }) => {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      let cooldown = 1000 * 2 ** attempt
      let failure
      try {
        const response = await fetchUrl(`${origin}${path}`, {
          ...init,
          redirect: 'manual',
          signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        })
        if (statuses.includes(response.status) && json.includes(response.status))
          return { status: response.status, data: await response.json() }
        await response.body?.cancel().catch(() => {})
        if (statuses.includes(response.status)) return { status: response.status }
        failure = new HttpError(action, response.status)
        if (response.status < 500 && ![408, 429].includes(response.status)) throw failure
        const retryAfter = response.headers.get('Retry-After')
        if (retryAfter) {
          const ms = /^\d+$/.test(retryAfter)
            ? Number(retryAfter) * 1000
            : Date.parse(retryAfter) - Date.now()
          if (Number.isFinite(ms)) cooldown = Math.max(cooldown, Math.min(ms, 60_000))
        }
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof VoiceError) throw error
        if (error instanceof SyntaxError)
          throw new VoiceError(`${action} — ответ API в неверном формате.`)
        failure = new VoiceError(`${action} — ошибка соединения с админкой.`)
      }
      if (!retry || attempt >= 3) throw failure
      log(`${failure.message} Повтор через ${Math.ceil(cooldown / 1000)} с.`)
      await wait(cooldown, undefined, { signal })
    }
  }
}

function parseQueue(data, limit) {
  if (
    !Array.isArray(data?.items) ||
    !Number.isSafeInteger(data.queued) ||
    data.queued < 0 ||
    data.items.length !== Math.min(limit, data.queued) ||
    data.items.some(
      (item) =>
        typeof item?.key !== 'string' ||
        !/^[a-f0-9]{64}$/.test(item.key) ||
        typeof item.text !== 'string' ||
        !item.text.trim() ||
        !VOICES.has(item.voice) ||
        !Number.isFinite(item.speed) ||
        item.speed < 0.5 ||
        item.speed > 2,
    )
  )
    throw new VoiceError(
      'Очередь пришла в неизвестном формате. Скачайте коннектор с этой установки Averra.',
    )
  return data
}

function audioApi({ origin, siteId, token }, request) {
  const base = `/api/sites/${siteId}/learn/audio`
  const headers = { Authorization: `Bearer ${token}` }
  return {
    async queue(limit, wait = 0) {
      const query = `limit=${limit}${wait ? `&wait=${wait}` : ''}`
      const { data } = await request(origin, `${base}/queue?${query}`, {
        action: 'Чтение очереди',
        headers,
        statuses: [200],
        json: [200],
        retry: true,
      })
      return parseQueue(data, limit)
    },
    async upload(key, bytes) {
      const { status } = await request(origin, `${base}/${key}`, {
        action: 'Загрузка записи',
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'audio/ogg' },
        body: bytes,
        statuses: [204, 409],
        retry: true,
      })
      return status
    },
    async failed(key, reason) {
      await request(origin, `${base}/${key}/failure`, {
        action: 'Сообщение о неудачной фразе',
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
        statuses: [204, 409],
      })
    },
  }
}

async function verifiedRuntime(path) {
  try {
    const { packages } = JSON.parse(await readFile(join(path, 'package-lock.json'), 'utf8'))
    const resolve = createRequire(join(path, 'package.json')).resolve
    return Object.entries(PACKAGES).every(([name, [version, sha]]) => {
      const entry = packages?.[`node_modules/${name}`]
      return entry?.version === version && entry.integrity === `sha512-${sha}` && resolve(name)
    })
  } catch {
    return false
  }
}

async function installRuntime(cacheDir, log, signal) {
  const base = join(cacheDir, 'runtime')
  const packages = Object.fromEntries(
    Object.entries(PACKAGES).map(([name, [version]]) => [name, version]),
  )
  const runtime = join(
    base,
    `${process.platform}-${process.arch}-${Object.values(packages).join('-')}`,
  )
  if (await verifiedRuntime(runtime)) return runtime

  await mkdir(base, { mode: 0o700, recursive: true })
  const staging = await mkdtemp(join(base, '.install-'))
  try {
    await writeFile(
      join(staging, 'package.json'),
      JSON.stringify({ private: true, dependencies: packages }),
    )
    log('Устанавливаю Kokoro, ONNX Runtime и кодировщик Opus в кэш пользователя.')
    // CPU и DirectML уже внутри npm-архива ONNX. Скрипт установки скачивает отдельные сборки CUDA.
    const args = [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--global=false',
      '--registry=https://registry.npmjs.org/',
      '--strict-ssl=true',
      '--package-lock=true',
      '--lockfile-version=3',
      '--include=optional',
      '--install-strategy=hoisted',
    ]
    if (WINDOWS)
      args.unshift(join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'))
    if (!(await runProcess(WINDOWS ? process.execPath : 'npm', args, { cwd: staging }, signal)))
      throw new VoiceError(
        'Не удалось установить среду Kokoro. Проверьте, что npm доступен и открывается registry.npmjs.org.',
      )
    if (!(await verifiedRuntime(staging)))
      throw new VoiceError('Версии или контрольные суммы пакетов npm не совпали.')
    try {
      await rename(staging, runtime)
    } catch {
      if (!(await verifiedRuntime(runtime)))
        throw new VoiceError(
          'Не удалось сохранить среду Kokoro. Проверьте папку runtime в кэше Averra Voice.',
        )
    }
    return runtime
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

async function modelFile(cache, file, log, signal) {
  const [size, expected] = MODEL_FILES[file]
  const path = join(cache, file)
  if ((await stat(path).catch(() => undefined))?.size === size) return path

  const temporary = `${path}.${randomUUID()}.part`
  const download = AbortSignal.any([signal, AbortSignal.timeout(15 * 60_000)])
  try {
    await mkdir(dirname(path), { mode: 0o700, recursive: true })
    if (file.endsWith('.onnx')) log('Скачиваю модель Kokoro-82M (около 326 МБ).')
    const response = await fetch(`${MODEL_BASE}${file}`, { signal: download })
    if (!response.ok || !response.body) throw new Error()
    const hash = createHash('sha256')
    await pipeline(
      Readable.fromWeb(response.body),
      new Transform({
        transform(chunk, _encoding, callback) {
          hash.update(chunk)
          callback(null, chunk)
        },
      }),
      createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
      { signal: download },
    )
    if (hash.digest('hex') !== expected)
      throw new VoiceError('Контрольная сумма файла Kokoro не совпала.')
    try {
      await rename(temporary, path)
    } catch (error) {
      // Другой запуск мог сохранить и открыть ту же модель, пока скачивался этот экземпляр.
      if ((await stat(path).catch(() => undefined))?.size !== size) throw error
    }
    return path
  } catch (error) {
    if (error instanceof VoiceError || signal.aborted) throw error
    throw new VoiceError(
      'Не удалось скачать или сохранить модель Kokoro. Проверьте доступ к huggingface.co и место на диске.',
    )
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

export class PhraseTooLong extends Error {}
class InferenceFailed extends Error {}

async function openKokoro({ cacheDir, device, log, signal }) {
  if (device === 'gpu' && !WINDOWS)
    throw new DeviceError(
      'Режим GPU требует Windows и DirectML. Для этой системы укажите --device cpu.',
    )
  const runtime = await installRuntime(cacheDir, log, signal)
  const models = join(cacheDir, 'models', MODEL_REVISION)
  for (const file of Object.keys(MODEL_FILES)) await modelFile(models, file, log, signal)
  return kokoroEngine({ runtime, models, device, log, signal })
}

/** Скачать модель при сборке образа озвучки (deploy/Dockerfile): те же файлы и суммы, что на ПК */
export async function downloadModel(directory) {
  const { signal } = new AbortController()
  for (const file of Object.keys(MODEL_FILES)) await modelFile(directory, file, console.log, signal)
}

/** Движок на готовых папках пакетов и модели. Его же запускает контейнер озвучки (deploy/voice) */
export async function kokoroEngine({
  runtime,
  models,
  device = 'cpu',
  threads,
  log = console.log,
  signal = new AbortController().signal,
}) {
  const require = createRequire(join(runtime, 'package.json'))
  const { KokoroTTS } = require('kokoro-js')
  const { PreTrainedTokenizer, RawAudio } = require('@huggingface/transformers')
  const { InferenceSession, listSupportedBackends } = require('onnxruntime-node')
  const { default: opus } = await import(pathToFileURL(require.resolve('@audio/encode-opus')).href)
  const model = join(models, 'onnx/model.onnx')
  const readTokenizer = async (file) => JSON.parse(await readFile(join(models, file), 'utf8'))
  const tokenizer = new PreTrainedTokenizer(
    await readTokenizer('tokenizer.json'),
    await readTokenizer('tokenizer_config.json'),
  )
  let session
  let provider

  // Сессия напрямую даёт отдельную попытку CPU при ошибке DirectML и точный выбор провайдера.
  const tts = new KokoroTTS(async ({ input_ids, style, speed }) => {
    if (input_ids.dims.at(-1) >= tokenizer.model_max_length) throw new PhraseTooLong()
    try {
      return await session.run({
        input_ids: input_ids.ort_tensor,
        style: style.ort_tensor,
        speed: speed.ort_tensor,
      })
    } catch {
      throw new InferenceFailed()
    }
  }, tokenizer)

  async function useCpu() {
    await session?.release()
    signal.throwIfAborted()
    try {
      session = await InferenceSession.create(model, {
        executionProviders: ['cpu'],
        ...(threads && { intraOpNumThreads: threads }),
        logSeverityLevel: 3,
      })
    } catch {
      throw new VoiceError('Не удалось запустить модель Kokoro на CPU.')
    }
    provider = 'cpu'
    log('Генерация на CPU.')
  }

  if (WINDOWS && device !== 'cpu') {
    try {
      if (!listSupportedBackends().some(({ name }) => name === 'dml')) throw new Error()
      session = await InferenceSession.create(model, {
        executionProviders: ['dml'],
        enableMemPattern: false,
        executionMode: 'sequential',
        logSeverityLevel: 3,
      })
      await tts.generate('Hello.')
      provider = 'dml'
      log('Генерация на GPU через DirectML. Часть операций модели может выполняться на CPU.')
    } catch {
      if (device === 'gpu') {
        await session?.release()
        throw new DeviceError(
          'DirectML не запустился. Проверьте драйвер видеокарты или выберите --device cpu.',
        )
      }
      log('DirectML не запустился. Переключаюсь на CPU.')
    }
  }
  if (provider !== 'dml') await useCpu()

  async function synthesize({ text, voice, speed }) {
    const chunks = []
    async function append(part) {
      signal.throwIfAborted()
      try {
        const { audio } = await tts.generate(part, { voice, speed })
        chunks.push(audio)
      } catch (error) {
        if (!(error instanceof PhraseTooLong)) throw error
        // Kokoro обрезает лишние токены. Делим длинный диалог по словам, чтобы озвучить его целиком.
        const words = part.split(/\s+/u)
        if (words.length < 2) throw error
        const middle = Math.ceil(words.length / 2)
        await append(words.slice(0, middle).join(' '))
        await append(words.slice(middle).join(' '))
      }
    }
    await append(text)
    const samples = new Float32Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
    let offset = 0
    for (const chunk of chunks) {
      samples.set(chunk, offset)
      offset += chunk.length
    }
    return new RawAudio(samples, 24_000)
  }

  return {
    async generate(item, format) {
      let raw
      try {
        raw = await synthesize(item)
      } catch (error) {
        if (!(error instanceof InferenceFailed) || provider !== 'dml') throw error
        if (device === 'gpu') throw new DeviceError('Ошибка генерации через DirectML.')
        log('DirectML не смог обработать фразу. Переключаюсь на CPU.')
        await useCpu()
        raw = await synthesize(item)
      }
      signal.throwIfAborted()
      if (!raw.audio.length) throw new InferenceFailed()
      if (raw.audio.length / raw.sampling_rate > 120) throw new PhraseTooLong()
      if (format === 'wav') return raw.toWav()
      const encoder = await opus({
        sampleRate: raw.sampling_rate,
        channels: 1,
        bitrate: 24,
        application: 'voip',
      })
      try {
        return Buffer.concat([encoder.encode([raw.audio]), encoder.flush()])
      } finally {
        encoder.free()
      }
    },
    close: () => session.release(),
  }
}

/**
 * rejected — ключ фразы, причина отказа и время, до которого её не пробовать. watch хранит его
 * между проверками
 */
async function runQueue(api, getEngine, signal, log, { wait = 0, rejected = new Map() } = {}) {
  let rendered = 0
  let remaining
  let started
  let finished = false
  let failures = 0
  // О каких отказах установка уже знает: за одну проверку очереди о фразе сообщаем один раз
  const reported = new Set()
  function reject(key, long) {
    failures++
    rejected.set(key, {
      reason: long ? 'long' : 'failed',
      until: long ? Number.POSITIVE_INFINITY : Date.now() + RETRY_FAILED_MS,
    })
    reported.add(key)
  }
  async function report(key) {
    try {
      await api.failed(key, rejected.get(key).reason)
      return true
    } catch {
      // Прежний API об отказах не знает, а сеть могла моргнуть: остальным фразам это не мешает
      signal.throwIfAborted()
      return false
    }
  }
  const rate = () =>
    started === undefined
      ? 0
      : Math.round((rendered * 60_000) / Math.max(1, performance.now() - started))
  try {
    for (;;) {
      for (const [key, { until }] of rejected) if (until <= Date.now()) rejected.delete(key)
      const { queued, items } = await api.queue(
        Math.min(100, BATCH + rejected.size),
        rendered || failures ? 0 : wait,
      )
      // Неудачные фразы API в очередь не отдаёт, но они остались без записи
      if (queued || !failures) remaining = queued
      if (!queued && !failures) {
        finished = true
        return
      }
      // Установка снова выдала отложенную фразу: после перезапуска она не помнит отказов. Без
      // повторного сообщения фраза числилась бы за этим компьютером, и причины никто бы не увидел
      let forgotten = false
      for (const { key } of items) {
        if (!rejected.has(key) || reported.has(key)) continue
        reported.add(key)
        if (!(await report(key))) break
        forgotten = true
      }
      const batch = items.filter(({ key }) => !rejected.has(key))
      if (!batch.length && forgotten) continue
      if (!batch.length)
        throw new VoiceError('В очереди остались фразы, для которых не удалось загрузить запись.')
      const engine = await getEngine()
      started ??= performance.now()
      for (const item of batch) {
        signal.throwIfAborted()
        let bytes
        try {
          bytes = await engine.generate(item, 'ogg')
        } catch (error) {
          signal.throwIfAborted()
          if (error instanceof VoiceError) throw error
          const long = error instanceof PhraseTooLong
          log(
            long
              ? `Запись фразы ${item.key} длиннее 2 минут: разделите её текст в уроке.`
              : `Kokoro не смог озвучить фразу ${item.key}.`,
          )
          reject(item.key, long)
          await report(item.key)
          continue
        }
        signal.throwIfAborted()
        try {
          if ((await api.upload(item.key, bytes)) === 204) rendered++
          remaining--
        } catch (error) {
          if (!(error instanceof HttpError) || ![400, 413, 415].includes(error.status)) throw error
          // Причину API уже записал сам
          reject(item.key, error.status === 413)
          log(`Сервер отклонил запись для фразы ${item.key} (HTTP ${error.status}).`)
        }
      }
      if (remaining)
        log(`Озвучено ${rendered}, в очереди ≈ ${remaining}. Скорость ${rate()} фраз/мин.`)
    }
  } finally {
    // watch спрашивает пустую очередь каждые 20 секунд: писать об этом незачем
    const quiet = wait && started === undefined
    const count =
      remaining === undefined
        ? 'неизвестно'
        : `${remaining}${finished ? '' : ' (по последней очереди)'}`
    if (!quiet) log(`Озвучено ${rendered}, осталось ${count}. Скорость ${rate()} фраз/мин.`)
  }
}

function everyMs(value) {
  const units = { s: 1000, m: 60_000, h: 3_600_000 }
  const match = /^(\d+)([smh])$/.exec(value)
  const ms = match && Number(match[1]) * units[match[2]]
  if (!ms || ms > 2_147_483_647)
    throw new VoiceError('Укажите интервал в секундах, минутах или часах, например 30m.')
  return ms
}

export async function runVoiceCli(
  argv,
  {
    configDir = privatePath(),
    cacheDir = cachePath(),
    sampleDir = process.cwd(),
    secure = secureDirectory,
    openEngine = openKokoro,
    fetchUrl = globalThis.fetch,
    wait = delay,
    log = console.log,
    signal = new AbortController().signal,
  } = {},
) {
  const [command, ...args] = argv
  let engine
  try {
    if (Number(process.versions.node.split('.')[0]) < 22)
      throw new VoiceError('Нужен Node.js версии 22 или новее.')
    if (!command || command === '--help' || args.includes('--help')) {
      log(HELP)
      return 0
    }
    const flags = {
      connect: ['code', 'name'],
      run: ['device'],
      watch: ['every', 'device'],
      status: [],
      disconnect: [],
      sample: ['text', 'device'],
    }
    if (!Object.hasOwn(flags, command))
      throw new VoiceError('Неизвестная команда. Список команд: --help.')
    let parsed
    try {
      parsed = parseArgs({
        args,
        allowPositionals: command === 'connect',
        options: Object.fromEntries(flags[command].map((flag) => [flag, { type: 'string' }])),
      })
    } catch {
      throw new VoiceError('Неверные параметры команды. Список параметров: --help.')
    }
    const { values } = parsed
    const device = values.device ?? 'auto'
    if (!['auto', 'gpu', 'cpu'].includes(device))
      throw new VoiceError('Укажите --device auto, gpu или cpu.')

    const configFile = join(configDir, 'config.json')
    const request = voiceRequest(fetchUrl, wait, log, signal)
    const getEngine = async () => (engine ??= await openEngine({ cacheDir, device, log, signal }))
    if (command === 'connect') {
      if (parsed.positionals.length !== 1) throw new VoiceError('Укажите один адрес админки.')
      const origin = adminOrigin(parsed.positionals[0])
      const code = values.code?.trim().toUpperCase()
      const name = (values.name ?? hostname().slice(0, 70)).trim()
      if (!code || !/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/.test(code))
        throw new VoiceError('Укажите код привязки в формате XXXX-XXXX.')
      if (!name || name.length > 70 || [...name].some((char) => char.charCodeAt(0) < 32))
        throw new VoiceError('Укажите имя компьютера одной строкой, до 70 символов.')
      await pair({ origin, code, name, configDir, configFile, secure, request, signal })
      log(`Компьютер подключён к ${origin}. Для озвучки запустите node averra-voice.mjs run.`)
    } else if (command === 'disconnect') {
      await rm(configFile, { force: true })
      log('Привязка удалена на ПК. Отзовите доступ компьютера в админке «Обучение → Озвучка».')
    } else if (command === 'sample') {
      const text = values.text?.trim()
      if (!text) throw new VoiceError('Укажите текст для пробной записи через --text.')
      const sample = await (await getEngine()).generate(
        { text, voice: 'af_heart', speed: 1 },
        'wav',
      )
      signal.throwIfAborted()
      const file = `averra-voice-sample-${randomUUID().slice(0, 8)}.wav`
      await writeFile(join(sampleDir, file), Buffer.from(sample), { flag: 'wx', mode: 0o600 })
      log(`Пробная запись сохранена в ${file}.`)
    } else {
      const connected = await readConnection(configFile)
      if (!connected) {
        if (command !== 'status')
          throw new VoiceError('Компьютер не подключён. Выполните команду connect из админки.')
        log('Компьютер не подключён.')
        return 0
      }
      const api = audioApi(connected, request)
      if (command === 'status') {
        const { queued } = await api.queue(1)
        log(`Компьютер подключён к ${connected.origin}. Фраз в очереди ${queued}.`)
      } else if (command === 'run') {
        await runQueue(api, getEngine, signal, log)
      } else {
        const interval = values.every && everyMs(values.every)
        const rejected = new Map()
        if (!interval) log('Жду новые фразы. Остановить — Ctrl+C.')
        if (WINDOWS)
          log(
            'Команда регистрации в Планировщике Windows приведена в справке Averra «Озвучка уроков».',
          )
        for (;;) {
          const asked = performance.now()
          let failed = false
          try {
            await runQueue(api, getEngine, signal, log, {
              wait: interval ? 0 : QUEUE_WAIT,
              rejected,
            })
          } catch (error) {
            if (
              signal.aborted ||
              error instanceof DeviceError ||
              (error instanceof HttpError && [401, 403, 404].includes(error.status))
            )
              throw error
            failed = true
            log(messageFor(error))
          }
          // Без --every паузу держит сам API. Ответил сразу (прежняя версия) или ошибкой — ждём здесь
          if (interval) await wait(interval, undefined, { signal })
          else if (failed || performance.now() - asked < 1000)
            await wait(30_000, undefined, { signal })
        }
      }
    }
    return 0
  } catch (error) {
    if (signal.aborted) {
      log('Работа остановлена. Загруженные записи сохранены.')
      return 130
    }
    // Ошибки сети и сторонних пакетов могут содержать заголовки или исходный текст урока.
    log(messageFor(error))
    return 1
  } finally {
    await engine?.close().catch(() => {})
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const stop = new AbortController()
  const interrupt = () => stop.abort()
  process.on('SIGINT', interrupt)
  try {
    process.exitCode = await runVoiceCli(process.argv.slice(2), { signal: stop.signal })
  } finally {
    process.off('SIGINT', interrupt)
  }
}
