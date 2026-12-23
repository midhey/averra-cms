import { fileURLToPath } from 'node:url'
import { BROWSER_TARGET, fontFilesPlugin } from '@averra/tokens/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { learnBuild } from './learn-build.ts'
import { learnReferenceFonts } from './learn-reference-fonts.ts'
import { sandboxCsp } from './src/editor/sandbox-document'

// Адрес API и порт переопределяются, чтобы e2e поднимали свою копию рядом с pnpm dev
const apiUrl = process.env.CMS_API_URL ?? 'http://localhost:4000'
const port = Number(process.env.ADMIN_PORT ?? 5173)

export default defineConfig({
  // Шрифты темы сайта для предпросмотра (virtual:averra/font-files): все файлы каталога ссылками
  // Vite, браузер грузит только те, что стоят в теме предпросмотра
  plugins: [
    react(),
    fontFilesPlugin({ as: 'url' }),
    learnBuild(),
    learnReferenceFonts(),
    {
      name: 'shared-preview',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith('/learn.html/')) req.url = '/learn.html'
          if (req.url?.startsWith('/preview/')) {
            req.url = '/preview.html'
            res.setHeader('Referrer-Policy', 'no-referrer')
            res.setHeader('X-Robots-Tag', 'noindex, nofollow')
            res.setHeader('Cache-Control', 'no-store')
          }
          // Рамка предпросмотра со скриптами — со своей политикой, как в deploy/Caddyfile: e2e
          // проверяют загрузчик под ней, а не без неё
          if (req.url?.split('?')[0] === '/sandbox.html') {
            res.setHeader(
              'Content-Security-Policy',
              `${sandboxCsp(`http://${req.headers.host}`)}; frame-ancestors http://${req.headers.host}`,
            )
          }
          if (/\.woff2?(\?|$)/.test(req.url ?? ''))
            res.setHeader('Access-Control-Allow-Origin', '*')
          next()
        })
      },
    },
  ],
  build: {
    target: BROWSER_TARGET,
    rolldownOptions: {
      input: {
        admin: fileURLToPath(new URL('./index.html', import.meta.url)),
        preview: fileURLToPath(new URL('./preview.html', import.meta.url)),
        learn: fileURLToPath(new URL('./learn.html', import.meta.url)),
      },
    },
  },
  server: {
    port,
    // В разработке админка ходит в API через прокси — без CORS
    proxy: {
      '/api': apiUrl,
      '^/(?:grammar(?:/|\\?|$)|(?:sitemap\\.xml|robots\\.txt)(?:\\?|$))': {
        target: apiUrl,
        rewrite: (path) => `/api/learn/app/reference${path.replace(/^([^?]*)\/(?=\?|$)/, '$1')}`,
      },
      '^/pay/[0-9a-fA-F-]{36}(\\?.*)?$': {
        target: apiUrl,
        rewrite: (path) =>
          path.replace(/^\/pay\/([0-9a-fA-F-]{36})/, '/api/learn/app/payments/$1/page'),
      },
    },
  },
})
