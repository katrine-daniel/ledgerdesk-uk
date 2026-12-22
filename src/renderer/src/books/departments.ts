/**
 * Departments (cost centres): an optional tag on any transaction line so the Profit and Loss can be
 * run for one part of the business, e.g. Retail, Online or Installation.
 */
import { BooksError, changeBooks } from './store'
import { audit, can, type BooksCtx } from './engine'
import type { BooksData, Department } from './types'

export const DEPT_CODE = /^[A-Z0-9][A-Z0-9-]{0,9}$/
/** Report filter value for lines with no department. */
export const NO_DEPARTMENT = '__NONE__'

export function requireDepartment(d: BooksData, code: string | undefined): void {
  if (!code) return
  const dept = d.departments.find((x) => x.code === code)
  if (!dept) throw new BooksError(`Department ${code} does not exist`)
  if (!dept.active) throw new BooksError(`Department ${code} ${dept.name} is inactive`)
}

export async function saveDepartment(ctx: BooksCtx, input: Department, isNew: boolean): Promise<Department> {
  can(ctx, 'manage')
  const code = input.code.trim().toUpperCase()
  const saved = changeBooks(ctx.company.id, (d) => {
    if (!DEPT_CODE.test(code)) throw new BooksError('Department code: 1–10 letters, numbers or dashes, e.g. RETAIL')
    if (!input.name.trim()) throw new BooksError('Enter the department name')
    if (isNew) {
      if (d.departments.some((x) => x.code === code)) throw new BooksError(`Department ${code} already exists`)
      const dept = { code, name: input.name.trim(), active: true }
      d.departments.push(dept)
      d.departments.sort((a, b) => a.code.localeCompare(b.code))
      return dept
    }
    const dept = d.departments.find((x) => x.code === code)
    if (!dept) throw new BooksError('Department not found')
    dept.name = input.name.trim()
    return dept
  })
  await audit(ctx, isNew ? 'CREATE' : 'UPDATE', 'Department', `${isNew ? 'Created' : 'Updated'} department ${saved.code} ${saved.name}`, saved.code)
  return saved
}

export async function setDepartmentActive(ctx: BooksCtx, code: string, active: boolean): Promise<void> {
  can(ctx, 'manage')
  changeBooks(ctx.company.id, (d) => {
    const dept = d.departments.find((x) => x.code === code)
    if (!dept) throw new BooksError('Department not found')
    dept.active = active
  })
  await audit(ctx, 'UPDATE', 'Department', `${active ? 'Re-activated' : 'Made inactive'} department ${code}`, code)
}
