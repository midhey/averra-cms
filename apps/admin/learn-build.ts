import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { unsupportedArrayMethodsIn, unsupportedIn } from './browser-support.ts'

const publicFiles = ['learn.webmanifest', 'learn-icon-192.png', 'learn-icon-512.png']

export function learnBuild(): Plugin {
  return {
    name: 'averra-learn-offline',
    apply: 'build',
    transformIndexHtml(_html, { path }) {
      if (path === '/learn.html')
        return [{ tag: 'link', attrs: { rel: 'manifest', href: '/learn.webmanifest' } }]
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const entry = bundle['learn.html']
        if (entry?.type !== 'asset') this.error('Сборка не содержит learn.html')
        const html =
          typeof entry.source === 'string' ? entry.source : new TextDecoder().decode(entry.source)
        // HTML указывает на бандл кабинета и общие чанки. Админку и каталог шрифтов целиком не скачиваем.
        const assets = new Set<string>()
        for (const [, file] of html.matchAll(/(?:src|href)="\/(assets\/[^"?#]+)"/g)) {
          if (file) assets.add(file)
        }
        for (const file of assets) {
          const chunk = bundle[file]
          if (chunk?.type !== 'chunk') continue
          for (const dependency of chunk.imports) if (bundle[dependency]) assets.add(dependency)
        }
        // Старый iPhone: проверяем и то, что догружается потом (урок, словарь)
        const loaded = new Set(assets)
        for (const file of loaded) {
          const output = bundle[file]
          if (!output) continue
          if (output.type === 'chunk') {
            for (const next of [...output.imports, ...output.dynamicImports]) loaded.add(next)
            for (const css of output.viteMetadata?.importedCss ?? []) loaded.add(css)
          }
          const source = output.type === 'chunk' ? output.code : output.source
          if (typeof source !== 'string') continue
          const [problem] = unsupportedIn(source)
          if (problem)
            this.error(`Кабинет ученика не откроется на старом iPhone: ${file} — ${problem}`)
        }
        for (const [file, output] of Object.entries(bundle)) {
          const [problem] = output.type === 'chunk' ? unsupportedArrayMethodsIn(output.code) : []
          if (problem) this.error(`Админка сломается на старом iPhone: ${file} — ${problem}`)
        }
        const shell = ['learn.html', ...publicFiles, ...assets].map((file) => `/${file}`)
        const hash = createHash('sha256').update(html)
        for (const file of publicFiles)
          hash.update(readFileSync(new URL(`./public/${file}`, import.meta.url)))
        const worker = readFileSync(
          new URL('./src/learn-app/service-worker.js', import.meta.url),
          'utf8',
        )
        const version = hash.update(shell.join('\n')).update(worker).digest('hex').slice(0, 16)
        this.emitFile({
          type: 'asset',
          fileName: 'learn-sw.js',
          source: worker
            .replace("'__LEARN_VERSION__'", JSON.stringify(version))
            .replace("['__LEARN_SHELL__']", JSON.stringify(shell)),
        })
      },
    },
  }
}
