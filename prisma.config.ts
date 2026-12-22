import { defineConfig } from 'prisma/config'

// The CLI is only used at development time (generate / migrate diff).
// At runtime the app opens its own per-user database file and applies the
// SQL migrations in src/main/db/migrations itself.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: 'file:./dev.db' }
})
