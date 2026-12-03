import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const env = {
  ...process.env,
  ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_BUILDER_BINARIES_MIRROR:
    'https://npmmirror.com/mirrors/electron-builder-binaries/',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false'
}

const bin = join(
  process.cwd(),
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder'
)

console.log('Packaging ConTeam (Windows portable)…')
const result = spawnSync(bin, ['--win', 'portable'], {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32'
})

if (result.error) {
  console.error(result.error)
  process.exit(1)
}
process.exit(result.status ?? 1)
