import { resolve } from 'node:path'
import { compile } from 'sass'
import { averraUiImporter } from './sass-importer.ts'

const packageDir = resolve(import.meta.dirname, '..')

/** Куда кладётся собранный CSS справочника: модуль API, который вставляет его в <style> */
export const learnCssModule = resolve(
  packageDir,
  '../../apps/api/src/modules/learn/reference-kit-css.ts',
)

/** CSS серверного справочника из src/learn-server.scss — те же токены и миксины, что у кабинета */
export function learnServerCss() {
  return compile(resolve(packageDir, 'src/learn-server.scss'), {
    importers: [averraUiImporter],
    style: 'compressed',
    // Строка уходит в <style> страницы: ни @charset, ни BOM там не нужны
    charset: false,
  }).css
}

/** Текст модуля: строка CSS. Строку модуля сверяет с исходником тест learn-css.test.ts */
export function learnCssModuleSource(css = learnServerCss()) {
  return [
    '// Собрано из packages/ui/src/learn-server.scss: `pnpm --filter @averra/ui build:learn-css`.',
    '// Руками не править — тест @averra/ui сверяет строку с исходником',
    `export const referenceKitCss = ${JSON.stringify(css)}`,
    '',
  ].join('\n')
}
