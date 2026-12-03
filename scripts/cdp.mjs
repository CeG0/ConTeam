import { writeFile } from 'node:fs/promises'

const host = process.env.CDP_HOST || '127.0.0.1:9222'
const expression = process.argv[2] || 'document.title'
const screenshotPath = process.argv[3] || ''

const targets = await (await fetch(`http://${host}/json`)).json()
const match = process.env.CDP_MATCH || '#main'
const target =
  targets.find((item) => item.type === 'page' && item.url.includes(match)) ||
  targets.find((item) => item.type === 'page')
if (!target) {
  console.error('No page target found')
  process.exit(1)
}

const socket = new WebSocket(target.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map()

function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const entry = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(message.error.message))
    else entry.resolve(message.result)
  }
})

try {
  await call('Runtime.enable')
  if (process.env.CDP_CLICK) {
    const [x, y] = process.env.CDP_CLICK.split(',').map(Number)
    await call('Page.bringToFront').catch(() => undefined)
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await new Promise((resolve) => setTimeout(resolve, 120))
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1
    })
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.CDP_CLICK_WAIT || 900)))
  }
  const result = await call('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true
  })
  if (result.exceptionDetails) {
    console.error(JSON.stringify(result.exceptionDetails, null, 2))
    process.exitCode = 1
  } else {
    console.log(JSON.stringify(result.result?.value ?? result.result ?? null, null, 2))
  }
  if (screenshotPath) {
    await call('Page.enable')
    if (process.env.CDP_TRANSPARENT) {
      await call('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 }
      })
    }
    const shot = await call('Page.captureScreenshot', { format: 'png' })
    await writeFile(screenshotPath, Buffer.from(shot.data, 'base64'))
    console.log(`screenshot: ${screenshotPath}`)
  }
} finally {
  socket.close()
}
