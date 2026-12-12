import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inDesktop } from './desktop'

test('preview, publish and clone using a disposable local Git remote', async ({}, info) => {
  await inDesktop(info, async (page, app, profile) => {
    const remote = join(profile, 'test remote.git')
    const clone = join(profile, 'Cloned Orbit')
    await mkdir(clone)
    const git = (...args: string[]) => execFileSync('git', args, {
      cwd: profile, encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: join(profile, 'no-git-config'), GIT_CONFIG_NOSYSTEM: '1' },
    }).trim()
    git('init', '--bare', '--initial-branch=main', remote)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    await expect(page.locator('.repo-name')).toContainText('orbit-web')
    await button('Remotes').click()
    await button('Add remote').click()
    await dialog.getByLabel('Fetch URL or local path').fill(remote)
    await button('Add remote').click()
    await button('Push').click()
    await dialog.getByRole('checkbox', { name: /main/ }).check()
    await button('Preview push').click()
    await expect(dialog).toContainText('Dry-run requested')
    expect(git('--git-dir=' + remote, 'branch', '--list')).toBe('')
    await button('Confirm push').click()
    await expect(button('Untrack')).toBeVisible()
    expect(git('--git-dir=' + remote, 'branch', '--format=%(refname:short)')).toBe('main')
    await button('Done').click()
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, clone)
    await button('Switch repository').click()
    await button('Clone repository').click()
    await dialog.getByLabel('Repository URL or local path').fill(remote)
    await button('Choose folder').click()
    await button('Clone repository').click()
    await expect(page.locator('.repo-name')).toContainText('Cloned Orbit')
    expect(await readFile(join(clone, 'README.md'), 'utf8')).toContain('# Orbit')
    git('--git-dir=' + remote, 'branch', 'from-server', 'main')
    await button('Remotes').click()
    await dialog.getByLabel('Fetch scope').selectOption('all')
    await button('Fetch').click()
    const branch = dialog.locator('.network-row').filter({ hasText: 'from-server' })
    await branch.getByRole('button', { name: 'Track', exact: true }).click()
    await expect(branch.getByRole('button', { name: 'Untrack' })).toBeVisible()
    await button('Done').click()
    await expect(button('from-server')).toBeVisible()
  })
})
