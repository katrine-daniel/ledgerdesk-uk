import type { AuditEntry } from '@shared/ipc-contract'
import type { ServiceContext } from './context'

type Tx = Pick<ServiceContext['db'], 'auditLog'>

export async function writeAudit(
  db: Tx,
  ctx: Pick<ServiceContext, 'user'>,
  entry: { companyId?: string | null; action: string; entityType: string; entityId?: string | null; summary: string; details?: unknown }
): Promise<void> {
  await db.auditLog.create({
    data: {
      companyId: entry.companyId ?? null,
      userName: ctx.user.displayName,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary,
      details: entry.details === undefined ? null : JSON.stringify(entry.details)
    }
  })
}

export async function listAudit(ctx: ServiceContext, companyId: string | undefined, limit: number): Promise<AuditEntry[]> {
  const rows = await ctx.db.auditLog.findMany({
    where: companyId ? { companyId } : {},
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit
  })
  return rows.map((r) => ({
    id: r.id,
    userName: r.userName,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    summary: r.summary,
    createdAt: r.createdAt.toISOString()
  }))
}
