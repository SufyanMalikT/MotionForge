import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const isHeadlessLinux =
  process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY

function getBinPath(packageName) {
  const pkgDir = resolve(process.cwd(), 'node_modules', packageName)
  const pkg = JSON.parse(readFileSync(resolve(pkgDir, 'package.json'), 'utf-8'))
  const binEntry = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.[packageName]
  if (!binEntry) {
    throw new Error(`Could not resolve CLI entry for ${packageName}`)
  }
  return resolve(pkgDir, binEntry)
}

const [cliPath, args] = isHeadlessLinux
  ? [getBinPath('vite'), ['--host', '0.0.0.0', '--port', '3000']]
  : [getBinPath('electron-vite'), ['dev']]

const child = spawn(process.execPath, [cliPath, ...args], {
  stdio: 'inherit',
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal)
    }
  })
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
  } else {
    process.exit(code ?? 0)
  }
})
