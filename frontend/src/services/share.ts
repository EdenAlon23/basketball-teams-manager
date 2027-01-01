// Night summary as shareable text (WhatsApp-friendly) and as a 1080x1350 image card drawn on canvas.
// Canvas instead of an HTML-to-image library: no dependency, and the output is identical on every phone.

import { signed } from '../utils/format'

export interface SummaryData {
  title: string
  date: string
  location: string
  format: string
  winner: { name: string; record: string } | null
  mvp: { name: string; line: string } | null
  standings: { name: string; wins: number; losses: number; diff: number }[]
  leaders: { label: string; name: string; value: string }[]
  results: string[]
}

export function summaryText(s: SummaryData): string {
  const lines = [
    `🏀 ${s.title} · ${s.date}${s.location ? ` · ${s.location}` : ''}`,
    `${s.format}`,
    '',
    s.winner ? `🏆 הקבוצה המנצחת: ${s.winner.name} (${s.winner.record})` : '',
    s.mvp ? `⭐ MVP: ${s.mvp.name} · ${s.mvp.line}` : '',
    '',
    'טבלה:',
    ...s.standings.map((r, i) => `${i + 1}. ${r.name} ${r.wins}-${r.losses} (${signed(r.diff)})`),
    '',
    'מובילים:',
    ...s.leaders.map((l) => `• ${l.label}: ${l.name} (${l.value})`),
    '',
    'תוצאות:',
    ...s.results.map((r) => `• ${r}`),
  ]
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
}

function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#ff6a13'
}

export async function summaryImage(s: SummaryData): Promise<Blob> {
  const W = 1080
  const H = 1350
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('no-canvas')
  await document.fonts.ready

  const bg = css('--color-bg')
  const ball = css('--color-ball')
  const ink = css('--color-ink')
  const muted = css('--color-muted')
  const led = css('--color-led')
  const wood = css('--color-wood')
  const panel = css('--color-panel')
  const font = (w: number, px: number): string => `${w} ${px}px "Rubik Variable", system-ui, sans-serif`

  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, 0, 50, W / 2, 0, 900)
  glow.addColorStop(0, 'rgba(255,106,19,0.35)')
  glow.addColorStop(1, 'rgba(255,106,19,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  // court arc
  ctx.strokeStyle = wood
  ctx.globalAlpha = 0.25
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(W / 2, H + 200, 640, Math.PI, 2 * Math.PI)
  ctx.stroke()
  ctx.globalAlpha = 1

  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.fillStyle = ball
  ctx.font = font(800, 40)
  ctx.fillText('פיקאפ כדורסל', W / 2, 90)
  ctx.fillStyle = ink
  ctx.font = font(900, 72)
  ctx.fillText(s.title, W / 2, 180, W - 120)
  ctx.fillStyle = muted
  ctx.font = font(400, 34)
  ctx.fillText(`${s.date}${s.location ? ` · ${s.location}` : ''} · ${s.format}`, W / 2, 235, W - 120)

  let y = 300
  const card = (h: number): void => {
    ctx.fillStyle = panel
    ctx.beginPath()
    ctx.roundRect(60, y, W - 120, h, 28)
    ctx.fill()
  }

  if (s.winner) {
    card(170)
    ctx.fillStyle = led
    ctx.font = font(700, 32)
    ctx.fillText('הקבוצה המנצחת', W / 2, y + 55)
    ctx.fillStyle = ink
    ctx.font = font(900, 64)
    ctx.fillText(`${s.winner.name}  ${s.winner.record}`, W / 2, y + 130, W - 180)
    y += 200
  }
  if (s.mvp) {
    card(170)
    ctx.fillStyle = led
    ctx.font = font(700, 32)
    ctx.fillText('MVP של המפגש', W / 2, y + 55)
    ctx.fillStyle = ball
    ctx.font = font(900, 60)
    ctx.fillText(s.mvp.name, W / 2, y + 115, W - 180)
    ctx.fillStyle = muted
    ctx.font = font(400, 30)
    ctx.fillText(s.mvp.line, W / 2, y + 152, W - 180)
    y += 200
  }

  ctx.textAlign = 'right'
  ctx.fillStyle = ink
  ctx.font = font(800, 38)
  ctx.fillText('טבלה', W - 80, y + 40)
  y += 60
  for (const [i, r] of s.standings.slice(0, 5).entries()) {
    ctx.fillStyle = i === 0 ? ball : ink
    ctx.font = font(i === 0 ? 800 : 500, 36)
    ctx.textAlign = 'right'
    ctx.fillText(`${i + 1}. ${r.name}`, W - 80, y + 40)
    ctx.textAlign = 'left'
    ctx.fillText(`${r.wins}-${r.losses}  (${signed(r.diff)})`, 80, y + 40)
    y += 56
  }

  y += 20
  ctx.textAlign = 'right'
  ctx.fillStyle = ink
  ctx.font = font(800, 38)
  ctx.fillText('מובילים', W - 80, y + 40)
  y += 60
  for (const l of s.leaders.slice(0, 4)) {
    ctx.textAlign = 'right'
    ctx.fillStyle = muted
    ctx.font = font(400, 34)
    ctx.fillText(l.label, W - 80, y + 40)
    ctx.fillStyle = ink
    ctx.font = font(700, 34)
    ctx.textAlign = 'left'
    ctx.fillText(`${l.name} · ${l.value}`, 80, y + 40)
    y += 52
  }

  ctx.textAlign = 'center'
  ctx.fillStyle = muted
  ctx.font = font(400, 26)
  ctx.fillText('נוצר עם פיקאפ כדורסל', W / 2, H - 40)

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/png'))
}

/** Web Share with the image where supported (phones); otherwise download the PNG. */
export async function shareImage(blob: Blob, fileName: string, text: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], fileName, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return 'shared'
    } catch {
      /* user cancelled or blocked: fall through to download */
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'downloaded'
}

export async function shareText(text: string): Promise<'shared' | 'copied' | 'failed'> {
  if (navigator.share) {
    try {
      await navigator.share({ text })
      return 'shared'
    } catch {
      /* fall through */
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}
