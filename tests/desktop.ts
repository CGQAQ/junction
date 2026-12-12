import { expect, _electron as electron, type ElectronApplication, type Page, type TestInfo } from '@playwright/test'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export async function inDesktop(info: TestInfo, run: (page: Page, app: ElectronApplication, profile: string) => Promise<void>) {
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'junction-ui-')))
  const executablePath = process.env.JUNCTION_TEST_EXECUTABLE
  const app = await electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: {
      ...process.env,
      JJ_USER: 'App Tester',
      JJ_EMAIL: 'tester@example.org',
      // Keep the machine and account running the tests out of public screenshots.
      JJ_OP_USERNAME: 'maya',
      JJ_OP_HOSTNAME: 'orbit.example',
      JJ_CONFIG: join(profile, 'no-user-config.toml'),
      XDG_CONFIG_HOME: join(profile, 'config'),
      GIT_CONFIG_GLOBAL: join(profile, 'no-git-config'),
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
  const page = await app.firstWindow()
  const errors: Error[] = []
  page.on('pageerror', e => errors.push(e))
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
  try {
    expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(profile)
    expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(!!executablePath)
    // A fresh profile builds the sample history with more than 30 jj calls.
    // Wait for that first launch separately from ordinary UI interactions.
    await expect(page.getByText('orbit-web', { exact: true })).toBeVisible({
      timeout: process.env.CI ? 90_000 : 30_000,
    })
    await run(page, app, profile)
    expect(errors).toEqual([])
  } catch (err) {
    console.error(errors, await page.locator('body').innerText())
    await page.screenshot({ path: info.outputPath('failure.png') })
    throw err
  } finally {
    await app.close()
    await rm(profile, { recursive: true, force: true })
  }
}
