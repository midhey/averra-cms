import { writeFileSync } from 'node:fs'
import { learnCssModule, learnCssModuleSource } from './learn-css.ts'

// Пересобирает CSS серверного справочника после правки токенов, темы кабинета или миксинов
writeFileSync(learnCssModule, learnCssModuleSource())
console.log(`Записано: ${learnCssModule}`)
