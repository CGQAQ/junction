import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { inDesktop } from './desktop'

test('resolve a merge in the desktop editor while retaining clean changes from both sides', async ({}, info) => {
  await inDesktop(info, async (page, app, profile) => {
    const dir = join(profile, 'Merge project')
    const file = join(dir, 'notes.md')
    await mkdir(dir)
    const binary = process.env.JJ_BINARY || resolve('.tools', process.platform === 'win32' ? 'jj.exe' : 'jj')
    function jj(...args: string[]) {
      return execFileSync(binary, ['--quiet', ...args], {
        cwd: dir, encoding: 'utf8', env: {
          ...process.env, JJ_USER: 'App Tester', JJ_EMAIL: 'tester@example.org',
          JJ_CONFIG: join(profile, 'no-user-config.toml'), XDG_CONFIG_HOME: join(profile, 'config'),
          GIT_CONFIG_GLOBAL: join(profile, 'no-git-config'), GIT_CONFIG_NOSYSTEM: '1',
        },
      })
    }
    jj('git', 'init', '--no-colocate')
    await writeFile(file, 'top\nshared\nbase\nfooter\nend\n')
    jj('commit', '-m', 'Base')
    await writeFile(file, 'first\nshared\nleft\nfooter\nend\n')
    jj('describe', '-m', 'Left')
    jj('bookmark', 'create', 'left')
    jj('new', '@-', '-m', 'Right')
    await writeFile(file, 'top\nshared\nright\nfooter\nlast\n')
    jj('new', 'left', '@', '-m', 'Merge both branches')

    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, dir)
    await expect(page.locator('.repo-name')).toContainText('orbit-web')
    await page.getByRole('button', { name: 'Switch repository' }).click()
    await page.locator('.menu').getByRole('button', { name: /^Open repository/ }).click()
    const resolveButton = page.locator('.inspector-head').getByRole('button', { name: 'Resolve conflicts' })
    await resolveButton.click()
    const dialog = page.getByRole('dialog', { name: 'Resolve conflicts' })
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const result = dialog.getByRole('textbox', { name: 'Result' })
    await expect(dialog.getByLabel('Conflicted file')).toHaveValue('notes.md')
    await expect(dialog.getByLabel('Base preview')).toHaveText('base')
    await expect(button('Apply resolution')).toBeDisabled()
    await page.screenshot({ path: info.outputPath('conflict.png') })
    await button('Whole file').click()
    await expect(dialog.getByLabel('Right preview')).toContainText('top')
    await button('Next conflict').click()
    await button('Use left').click()
    await expect(result).toHaveValue('first\nshared\nleft\nfooter\nlast\n')
    await button('Reset').click()
    await button('Use right').click()
    await expect(result).toHaveValue('first\nshared\nright\nfooter\nlast\n')
    const text = 'first\nshared\ncombined\nfooter\nlast\n'
    await result.fill(text)
    await button('Apply resolution').click()
    await expect(dialog).not.toBeVisible()
    await expect(resolveButton).not.toBeVisible()
    expect(await readFile(file, 'utf8')).toBe(text)
    expect(jj('log', '-G', '-r', '@', '-T', 'conflict')).toBe('false')
  })
})
