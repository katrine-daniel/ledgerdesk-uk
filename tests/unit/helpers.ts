import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bootstrap } from '../../src/main/bootstrap'
import type { Db } from '../../src/main/db/database'
import { createRouter } from '../../src/main/ipc/router'

export async function makeTestApp() {
  const dir = mkdtempSync(join(tmpdir(), 'ledgerdesk-test-'))
  const dbPath = join(dir, 'test.db')
  const db: Db = await bootstrap(dbPath)
  const handle = createRouter(db, { name: 'LedgerDesk UK', version: 'test', databasePath: dbPath, electron: '-', node: process.versions.node })
  async function call<T = any>(channel: string, payload?: unknown): Promise<T> {
    const res = await handle(channel, payload)
    if (!res.ok) throw Object.assign(new Error(res.error.message), { code: res.error.code, issues: res.error.issues })
    return res.data as T
  }
  async function cleanup() {
    await db.$disconnect()
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // Windows may keep the SQLite file handle briefly; the OS temp cleaner will remove it.
    }
  }
  return { db, dbPath, dir, handle, call, cleanup }
}
