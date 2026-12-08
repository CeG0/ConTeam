import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'

const OUT = resolve(import.meta.dirname, '..', 'resources', 'pet-samples')
mkdirSync(OUT, { recursive: true })

const N = 256
const S = 4
const W = N * S

const C = {
  body: [124, 166, 255, 255],
  bodyDark: [92, 132, 232, 255],
  eye: [32, 41, 60, 255],
  white: [255, 255, 255, 255],
  blush: [255, 154, 178, 170],
  mouth: [60, 42, 58, 255],
  tongue: [222, 92, 116, 255],
  spark: [255, 205, 105, 255]
}

const FILES = {
  horizontal: 'edge-horizontal-11111111-1111-4111-8111-111111111111.png',
  vertical: 'edge-vertical-22222222-2222-4222-8222-222222222222.png',
  idle: 'motion-33333333-3333-4333-8333-333333333333.png',
  drag: 'motion-44444444-4444-4444-8444-444444444444.png',
  click: 'motion-55555555-5555-4555-8555-555555555555.png'
}

function canvas() {
  return new Float32Array(W * W * 4)
}

function put(c, x, y, color) {
  if (x < 0 || y < 0 || x >= W || y >= W) return
  const i = (y * W + x) * 4
  const a = color[3] / 255
  const da = c[i + 3] / 255
  const oa = a + da * (1 - a)
  if (oa <= 0) return
  for (let k = 0; k < 3; k++) {
    c[i + k] = (color[k] * a + c[i + k] * da * (1 - a)) / oa
  }
  c[i + 3] = oa * 255
}

function ellipse(c, cx, cy, rx, ry, color) {
  const CX = cx * S
  const CY = cy * S
  const RX = Math.max(1, rx * S)
  const RY = Math.max(1, ry * S)
  const x0 = Math.max(0, Math.floor(CX - RX))
  const x1 = Math.min(W - 1, Math.ceil(CX + RX))
  const y0 = Math.max(0, Math.floor(CY - RY))
  const y1 = Math.min(W - 1, Math.ceil(CY + RY))
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x + 0.5 - CX) / RX
      const ny = (y + 0.5 - CY) / RY
      if (nx * nx + ny * ny <= 1) put(c, x, y, color)
    }
  }
}

function circle(c, cx, cy, r, color) {
  ellipse(c, cx, cy, r, r, color)
}

function diamond(c, cx, cy, r, color) {
  const CX = cx * S
  const CY = cy * S
  const R = r * S
  for (let y = Math.floor(CY - R); y <= Math.ceil(CY + R); y++) {
    for (let x = Math.floor(CX - R); x <= Math.ceil(CX + R); x++) {
      if (Math.abs(x + 0.5 - CX) + Math.abs(y + 0.5 - CY) <= R) put(c, x, y, color)
    }
  }
}

function arc(c, cx, cy, r, thickness, from, to, color) {
  const steps = Math.ceil((to - from) * r * S * 2)
  for (let i = 0; i <= steps; i++) {
    const angle = from + ((to - from) * i) / steps
    const x = cx + Math.cos(angle) * r
    const y = cy + Math.sin(angle) * r
    for (let t = -thickness / 2; t <= thickness / 2; t += 0.5) {
      circle(c, x + Math.cos(angle) * t, y + Math.sin(angle) * t, 0.9, color)
    }
  }
}

function drawBody(c, cx, cy, rx, ry) {
  ellipse(c, cx, cy + 8, rx + 6, ry + 6, [60, 90, 160, 55])
  circle(c, cx - rx * 0.62, cy - ry * 0.72, rx * 0.24, C.bodyDark)
  circle(c, cx + rx * 0.62, cy - ry * 0.72, rx * 0.24, C.bodyDark)
  ellipse(c, cx, cy, rx, ry, C.bodyDark)
  ellipse(c, cx, cy - 4, Math.max(1, rx - 7), Math.max(1, ry - 9), C.body)
  ellipse(c, cx - rx * 0.34, cy - ry * 0.34, rx * 0.3, ry * 0.18, [255, 255, 255, 60])
}

function drawEye(c, x, y, rx = 10, ry = 13) {
  ellipse(c, x, y, rx, ry, C.eye)
  circle(c, x - rx * 0.3, y - ry * 0.35, Math.max(2, rx * 0.28), C.white)
}

function drawBlush(c, x, y) {
  ellipse(c, x, y, 16, 9, C.blush)
}

function drawHorizontalEdge() {
  const c = canvas()
  drawBody(c, 150, 150, 138, 124)
  drawEye(c, 196, 122, 9, 12)
  drawEye(c, 236, 122, 9, 12)
  drawBlush(c, 174, 162)
  drawBlush(c, 234, 162)
  ellipse(c, 218, 152, 14, 9, C.mouth)
  circle(c, 214, 216, 22, C.bodyDark)
  circle(c, 214, 212, 17, C.body)
  for (const x of [202, 214, 226]) circle(c, x, 202, 6, C.body)
  return c
}

function drawVerticalEdge() {
  const c = canvas()
  drawBody(c, 128, 140, 126, 136)
  drawEye(c, 98, 200, 10, 13)
  drawEye(c, 158, 200, 10, 13)
  drawBlush(c, 72, 222)
  drawBlush(c, 184, 222)
  ellipse(c, 128, 232, 15, 9, C.mouth)
  for (const x of [110, 128, 146]) circle(c, x, 244, 6, C.bodyDark)
  return c
}

function drawFront(kind) {
  const c = canvas()
  const drag = kind === 'drag'
  drawBody(c, 128, drag ? 152 : 140, drag ? 122 : 105, drag ? 76 : 100)
  if (kind === 'click') {
    arc(c, 94, 124, 15, 4.2, Math.PI * 1.15, Math.PI * 1.85, C.eye)
    arc(c, 162, 124, 15, 4.2, Math.PI * 1.15, Math.PI * 1.85, C.eye)
    ellipse(c, 128, 158, 18, 22, C.mouth)
    ellipse(c, 128, 168, 11, 9, C.tongue)
    diamond(c, 48, 58, 11, C.spark)
    diamond(c, 206, 70, 8, C.spark)
    diamond(c, 62, 208, 7, C.spark)
  } else {
    drawEye(c, 94, 122, drag ? 13 : 10, drag ? 15 : 13)
    drawEye(c, 162, 122, drag ? 13 : 10, drag ? 15 : 13)
    if (drag) {
      ellipse(c, 128, 164, 9, 11, C.mouth)
    } else {
      arc(c, 128, 152, 19, 4, Math.PI * 0.18, Math.PI * 0.82, C.mouth)
    }
  }
  drawBlush(c, 62, 154)
  drawBlush(c, 194, 154)
  return c
}

function save(name, c) {
  const png = new PNG({ width: N, height: N })
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let dy = 0; dy < S; dy++) {
        for (let dx = 0; dx < S; dx++) {
          const sx = x * S + dx
          const sy = y * S + dy
          const i = (sy * W + sx) * 4
          const sa = c[i + 3] / 255
          r += c[i] * sa
          g += c[i + 1] * sa
          b += c[i + 2] * sa
          a += sa
        }
      }
      const count = S * S
      const alpha = a / count
      const o = (y * N + x) * 4
      if (alpha > 0) {
        png.data[o] = Math.round(r / a)
        png.data[o + 1] = Math.round(g / a)
        png.data[o + 2] = Math.round(b / a)
      }
      png.data[o + 3] = Math.round(alpha * 255)
    }
  }
  writeFileSync(join(OUT, name), PNG.sync.write(png))
  console.log('wrote', name)
}

save(FILES.horizontal, drawHorizontalEdge())
save(FILES.vertical, drawVerticalEdge())
save(FILES.idle, drawFront('idle'))
save(FILES.drag, drawFront('drag'))
save(FILES.click, drawFront('click'))
