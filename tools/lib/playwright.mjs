/**
 * Finds `playwright-core` without adding it to package.json: first as a normal dependency, then in the npx cache (which
 * exists on machines that have ever run `npx @playwright/mcp` or `npx playwright`). Used by the dev tools in tools/ only.
 * If neither exists: `npm install --no-save playwright-core`.
 */
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function loadPlaywright() {
  const here = createRequire(import.meta.url);
  try { return here('playwright-core'); } catch { /* not installed locally */ }
  const cache = join(homedir(), '.npm', '_npx');
  if (existsSync(cache)) {
    for (const d of readdirSync(cache)) {
      const p = join(cache, d, 'node_modules', 'playwright-core');
      if (existsSync(join(p, 'package.json'))) return createRequire(join(cache, d, 'node_modules') + '/')('playwright-core');
    }
  }
  throw new Error('playwright-core not found. Run: npm install --no-save playwright-core');
}

/** Launch Chrome with no window (headless) and the real GPU where possible. */
export async function launchHeadless(extraArgs = []) {
  const { chromium } = loadPlaywright();
  const args = ['--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), ...extraArgs];
  try { return await chromium.launch({ channel: 'chrome', headless: true, args }); } catch { /* no system Chrome */ }
  return chromium.launch({ headless: true, args });
}
