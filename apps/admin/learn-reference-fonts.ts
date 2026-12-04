import { basename, relative } from 'node:path'
import { allFontFiles, fontFaceCss, fontFilePath } from '@averra/tokens/vite'
import { normalizePath, type Plugin } from 'vite'

const stylesheet = 'learn-reference-fonts.css'

export function learnReferenceFonts(): Plugin {
  return {
    name: 'averra-learn-reference-fonts',
    configureServer(server) {
      server.middlewares.use(`/${stylesheet}`, (_req, res) => {
        const css = fontFaceCss(allFontFiles(), ({ package: pkg, file }) => {
          const filePath = fontFilePath(pkg, file)
          const path = normalizePath(relative(server.config.root, filePath))
          return path.startsWith('../') ? `/@fs/${normalizePath(filePath)}` : `/${path}`
        })
        res.setHeader('Content-Type', 'text/css; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(css)
      })
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const urls = new Map<string, string>()
        // Используем WOFF2 из сборки кабинета и сохраняем их хеши для кеширования.
        for (const asset of Object.values(bundle)) {
          if (asset.type !== 'asset' || !asset.fileName.endsWith('.woff2')) continue
          for (const name of asset.originalFileNames) {
            urls.set(basename(name), `/${asset.fileName}`)
          }
        }
        const css = fontFaceCss(allFontFiles(), ({ file }) => {
          const url = urls.get(file)
          if (!url) this.error(`Сборка кабинета не содержит шрифт ${file}`)
          return url
        })
        this.emitFile({ type: 'asset', fileName: stylesheet, source: css })
      },
    },
  }
}
