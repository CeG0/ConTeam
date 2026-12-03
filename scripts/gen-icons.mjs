import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pngToIco from 'png-to-ico'

const ROOT = process.cwd()

function clamp01(value) {
  return Math.max(0, Math.min(1, value))
}

function smooth(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

function roundRectSdf(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius)
  const dy = Math.abs(y - cy) - (halfH - radius)
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0))
  const inside = Math.min(Math.max(dx, dy), 0)
  return outside + inside - radius
}

function drawIcon(size) {
  const png = new PNG({ width: size, height: size })
  const cx = 0.5
  const cy = 0.5
  const half = 0.465
  const corner = 0.23
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size
      const ny = (y + 0.5) / size
      const sdf = roundRectSdf(nx, ny, cx, cy, half, half, corner)
      const alpha = smooth(0, 1.6 / size, -sdf)
      const index = (y * size + x) * 4
      if (alpha <= 0) {
        png.data[index + 3] = 0
        continue
      }
      // diagonal gradient background
      const t = clamp01((nx * 0.55 + ny * 0.75 - 0.15) / 0.9)
      let r = Math.round(108 + (124 - 108) * t + (90 - 108) * t * 0.3)
      let g = Math.round(140 + (92 - 140) * t)
      let b = Math.round(250 - (250 - 255) * t)
      // subtle top-left highlight
      const glow = Math.max(0, 1 - Math.hypot(nx - 0.28, ny - 0.22) / 0.6) * 0.16
      r = Math.min(255, r + glow * 120)
      g = Math.min(255, g + glow * 120)
      b = Math.min(255, b + glow * 120)

      // C ring
      const dx = nx - cx
      const dy = ny - cy
      const dist = Math.hypot(dx, dy)
      const ringOuter = 0.285
      const ringInner = 0.185
      const angle = Math.atan2(dy, dx)
      const gap = Math.abs(angle) < 0.52
      const ringAlpha = smooth(0.006, 0.0, Math.abs(dist - (ringOuter + ringInner) / 2) - (ringOuter - ringInner) / 2)
      const dotDist = Math.hypot(nx - 0.79, ny - 0.5)
      const dotAlpha = smooth(0.045, 0.02, dotDist)
      const markAlpha = Math.max(gap ? 0 : ringAlpha, dotAlpha)

      if (markAlpha > 0) {
        const a = markAlpha * alpha
        r = Math.round(r * (1 - a) + 255 * a)
        g = Math.round(g * (1 - a) + 255 * a)
        b = Math.round(b * (1 - a) + 255 * a)
      }

      png.data[index] = r
      png.data[index + 1] = g
      png.data[index + 2] = b
      png.data[index + 3] = Math.round(alpha * 255)
    }
  }
  return PNG.sync.write(png)
}

async function main() {
  const buildDir = join(ROOT, 'build')
  const resourcesDir = join(ROOT, 'resources')
  for (const dir of [buildDir, resourcesDir]) {
    if (!existsSync(dir)) await mkdir(dir, { recursive: true })
  }

  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const buffers = sizes.map((size) => drawIcon(size))
  const iconBuffer = await pngToIco(buffers)
  await writeFile(join(buildDir, 'icon.ico'), iconBuffer)

  const png512 = drawIcon(512)
  await writeFile(join(buildDir, 'icon.png'), png512)
  await writeFile(join(resourcesDir, 'app-icon.png'), png512)
  await writeFile(join(resourcesDir, 'tray.png'), drawIcon(32))

  console.log('Generated build/icon.ico, build/icon.png, resources/app-icon.png, resources/tray.png')
  console.log('Sizes:', sizes.join(', '))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
