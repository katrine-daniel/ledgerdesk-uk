import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const userData = mkdtempSync(join(tmpdir(), 'ledgerdesk-e2e-'))

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: ['.'], env: { ...process.env, LEDGERDESK_USER_DATA: userData, ELECTRON_RENDERER_URL: '' } })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

test('desktop shell starts with the training company and enforces security settings', async () => {
  const { app, page } = await launch()
  await expect(page.getByRole('button', { name: 'Switch company' })).toContainText('Daniel Office Supplies Ltd')
  await expect(page.getByText('Welcome to LedgerDesk UK')).toBeVisible()
  // Renderer must not have Node access; only the narrow bridge exists.
  expect(await page.evaluate(() => typeof (globalThis as any).require)).toBe('undefined')
  expect(await page.evaluate(() => typeof (globalThis as any).process)).toBe('undefined')
  expect(await page.evaluate(() => Object.keys((globalThis as any).ledgerdesk))).toEqual(['invoke'])
  const blocked = await page.evaluate(() => (globalThis as any).ledgerdesk.invoke('fs:read', {}).then(() => 'allowed', (e: Error) => e.message))
  expect(blocked).toContain('Blocked IPC channel')
  await page.screenshot({ path: 'docs/screenshots/dashboard.png' })
  await app.close()
})

test('create a company with the guided wizard, lock a period, and keep data after restart', async () => {
  let { app, page } = await launch()
  await page.getByRole('button', { name: 'Switch company' }).click()
  await page.getByRole('button', { name: 'New company…' }).click()
  const dialog = page.getByRole('dialog', { name: 'New company' })
  await dialog.getByRole('textbox', { name: 'Company name', exact: true }).fill('Northbank Joinery Ltd')
  await dialog.getByRole('textbox', { name: 'Company registration number', exact: true }).fill('12345678')
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('textbox', { name: 'Address line 1', exact: true }).fill('12 Canal Street')
  await dialog.getByRole('textbox', { name: 'Town / City', exact: true }).fill('Manchester')
  await dialog.getByRole('textbox', { name: 'Postcode', exact: true }).fill('bad')
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Enter a valid UK postcode')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Postcode', exact: true }).fill('m1 3he')
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click() // VAT: not registered
  await dialog.getByRole('button', { name: 'Next' }).click() // Financial year defaults
  await expect(dialog.getByText('Review').first()).toBeVisible()
  await page.screenshot({ path: 'docs/screenshots/new-company-wizard.png' })
  await dialog.getByRole('button', { name: 'Create company' }).click()
  await expect(page.getByRole('button', { name: 'Switch company' })).toContainText('Northbank Joinery Ltd')
  await expect(page.getByRole('cell', { name: 'M1 3HE' }).or(page.getByText(/M1 3HE/))).toBeVisible()

  await page.keyboard.press('Alt+3')
  await page.getByRole('button', { name: 'Lock' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Lock period' }).click()
  await expect(page.getByText('Locked', { exact: true }).locator('visible=true').first()).toBeVisible()
  await page.screenshot({ path: 'docs/screenshots/periods.png' })
  await app.close()

  ;({ app, page } = await launch())
  await expect(page.getByRole('button', { name: 'Switch company' })).toContainText('Northbank Joinery Ltd')
  await page.keyboard.press('Alt+5')
  await expect(page.getByText(/Locked period/).locator('visible=true').first()).toBeVisible()
  await app.close()
})
