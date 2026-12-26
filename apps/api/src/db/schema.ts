// Общий вход в описание таблиц: код берёт их отсюда, а лежат они по областям в schema/.
// Таблицы Learn — только в файлах learn-*: по имени файла modules/boundaries.test.ts узнаёт
// таблицы, которые ядру не видны.
//
// В коде поля в camelCase, в базе колонки в snake_case:
// casing задан в drizzle.config.ts и client.ts

export * from './schema/builds'
export * from './schema/custom-blocks'
export * from './schema/leads'
export * from './schema/learn-audio'
export * from './schema/learn-courses'
export * from './schema/learn-sales'
export * from './schema/learn-students'
export * from './schema/mail'
export * from './schema/media'
export * from './schema/notifications'
export * from './schema/records'
export * from './schema/revisions'
export * from './schema/site-accounts'
export * from './schema/sites'
export * from './schema/users'
