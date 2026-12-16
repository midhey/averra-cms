// globalSetup Vitest: снимок базы после миграций на прогон, как у тестов API. Через реэкспорт —
// чтобы путь к модулю API разрешил сам Vite, по exports пакета
export { setup } from '@averra/api/testing/db-template-setup'
