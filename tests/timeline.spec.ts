import { expect, test, type Page } from '@playwright/test'
import { inDesktop } from './desktop'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function describe(page: Page, message: string) {
  await button(page, 'Describe').click()
  await page.getByRole('dialog').getByRole('textbox').fill(message)
  await button(page, 'Save description').click()
  await expect(page.locator('.selected')).toContainText(message)
}

test('inspect, revert and restore a selected operation', async ({}, info) => {
  await inDesktop(info, async page => {
    await expect(page.locator('.patch')).toContainText('MIN_QUERY_LENGTH')
    await describe(page, 'Draft search update')
    await describe(page, 'Publish search update')

    const dialog = page.getByRole('dialog', { name: 'Operation log' })
    const patch = dialog.locator('.tl-patch')
    await button(page, 'Operation log').click()
    await expect(patch).toContainText('+Publish search update')
    const last = await dialog.locator('.tl-entry code').first().innerText()
    await expect(button(page, 'Restore state')).toBeDisabled()
    await expect(dialog).toContainText('maya@orbit.example')
    await page.screenshot({ path: info.outputPath('operation-log.png') })
    await button(page, 'Revert operation').click()
    await expect(dialog.locator('.tl-confirm')).toContainText('inverse')
    await button(page, 'Revert operation').click()
    await expect(dialog).not.toBeVisible()
    await expect(page.locator('.selected')).toContainText('Draft search update')

    await button(page, 'Operation log').click()
    await dialog.getByRole('searchbox').fill(last)
    // The revert message also contains the original ID.
    await dialog.locator('.tl-entry').filter({ has: page.locator('code', { hasText: last }) }).click()
    await button(page, 'Restore state').click()
    await expect(patch).toContainText('+Publish search update')
    await expect(dialog.getByRole('checkbox', { name: 'Include remote-tracking bookmarks' })).not.toBeChecked()
    await button(page, 'Cancel').click()
    await expect(dialog.locator('.tl-confirm')).toHaveCount(0)
    await button(page, 'Restore state').click()
    await expect(dialog.locator('.tl-confirm')).toBeVisible()
    await button(page, 'Restore state').click()
    await expect(dialog).not.toBeVisible()
    await expect(page.locator('.selected')).toContainText('Publish search update')
  })
})

test('browse evolution and recover a hidden version without replacing the working copy', async ({}, info) => {
  await inDesktop(info, async page => {
    await expect(page.locator('.patch')).toContainText('MIN_QUERY_LENGTH')
    await describe(page, 'Early search draft')
    await describe(page, 'Revised project search')
    await page.locator('.selected .row-menu').click()
    await button(page, 'Change evolution').click()
    const dialog = page.getByRole('dialog', { name: 'Change evolution' })
    await expect(dialog.locator('.tl-patch')).toContainText('+Revised project search')
    await dialog.locator('.tl-entry').filter({ hasText: 'Early search draft' }).click()
    await expect(dialog.locator('.tl-patch')).toContainText('+Early search draft')
    await dialog.getByRole('combobox').selectOption({ index: 1 })
    await expect(dialog.locator('.tl-patch')).toContainText('-Revised project search')
    await page.screenshot({ path: info.outputPath('evolution.png') })
    await button(page, 'Recover as new change').click()
    await expect(dialog.locator('.tl-confirm')).toContainText('new change ID')
    await button(page, 'Recover as new change').click()
    await expect(dialog).not.toBeVisible()
    await expect(page.locator('.change').filter({ hasText: 'Early search draft' })).toHaveCount(1)
    await expect(page.locator('.change').filter({ hasText: 'Revised project search' }).locator('.at')).toBeVisible()
  })
})
