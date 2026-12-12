import { test, expect } from '@playwright/test'
import { inDesktop } from './desktop'

test('revset graph search, command discovery, terminal output and native confirmation', async ({}, info) => {
  await inDesktop(info, async (page, app) => {
    const button = (name: string) => page.getByRole('button',{name,exact:true})
    await expect(page.locator('.hunk')).toHaveCount(2)
    await button('Search with revsets').click()
    const text = page.getByRole('searchbox', { name:'Revset' })
    await text.fill('bookm')
    await text.press('Tab')
    await expect(text).toHaveValue('bookmarks()')
    await expect(page.locator('.log-row')).toHaveCount(3)
    await text.fill('not_a_revset(')
    await expect(page.getByRole('alert')).toContainText('Failed to parse')
    await text.fill('::@ & bookmarks()')
    await expect(page.locator('.log-row')).toHaveCount(2)
    await button('Clear search').click()
    await button('Command palette').click()
    await expect(page.locator('.palette-footer')).toContainText(/\d{3} jj commands/)
    await page.screenshot({path:info.outputPath('commands.png'),scale:'css'})
    const query = page.getByLabel('Find command')
    await query.fill('jj status')
    await query.press('Enter')
    await expect(page.locator('.command-help')).toContainText(/Usage: jj(?:\.exe)? status/)
    // Use the real terminal. Substitute the OS confirmation only, refusing all
    // arguments except the two fixed, read-only commands exercised here.
    await app.evaluate(({ dialog }) => {
      let count = 0
      dialog.showMessageBox = async (...params: unknown[]) => {
        const detail = (params[1] as {detail:string}).detail
        if (!detail.includes('\njj "status"\n') && !detail.includes('\njj "version"\n')) throw Error(detail)
        return {response: count++ === 0 ? 0 : 1, checkboxChecked:false}
      }
    })
    await button('Review and run').click()
    await expect(page.locator('.runner')).toContainText('Canceled')
    await button('Review and run').click()
    await expect(page.locator('.runner')).toContainText('Exited with code 0')
    await expect(page.locator('.xterm-rows')).toContainText('SearchBar.tsx')
    await page.screenshot({path:info.outputPath('runner.png'),scale:'css'})
    await page.getByLabel('Command and arguments').fill('version')
    await button('Review and run').click()
    await expect(page.locator('.xterm-rows')).toContainText('jj 0.')
    await button('Done and refresh').click()
    await expect(page.locator('.hunk')).toHaveCount(2)
  })
})

test('drag a hunk for line splitting and use Shift and Alt for merge and rebase', async ({}, info) => {
  await inDesktop(info, async page => {
    const button = (name: string) => page.getByRole('button',{name,exact:true})
    const dialog = page.getByRole('dialog')
    await expect(page.locator('.hunk')).toHaveCount(2)
    await page.locator('.hunk').first().dragTo(page.locator('.split-zone'))
    await button('Clear').click()
    await dialog.getByLabel(/MIN_QUERY_LENGTH/).first().check()
    await dialog.getByLabel('Description', {exact:false}).fill('Extract minimum')
    await page.screenshot({path:info.outputPath('split-lines.png'),scale:'css'})
    await button('Split lines').click()
    await expect(page.locator('.change').filter({hasText:'Extract minimum'})).toHaveCount(1)
    await button('Undo').click()
    await button('Undo operation').click()
    await expect(dialog).not.toBeVisible()
    await button('Redo').click()
    await button('Redo operation').click()
    await expect(page.locator('.change').filter({hasText:'Extract minimum'})).toHaveCount(1)
    const side = page.locator('.change').filter({hasText:'Prevent sidebar'})
    const dest = page.locator('.change').filter({hasText:'Rank exact matches'})
    await page.keyboard.down('Alt')
    await side.dragTo(dest)
    await page.keyboard.up('Alt')
    await expect(button('Stack')).toHaveAttribute('aria-pressed', 'true')
    await button('Cancel').click()
    await page.keyboard.down('Shift')
    await side.dragTo(dest)
    await page.keyboard.up('Shift')
    await dialog.getByRole('textbox').fill('Merge both branches')
    await button('Create merge').click()
    await expect(page.locator('.selected')).toContainText('Merge both branches')
    await button('Details').click()
    await expect(page.locator('.details div').filter({hasText:'Parent'})).toHaveCount(2)
  })
})

test('workspace management, tags and sparse checkout in the GUI', async ({}, info) => {
  await inDesktop(info, async (page, app, profile) => {
    const button = (name: string) => page.getByRole('button',{name,exact:true})
    const palette = async (name: string) => {
      await button('Command palette').click()
      await page.getByLabel('Find command').fill(name)
      await page.getByLabel('Find command').press('Enter')
    }
    const dialog = page.getByRole('dialog')
    await expect(page.locator('.hunk')).toHaveCount(2)
    await palette('Workspaces')
    await button('Add workspace').click()
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled:false,filePaths:[path] })
    }, profile)
    await button('Choose parent folder').click()
    await page.getByLabel('Workspace name').fill('review')
    await button('Create and open').click()
    await expect(page.locator('.repo-name')).toContainText('review')
    await palette('Sparse checkout')
    await page.getByLabel('Included paths', {exact:false}).fill('src')
    await button('Apply patterns').click()
    await expect(dialog).not.toBeVisible()
    await palette('Sparse checkout')
    await expect(page.getByLabel('Included paths', {exact:false})).toHaveValue('src')
    await button('Include all files').click()
    await expect(dialog).not.toBeVisible()
    await palette('Tags')
    await page.getByLabel('Local tag').fill('v2')
    await button('Create tag').click()
    const tag = page.locator('.log .badge[title="v2"]')
    await expect(tag).toHaveCount(1)
    await palette('Tags')
    await button('Delete v2').click()
    await button('Delete tag').click()
    await expect(dialog).not.toBeVisible()
    await expect(tag).toHaveCount(0)
  })
})

test('bisect a real range with a disposable file-presence test', async ({}, info) => {
  await inDesktop(info, async (page, app) => {
    await expect(page.locator('.hunk')).toHaveCount(2)
    await page.getByRole('button',{name:'Command palette'}).click()
    await page.getByLabel('Find command').fill('Bisect')
    await page.getByLabel('Find command').press('Enter')
    const testProgram = "process.exit(Number(require('fs').existsSync('src/lib/search.ts')))"
    const range = 'main..@'
    await page.getByLabel('Revision range').fill(range)
    await page.getByLabel('Test command').fill('node -e "' + testProgram + '"')
    await app.evaluate(({ dialog }, {range, testProgram}) => {
      dialog.showMessageBox = async (...params: unknown[]) => {
        const detail = (params[1] as {detail:string}).detail
        const args = ['bisect','run','--range=' + range,'--','node','-e',testProgram]
        if (!detail.includes('\njj ' + args.map(a => JSON.stringify(a)).join(' ') + '\n')) throw Error(detail)
        return {response:1, checkboxChecked:false}
      }
    }, {range,testProgram})
    await page.getByRole('button',{name:'Review and run'}).click()
    await expect(page.locator('.runner')).toContainText('Exited with code 0')
    await expect(page.locator('.xterm-rows')).toContainText('Build a search index')
    await page.getByRole('button',{name:'Done and refresh'}).click()
  })
})

test('the command runner accepts interactive input and refreshes the graph', async ({}, info) => {
  test.skip(process.platform === 'win32', 'Ctrl+D is a Unix terminal EOF')
  await inDesktop(info, async (page, app) => {
    await expect(page.locator('.hunk')).toHaveCount(2)
    await page.getByRole('button', {name:'Command palette'}).click()
    const query = page.getByLabel('Find command')
    await query.fill('jj describe --stdin')
    await query.press('Enter')
    await app.evaluate(({dialog}) => {
      dialog.showMessageBox = async (...params: unknown[]) => {
        const detail = (params[1] as {detail:string}).detail
        if (!detail.includes('\njj "describe" "--stdin"\n')) throw Error(detail)
        return {response:1, checkboxChecked:false}
      }
    })
    await page.getByRole('button',{name:'Review and run'}).click()
    await page.locator('.terminal-host').click()
    await page.keyboard.type('Typed in Junction')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Control+d')
    await expect(page.locator('.runner')).toContainText('Exited with code 0')
    await page.getByRole('button',{name:'Done and refresh'}).click()
    await expect(page.locator('.selected')).toContainText('Typed in Junction')
  })
})
