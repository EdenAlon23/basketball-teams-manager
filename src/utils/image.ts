/**
 * Downscale an uploaded photo to a small square JPEG data URL.
 * Why: browser storage is ~5 MB per site; a raw phone photo is 3–8 MB, a 256px JPEG is ~15 KB.
 */
export async function photoToDataUrl(file: File, size = 256, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('not-an-image')
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const sx = (bitmap.width - side) / 2
  const sy = (bitmap.height - side) / 2
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no-canvas')
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', quality)
}
