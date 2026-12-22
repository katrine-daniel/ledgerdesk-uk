import type { CompanyInput } from '@shared/ipc-contract'
import { todayIso } from '@shared/dates'
import { AppError } from '../errors'
import type { ServiceContext } from '../services/context'
import { createCompany, toCompanyDetail } from '../services/company-service'
import { writeAudit } from '../services/audit-service'
import { getSetting, setSetting } from '../services/settings-service'
import type { CompanyDetail } from '@shared/ipc-contract'

/** Fictional training company. All details are invented for practice. */
export function trainingCompanyInput(today = todayIso()): CompanyInput {
  // Books start at the beginning of the current UK tax/financial year (1 April).
  const [y, m] = today.split('-').map(Number)
  const fyStartYear = m >= 4 ? y : y - 1
  return {
    name: 'Daniel Office Supplies Ltd',
    tradingName: 'Daniel Office Supplies',
    companyNumber: '09876543',
    addressLine1: 'Unit 4, Meridian Trade Park',
    addressLine2: 'Hawthorn Road',
    town: 'Leicester',
    county: 'Leicestershire',
    postcode: 'LE4 9XZ',
    country: 'United Kingdom',
    phone: '0116 496 0123',
    email: 'accounts@danieloffice.example',
    website: 'www.danieloffice.example',
    vatRegistered: true,
    vatNumber: 'GB555987621',
    vatScheme: 'STANDARD',
    vatReturnFrequency: 'QUARTERLY',
    financialYearStartMonth: 4,
    booksStartDate: `${fyStartYear}-04-01`
  }
}

export async function ensureTrainingCompany(ctx: ServiceContext): Promise<void> {
  if ((await ctx.db.company.count()) > 0) return
  const company = await createCompany(ctx, trainingCompanyInput(), { isTraining: true })
  await setSetting(ctx.db, 'activeCompanyId', company.id)
}

/** Delete and recreate the training company only. Other companies are never touched. */
export async function resetTrainingCompany(ctx: ServiceContext): Promise<CompanyDetail> {
  const existing = await ctx.db.company.findMany({ where: { isTraining: true } })
  const activeId = await getSetting(ctx.db, 'activeCompanyId')
  await ctx.db.$transaction(async (tx) => {
    for (const c of existing) await tx.company.delete({ where: { id: c.id } })
    await writeAudit(tx, ctx, { action: 'RESET', entityType: 'Company', summary: 'Reset training company practice data' })
  })
  const created = await createCompany(ctx, trainingCompanyInput(), { isTraining: true })
  if (!activeId || existing.some((c) => c.id === activeId)) await setSetting(ctx.db, 'activeCompanyId', created.id)
  const row = await ctx.db.company.findUnique({ where: { id: created.id } })
  if (!row) throw new AppError('INTERNAL', 'Training company was not recreated')
  return toCompanyDetail(row)
}
