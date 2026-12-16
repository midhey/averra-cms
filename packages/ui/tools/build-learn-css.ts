import { writeFileSync } from 'node:fs'
import { serverCssModuleSource, serverStyles } from './learn-css.ts'

// Пересобирает CSS серверных страниц (справочник, ответ на форму) после правки их .scss, токенов,
// темы кабинета или миксинов
for (const style of serverStyles) {
  writeFileSync(style.module, serverCssModuleSource(style))
  console.log(`Записано: ${style.module}`)
}
