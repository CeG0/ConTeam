import { imageSize } from 'image-size'
import { t } from '../shared/i18n'

export const PET_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export interface PetImageInfo {
  mime: string
  extension: string
  preserve: boolean
  width: number
  height: number
  animated: boolean
  durationMs: number
}

function invalid(): never {
  throw new Error(t('无法读取该图片，请选择有效的 PNG/JPG/GIF/WebP/APNG'))
}
function gifAnimation(bytes: Buffer): { frames: number; durationMs: number } {
  if (bytes.length < 14) return invalid()
  let offset = 13 + (bytes[10] & 128 ? 3 * (1 << ((bytes[10] & 7) + 1)) : 0),
    frames = 0,
    delayMs = 100,
    durationMs = 0
  const blocks = (): void => {
    while (offset < bytes.length) {
      const length = bytes[offset++]
      if (!length) return
      offset += length
      if (offset > bytes.length) invalid()
    }
    invalid()
  }
  while (offset < bytes.length) {
    const marker = bytes[offset++]
    if (marker === 0x3b) return frames ? { frames, durationMs } : invalid()
    if (marker === 0x21) {
      if (offset >= bytes.length) invalid()
      const label = bytes[offset++]
      if (label === 0xf9) {
        if (offset + 6 > bytes.length || bytes[offset] !== 4 || bytes[offset + 5] !== 0) invalid()
        const delay = bytes.readUInt16LE(offset + 2) * 10
        delayMs = delay > 10 ? delay : 100
      }
      blocks()
      continue
    }
    if (marker !== 0x2c || offset + 9 >= bytes.length) invalid()
    const width = bytes.readUInt16LE(offset + 4),
      height = bytes.readUInt16LE(offset + 6),
      packed = bytes[offset + 8]
    if (
      !width ||
      !height ||
      bytes.readUInt16LE(offset) + width > bytes.readUInt16LE(6) ||
      bytes.readUInt16LE(offset + 2) + height > bytes.readUInt16LE(8)
    )
      invalid()
    offset += 9 + (packed & 128 ? 3 * (1 << ((packed & 7) + 1)) : 0)
    if (offset >= bytes.length || bytes[offset] < 2 || bytes[offset] > 8) invalid()
    offset += 1
    blocks()
    frames += 1
    durationMs += delayMs
    delayMs = 100
  }
  return invalid()
}

/** Inspect container structure and dimensions; original animated bytes are never re-encoded. */
export function inspectPetImage(bytes: Buffer): PetImageInfo {
  if (!bytes.length || bytes.length > PET_IMAGE_MAX_BYTES) throw new Error(t('图片不能超过 10MB'))
  let mime = '',
    extension = '',
    animated = false,
    preserve = false,
    durationMs = 0
  if (
    bytes.subarray(0, 6).toString('ascii') === 'GIF87a' ||
    bytes.subarray(0, 6).toString('ascii') === 'GIF89a'
  ) {
    mime = 'image/gif'
    extension = 'gif'
    preserve = true
    const animation = gifAnimation(bytes)
    animated = animation.frames > 1
    durationMs = animation.durationMs
  } else if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    mime = 'image/png'
    extension = 'png'
    let offset = 8,
      ended = false,
      data = false
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset),
        type = bytes.toString('ascii', offset + 4, offset + 8)
      if (offset + length + 12 > bytes.length) invalid()
      if (offset === 8 && (type !== 'IHDR' || length !== 13)) invalid()
      if (type === 'acTL') {
        if (length !== 8 || !bytes.readUInt32BE(offset + 8)) invalid()
        animated = true
      }
      if (type === 'fcTL') {
        if (length !== 26) invalid()
        const numerator = bytes.readUInt16BE(offset + 28)
        const denominator = bytes.readUInt16BE(offset + 30) || 100
        const delay = (1000 * numerator) / denominator
        durationMs += delay > 10 ? delay : 100
      }
      if (type === 'IDAT') data = true
      offset += length + 12
      if (type === 'IEND') {
        ended = true
        break
      }
    }
    if (!ended || !data) invalid()
    preserve = animated
  } else if (
    bytes.length >= 20 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    mime = 'image/webp'
    extension = 'webp'
    preserve = true
    if (bytes.readUInt32LE(4) + 8 !== bytes.length) invalid()
    let offset = 12,
      image = false
    while (offset + 8 <= bytes.length) {
      const kind = bytes.toString('ascii', offset, offset + 4),
        length = bytes.readUInt32LE(offset + 4)
      if (offset + 8 + length > bytes.length) invalid()
      if (kind === 'ANMF') {
        if (length < 16) invalid()
        const delay = bytes.readUIntLE(offset + 20, 3)
        durationMs += delay > 10 ? delay : 100
        animated = true
        image = true
      }
      if (kind === 'VP8 ' || kind === 'VP8L') image = true
      offset += 8 + length + (length % 2)
    }
    if (offset !== bytes.length || !image) invalid()
  } else if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    mime = 'image/jpeg'
    extension = 'jpg'
  } else invalid()
  let dimensions: ReturnType<typeof imageSize>
  try {
    dimensions = imageSize(bytes)
  } catch {
    return invalid()
  }
  const { width, height } = dimensions
  if (!width || !height || width * height > 64 * 1024 * 1024)
    throw new Error(t('图片尺寸过大，请先缩小图片'))
  if (preserve && (width > 2048 || height > 2048))
    throw new Error(t('GIF/WebP/APNG 的宽和高不能超过 2048 像素'))
  return { mime, extension, preserve, width, height, animated, durationMs: animated ? Math.min(2_147_483_647, Math.ceil(durationMs)) : 0 }
}

export function petImageDataUrl(bytes: Buffer): string {
  const info = inspectPetImage(bytes)
  return `data:${info.mime};base64,${bytes.toString('base64')}`
}
