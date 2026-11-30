// Reusable VHS / old digital camera canvas post-processor for both webcam meets and CCTV clue tapes.

export interface VhsOptions {
  /** 0..1: 0 = normal degraded VHS, 1 = full static snow / signal loss */
  glitch?: number
  /** Optional timestamp / label rendered into the frame */
  stamp?: string
}

const NOISE_W = 128
const NOISE_H = 96
const noiseCanvas = document.createElement('canvas')
noiseCanvas.width = NOISE_W
noiseCanvas.height = NOISE_H
const noiseCtx = noiseCanvas.getContext('2d')!
const noiseImg = noiseCtx.createImageData(NOISE_W, NOISE_H)

function refreshNoise(intensity: number) {
  const d = noiseImg.data
  const alpha = Math.round(intensity * 210)
  for (let i = 0; i < d.length; i += 4) {
    const v = (Math.random() * 255) | 0
    d[i] = v
    d[i + 1] = v
    d[i + 2] = v
    d[i + 3] = alpha
  }
  noiseCtx.putImageData(noiseImg, 0, 0)
}

/**
 * Draws a video or canvas source onto `ctx` with old VHS / early-2000s digital camera artifacts:
 * doomed saturation, washed-out contrast, scanlines, horizontal tracking tear, and static snow.
 */
export function drawVhsFrame(ctx: CanvasRenderingContext2D, source: CanvasImageSource | null, opts: VhsOptions = {}) {
  const { width: w, height: h } = ctx.canvas
  const glitch = Math.max(0, Math.min(1, opts.glitch ?? 0))

  ctx.save()
  ctx.fillStyle = '#090a0d'
  ctx.fillRect(0, 0, w, h)

  if (source && glitch < 0.95) {
    // Kill vibrancy & saturation; shift toward muddy, slightly inaccurate digital-cam colors
    ctx.filter = 'saturate(0.28) contrast(1.14) brightness(0.92) sepia(0.18) hue-rotate(-6deg)'
    const jitterX = glitch > 0.1 ? (Math.random() - 0.5) * 14 * glitch : Math.random() < 0.04 ? (Math.random() - 0.5) * 4 : 0
    const jitterY = glitch > 0.2 ? (Math.random() - 0.5) * 6 * glitch : 0
    ctx.drawImage(source, jitterX, jitterY, w, h)
    ctx.filter = 'none'

    // Subtle horizontal tracking tear bands
    const tears = glitch > 0.1 ? 6 : Math.random() < 0.18 ? 1 : 0
    for (let i = 0; i < tears; i++) {
      const sy = Math.random() * (h - 10)
      const sh = 3 + Math.random() * (glitch > 0.1 ? 14 : 5)
      const dx = (Math.random() - 0.5) * (glitch > 0.1 ? 26 : 8)
      ctx.drawImage(ctx.canvas, 0, sy, w, sh, dx, sy, w, sh)
    }

    // Slight green/magenta color-bleed wash
    ctx.fillStyle = 'rgba(110, 130, 115, 0.08)'
    ctx.fillRect(0, 0, w, h)
  }

  // Scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)'
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1)

  // Rolling tracking bar
  const barY = ((performance.now() * 0.04) % (h + 24)) - 12
  ctx.fillStyle = `rgba(255, 255, 255, ${0.04 + glitch * 0.14})`
  ctx.fillRect(0, barY, w, 6 + glitch * 10)

  // Sensor / tape grain + static burst during corrupted skips
  refreshNoise(0.12 + glitch * 0.85)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(noiseCanvas, 0, 0, w, h)
  ctx.imageSmoothingEnabled = true

  // Vignette
  const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.72)
  grad.addColorStop(0, 'rgba(0,0,0,0)')
  grad.addColorStop(1, 'rgba(0,0,0,0.48)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  if (opts.stamp) {
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace'
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
    ctx.fillRect(6, h - 19, ctx.measureText(opts.stamp).width + 8, 14)
    ctx.fillStyle = '#dcdad2'
    ctx.fillText(opts.stamp, 10, h - 9)
  }

  ctx.restore()
}

export function formatTimecode(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0')
  const s = String(totalSec % 60).padStart(2, '0')
  const f = String(Math.floor((ms % 1000) / 33)).padStart(2, '0')
  return `00:${m}:${s}:${f}`
}
