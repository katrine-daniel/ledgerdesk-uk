// Generates the next SQL migration from prisma/schema.prisma.
// Usage: npm run db:migration -- <name>
// The app applies these SQL files itself at start-up (see src/main/db/migrate.ts).
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const name = (process.argv[2] || 'change').replace(/[^a-z0-9_]/gi, '_').toLowerCase()
const dir = 'src/main/db/migrations'
const existing = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
const next = String(existing.length + 1).padStart(4, '0')
const prisma = join('node_modules', '.bin', process.platform === 'win32' ? 'prisma.cmd' : 'prisma')

let from = ['--from-empty']
let tmp
if (existing.length) {
  // Build a scratch DB from the existing migrations and diff against it.
  tmp = mkdtempSync(join(tmpdir(), 'ledgerdesk-mig-'))
  const db = join(tmp, 'base.db').replace(/\\/g, '/')
  for (const f of existing) {
    execFileSync(prisma, ['db', 'execute', '--url', `file:${db}`, '--file', join(dir, f)], { stdio: 'inherit', shell: true })
  }
  from = ['--from-url', `file:${db}`]
}
const sql = execFileSync(prisma, ['migrate', 'diff', ...from, '--to-schema', 'prisma/schema.prisma', '--script'], { shell: true }).toString()
if (tmp) rmSync(tmp, { recursive: true, force: true })
if (!sql.trim() || /empty migration/i.test(sql)) {
  console.log('No schema changes.')
} else {
  const file = join(dir, `${next}_${name}.sql`)
  writeFileSync(file, sql)
  console.log('Wrote', file)
}
