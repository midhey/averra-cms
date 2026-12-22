import { relative, resolve } from 'node:path'
import { compile } from 'sass'
import { averraUiImporter } from './sass-importer.ts'

const packageDir = resolve(import.meta.dirname, '..')
const repoRoot = resolve(packageDir, '../..')
const apiModules = resolve(repoRoot, 'apps/api/src/modules')

/**
 * CSS серверной страницы API: исходник .scss и модуль TS, который вставляет строку в <style>.
 * CSS живёт в .scss, а не строкой в TS, чтобы его видели stylelint и проверка токенов
 */
export type ServerStyle = {
  /** Исходник .scss */
  source: string
  /** Собранный модуль со строкой CSS */
  module: string
  /** Имя экспорта строки в модуле */
  exportName: string
}

/** Серверный справочник: те же токены и миксины, что у кабинета, и раскладка его страниц */
export const learnServerStyle: ServerStyle = {
  source: resolve(packageDir, 'src/learn-server.scss'),
  module: resolve(apiModules, 'learn/reference-kit-css.ts'),
  exportName: 'referenceKitCss',
}

/** Страница ответа на форму без JavaScript: только переменные темы сайта */
export const leadPageStyle: ServerStyle = {
  source: resolve(apiModules, 'leads/page.scss'),
  module: resolve(apiModules, 'leads/page-css.ts'),
  exportName: 'leadPageCss',
}

/** Страница оплаты /pay/<id>: та же оболочка ответа, что у страницы заявки, логотип школы */
export const paymentPageStyle: ServerStyle = {
  source: resolve(apiModules, 'learn/payment-page.scss'),
  module: resolve(apiModules, 'learn/payment-page-css.ts'),
  exportName: 'paymentPageCss',
}

/** Содержимое личного кабинета сайта: стоит внутри страницы сайта, все правила — под .account */
export const cabinetPageStyle: ServerStyle = {
  source: resolve(apiModules, 'cabinet/page.scss'),
  module: resolve(apiModules, 'cabinet/page-css.ts'),
  exportName: 'cabinetPageCss',
}

export const serverStyles: readonly ServerStyle[] = [
  learnServerStyle,
  leadPageStyle,
  paymentPageStyle,
  cabinetPageStyle,
]

export function compileServerCss(style: ServerStyle) {
  return compile(style.source, {
    importers: [averraUiImporter],
    style: 'compressed',
    // Строка уходит в <style> страницы: ни @charset, ни BOM там не нужны
    charset: false,
  }).css
}

/** CSS серверного справочника из src/learn-server.scss — те же токены и миксины, что у кабинета */
export function learnServerCss() {
  return compileServerCss(learnServerStyle)
}

/** Текст модуля: строка CSS. Строку модуля сверяет с исходником тест learn-css.test.ts */
export function serverCssModuleSource(style: ServerStyle, css = compileServerCss(style)) {
  const source = relative(repoRoot, style.source).replaceAll('\\', '/')
  return [
    `// Собрано из ${source}: \`pnpm --filter @averra/ui build:learn-css\`.`,
    '// Руками не править — тест @averra/ui сверяет строку с исходником',
    `export const ${style.exportName} = ${JSON.stringify(css)}`,
    '',
  ].join('\n')
}
