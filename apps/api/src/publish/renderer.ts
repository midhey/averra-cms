import { spawn } from 'node:child_process'
import { mkdir, readlink, rm, symlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildWarningsFrom, RENDER_WARNING_PREFIX } from '@averra/schema'
import { buildProcessEnv } from '../config'
import { BuildFailure } from './queue'

/**
 * Папка рендерера по умолчанию: apps/renderer рядом с apps/api. Путь считается от этого файла,
 * и глубина у него та же, что у собранного API (src/publish/ и dist/server/), поэтому верен
 * и в репозитории, и в образе. В образе его всё равно задаёт RENDERER_DIR
 */
export const defaultRendererDir = () => fileURLToPath(new URL('../../../renderer', import.meta.url))

/** Скрипт сборки релиза в пакете рендерера */
export const RENDER_SCRIPT = join('scripts', 'build-release.mjs')

/**
 * Папка в cacheDir, куда в образе ведёт ссылка apps/renderer/.astro (deploy/Dockerfile): .astro
 * Astro пишет всегда в корень проекта, а код рендерера в образе только для чтения. Папку создаёт
 * API перед каждой сборкой — ссылка из образа не должна вести в пустоту
 */
export const DOT_ASTRO_CACHE = 'dot-astro'

/** Сколько вывода сборщика держать в памяти: на причину сбоя хватает хвоста */
const OUTPUT_TAIL = 64 * 1024

/**
 * Сколько строк предупреждений рендерера держать до разбора. Их ищем во всём выводе, а не в хвосте:
 * на большом сайте строка про первую страницу ушла бы из хвоста раньше конца сборки
 */
const WARNING_LINES_MAX = 1000

export type RenderOptions = {
  rendererDir: string
  /** Адрес API, откуда сборщик берёт снимок сайта: этот же процесс на loopback */
  apiUrl: string
  /**
   * Кеш сборщика: кеши Astro и Vite (scripts/build-release.mjs) и .astro (DOT_ASTRO_CACHE) —
   * вне папки рендерера, которая в образе только для чтения
   */
  cacheDir: string
  timeoutMs: number
  /** --max-old-space-size процесса сборки, МБ */
  maxMemoryMb: number
  /** Node, которой запускать сборку. По умолчанию — та же, что у API */
  nodePath?: string
}

export type Render = (input: {
  siteId: string
  outDir: string
  /** Остановка API: процесс сборщика убивается сразу */
  signal?: AbortSignal
}) => Promise<{
  peakRssBytes?: number
  /** Что рендерер не вывел и почему (RENDER_WARNING_PREFIX): сборка удачна, а блока на сайте нет */
  warnings?: string[]
}>

/** Убирает цвета терминала из вывода: в админке они были бы мусором */
const ANSI_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
const plain = (text: string) => text.replace(ANSI_COLOR, '')

/** Последняя строка вывода, если это JSON с пиковой памятью (её печатает build-release.mjs) */
function peakFrom(stdout: string) {
  const last = stdout.trim().split('\n').at(-1)
  try {
    const parsed = JSON.parse(last ?? '') as { peakRssBytes?: unknown }
    return typeof parsed.peakRssBytes === 'number' ? parsed.peakRssBytes : undefined
  } catch {
    return undefined
  }
}

/**
 * Ссылка cacheDir/node_modules → node_modules рендерера. Пререндер Astro лежит в .astro, а в образе
 * это ссылка в cacheDir на томе сайтов: на том же диске, что и папка релиза, иначе Astro не
 * перенесёт файлы rename'ом. Node ищет пакеты от настоящего пути модуля, вверх от cacheDir, и без
 * этой ссылки не находил react. Junction — чтобы на Windows ссылка ставилась без прав админа
 */
async function linkRendererModules(options: Pick<RenderOptions, 'cacheDir' | 'rendererDir'>) {
  const link = join(options.cacheDir, 'node_modules')
  const target = join(options.rendererDir, 'node_modules')
  const current = await readlink(link).catch(() => undefined)
  if (current !== undefined && resolve(current) === resolve(target)) return
  await rm(link, { recursive: true, force: true })
  await symlink(target, link, 'junction')
}

/**
 * Сборка сайта отдельным процессом Node: scripts/build-release.mjs рендерера. Отдельный процесс —
 * чтобы память сборки освобождалась целиком, зависшая сборка убивалась по времени, а сбой
 * сборщика не ронял API. Ненулевой код, сигнал или таймаут — BuildFailure с хвостом вывода
 */
export function rendererProcess(options: RenderOptions): Render {
  return async ({ siteId, outDir, signal }) => {
    try {
      await mkdir(join(options.cacheDir, DOT_ASTRO_CACHE), { recursive: true })
      await linkRendererModules(options)
    } catch (error) {
      throw new BuildFailure(`Не удалось подготовить кеш сборки: ${(error as Error).message}`)
    }
    return new Promise((resolve, reject) => {
      // Секреты API сюда не попадают: из его окружения — только список из config.ts
      const env: Record<string, string> = {
        ...buildProcessEnv(),
        NODE_ENV: 'production',
        ASTRO_TELEMETRY_DISABLED: '1',
        CMS_SITE_ID: siteId,
        CMS_API_URL: options.apiUrl,
        CMS_LINKS: 'relative',
        AVERRA_OUT_DIR: outDir,
        AVERRA_CACHE_DIR: options.cacheDir,
      }
      const child = spawn(
        options.nodePath ?? process.execPath,
        [`--max-old-space-size=${options.maxMemoryMb}`, RENDER_SCRIPT],
        {
          cwd: options.rendererDir,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          ...(signal ? { signal, killSignal: 'SIGKILL' as const } : {}),
        },
      )
      let stdout = ''
      let output = ''
      // Недописанная строка каждого потока: кусок вывода может оборваться посреди строки
      const partial = { stdout: '', stderr: '' }
      const warningLines: string[] = []
      const collectWarnings = (text: string, stream: keyof typeof partial) => {
        const lines = (partial[stream] + text).split('\n')
        partial[stream] = lines.pop() ?? ''
        for (const line of lines) {
          if (line.includes(RENDER_WARNING_PREFIX) && warningLines.length < WARNING_LINES_MAX) {
            warningLines.push(line)
          }
        }
      }
      const keep = (chunk: Buffer, toStdout: boolean) => {
        const text = chunk.toString('utf8')
        if (toStdout) stdout = (stdout + text).slice(-OUTPUT_TAIL)
        output = (output + text).slice(-OUTPUT_TAIL)
        collectWarnings(text, toStdout ? 'stdout' : 'stderr')
      }
      child.stdout.on('data', (chunk: Buffer) => keep(chunk, true))
      child.stderr.on('data', (chunk: Buffer) => keep(chunk, false))
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGKILL')
      }, options.timeoutMs)
      let failedToStart: Error | undefined
      child.on('error', (error) => {
        // Прерывание по signal тоже приходит сюда (AbortError), а потом ещё и close
        if (error.name !== 'AbortError') failedToStart = error
      })
      child.on('close', (code, exitSignal) => {
        clearTimeout(timer)
        const peak = peakFrom(stdout)
        if (failedToStart) {
          reject(new BuildFailure(`Не удалось запустить сборку: ${failedToStart.message}`))
        } else if (signal?.aborted) {
          reject(new BuildFailure('Сборка прервана остановкой API', peak))
        } else if (timedOut) {
          reject(
            new BuildFailure(
              `Сборка не уложилась в ${Math.round(options.timeoutMs / 1000)} с и остановлена`,
              peak,
            ),
          )
        } else if (code === 0) {
          // Сборка удачна, но рендерер мог что-то не вывести: причина — в журнал сборки
          const warnings = buildWarningsFrom(
            plain([...warningLines, partial.stdout, partial.stderr].join('\n')),
          )
          resolve({ peakRssBytes: peak, warnings })
        } else {
          // SIGKILL без нашего таймаута — обычно ядро: процессу не хватило памяти (OOM)
          const reason =
            exitSignal === 'SIGKILL'
              ? 'процесс убит системой — скорее всего, не хватило памяти'
              : exitSignal
                ? `остановлена сигналом ${exitSignal}`
                : `код выхода ${code}`
          reject(new BuildFailure(`Сборка упала (${reason}):\n${plain(output).trim()}`, peak))
        }
      })
    })
  }
}
