import { createClient } from '@libsql/client'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient } from '../generated/prisma/client'
import { migrate } from './migrate'

export type Db = PrismaClient

export function fileUrl(filePath: string): string {
  return `file:${filePath.replace(/\\/g, '/')}`
}

/** Open (creating if needed) a LedgerDesk SQLite database file and bring its schema up to date. */
export async function openDatabase(filePath: string): Promise<Db> {
  const url = fileUrl(filePath)
  const raw = createClient({ url })
  try {
    await migrate(raw)
  } finally {
    raw.close()
  }
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url }) })
  await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON')
  return prisma
}
