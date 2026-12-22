import type { Client } from '@libsql/client'

// Bundled at build time: every SQL file in ./migrations, applied in filename order.
const files = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export const MIGRATIONS = Object.entries(files)
  .map(([path, sql]) => ({ name: path.split('/').pop()!.replace(/\.sql$/, ''), sql }))
  .sort((a, b) => a.name.localeCompare(b.name))

/** Apply any migrations not yet recorded in the database. Returns the names applied. */
export async function migrate(client: Client): Promise<string[]> {
  await client.execute('PRAGMA foreign_keys = ON')
  await client.execute(
    'CREATE TABLE IF NOT EXISTS "_ledgerdesk_migrations" ("name" TEXT PRIMARY KEY, "appliedAt" TEXT NOT NULL)'
  )
  const done = new Set((await client.execute('SELECT name FROM "_ledgerdesk_migrations"')).rows.map((r) => String(r.name)))
  const applied: string[] = []
  for (const m of MIGRATIONS) {
    if (done.has(m.name)) continue
    const escaped = m.name.replace(/'/g, "''")
    await client.executeMultiple(
      `BEGIN;\n${m.sql}\nINSERT INTO "_ledgerdesk_migrations" ("name","appliedAt") VALUES ('${escaped}', '${new Date().toISOString()}');\nCOMMIT;`
    )
    applied.push(m.name)
  }
  return applied
}
