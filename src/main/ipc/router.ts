import { ZodError } from 'zod'
import { ipcContract, type IpcChannel, type IpcResult } from '@shared/ipc-contract'
import { roleCan, type Permission } from '@shared/roles'
import type { Db } from '../db/database'
import { AppError } from '../errors'
import type { ServiceContext } from '../services/context'
import * as companies from '../services/company-service'
import * as settings from '../services/settings-service'
import { listAudit, writeAudit } from '../services/audit-service'
import { resetTrainingCompany } from '../seed/training-company'

type Handler = (ctx: ServiceContext, input: any) => Promise<unknown>

// Which roles may do what is defined once in @shared/roles (read, write, manage, admin).

export interface AppMeta {
  name: string
  version: string
  databasePath: string
  electron: string
  node: string
}

export function createRouter(db: Db, meta: AppMeta) {
  const routes: { [C in IpcChannel]: { permission: Permission; handler: Handler } } = {
    'app:info': { permission: 'read', handler: async () => meta },
    'settings:get': { permission: 'read', handler: async () => settings.getSettings(db) },
    'settings:setBeginnerMode': {
      permission: 'read',
      handler: async (_ctx, i) => {
        await settings.setSetting(db, 'beginnerMode', String(i.enabled))
        return settings.getSettings(db)
      }
    },
    'users:list': { permission: 'read', handler: async () => settings.listUsers(db) },
    'users:listAll': { permission: 'admin', handler: async () => settings.listAllUsers(db) },
    'users:save': { permission: 'admin', handler: (ctx, i) => settings.saveUser(ctx, i) },
    'users:setActive': { permission: 'admin', handler: (ctx, i) => settings.setUserActive(ctx, i.userId, i.active) },
    // Switching user is always allowed (with the PIN, if the user has one) so a read-only user can switch back.
    'users:switch': {
      permission: 'read',
      handler: async (_ctx, i) => {
        await settings.switchUser(db, i.userId, i.pin)
        return settings.getSettings(db)
      }
    },
    'company:list': { permission: 'read', handler: (ctx, i) => companies.listCompanies(ctx, i.includeArchived) },
    'company:get': { permission: 'read', handler: (ctx, i) => companies.getCompany(ctx, i.id) },
    'company:create': { permission: 'manage', handler: (ctx, i) => companies.createCompany(ctx, i) },
    'company:update': { permission: 'manage', handler: (ctx, i) => companies.updateCompany(ctx, i.id, i.data) },
    'company:switch': {
      permission: 'read',
      handler: async (ctx, i) => {
        await companies.switchCompany(ctx, i.id)
        return settings.getSettings(db)
      }
    },
    'company:archive': { permission: 'manage', handler: (ctx, i) => companies.archiveCompany(ctx, i.id, i.archived) },
    'company:financialYears': { permission: 'read', handler: (ctx, i) => companies.listFinancialYears(ctx, i.companyId) },
    'company:addFinancialYear': { permission: 'manage', handler: (ctx, i) => companies.addFinancialYear(ctx, i.companyId) },
    'company:setPeriodLock': { permission: 'manage', handler: (ctx, i) => companies.setPeriodLock(ctx, i.periodId, i.locked) },
    'company:resetTrainingCompany': { permission: 'manage', handler: (ctx) => resetTrainingCompany(ctx) },
    'audit:list': { permission: 'read', handler: (ctx, i) => listAudit(ctx, i.companyId, i.limit) },
    // Ledger modules record their own actions in the audit trail.
    'audit:record': {
      permission: 'write',
      handler: async (ctx, i) => {
        await writeAudit(ctx.db, ctx, i)
        return null
      }
    }
  }

  return async function handle(channel: string, payload: unknown): Promise<IpcResult<unknown>> {
    try {
      if (!Object.prototype.hasOwnProperty.call(ipcContract, channel)) throw new AppError('VALIDATION', `Unknown request "${channel}"`)
      const c = channel as IpcChannel
      const input = ipcContract[c].input.parse(payload)
      const user = await settings.getCurrentUser(db)
      const route = routes[c]
      if (!roleCan(user.role, route.permission)) {
        throw new AppError('FORBIDDEN', `${user.displayName} does not have permission to do this. Switch to a user with more access.`)
      }
      return { ok: true, data: await route.handler({ db, user }, input) }
    } catch (err) {
      if (err instanceof ZodError) {
        const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
        return { ok: false, error: { code: 'VALIDATION', message: issues[0]?.message ?? 'Invalid request', issues } }
      }
      if (err instanceof AppError) return { ok: false, error: { code: err.code, message: err.message, issues: err.issues } }
      console.error(`[ipc] ${channel} failed`, err)
      return { ok: false, error: { code: 'INTERNAL', message: 'An unexpected error occurred. The operation was not completed.' } }
    }
  }
}
