import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { APP_VERSION, BUILD_REVISION } from '../src/shared/version.mjs'

const env = {
  ...process.env,
  ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_BUILDER_BINARIES_MIRROR:
    'https://npmmirror.com/mirrors/electron-builder-binaries/',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false'
}
if (BUILD_REVISION) env.BUILD_NUMBER = BUILD_REVISION

const bin = join(
  process.cwd(),
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder'
)

console.log('Packaging ConTeam (Windows portable)…')
const args = ['--win', 'portable', `--config.buildVersion=${APP_VERSION}`]
const result = spawnSync(bin, args, {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32'
})

if (result.error) {
  console.error(result.error)
  process.exit(1)
}
process.exit(result.status ?? 1)
