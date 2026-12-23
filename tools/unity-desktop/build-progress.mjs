// Live progress bar helper for tools/unity-desktop/build-windows.mjs.
// Renders a single-line updating bar on interactive TTYs and throttled
// status lines on non-TTY streams (CI, pipes, agent logs).
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m${String(s).padStart(2, '0')}s`
  if (m > 0) return `${m}m${String(s).padStart(2, '0')}s`
  return `${s}s`
}

export function renderBar(pct, width = 20) {
  const clamped = Math.max(0, Math.min(100, pct))
  const filled = Math.round((clamped / 100) * width)
  return `[${'█'.repeat(filled)}${'░'.repeat(width - filled)}]`
}

export function createBuildProgress({ totalSteps = 5, isTTY = Boolean(process.stdout.isTTY), stream = process.stdout } = {}) {
  const startMs = Date.now()
  let step = 0
  let label = 'Starting'
  let detail = ''
  let pct = 0
  let lastNonTtyKey = ''
  let lastNonTtyMs = 0
  let lastNonTtyPct = -1
  let active = true

  function formatLine() {
    const elapsed = formatDuration(Date.now() - startMs)
    const pctText = `${String(Math.round(pct)).padStart(3, ' ')}%`
    const prefix = step > 0 ? `[${step}/${totalSteps}] ` : ''
    const suffix = detail ? ` — ${detail}` : ''
    return `${renderBar(pct)} ${pctText}  ${prefix}${label}${suffix}  (${elapsed})`
  }

  function writeTTY() {
    const line = formatLine()
    const cols = typeof stream.columns === 'number' && stream.columns > 20 ? stream.columns - 1 : 0
    const clipped = cols > 0 && line.length > cols ? `${line.slice(0, cols - 1)}…` : line
    stream.write(`\r\x1b[K${clipped}`)
  }

  function emit(forceLog = false) {
    if (!active) return
    if (isTTY) {
      writeTTY()
      return
    }
    const now = Date.now()
    const key = `${step}|${label}|${detail}`
    const pctJump = Math.abs(pct - lastNonTtyPct) >= 10
    const heartbeat = now - lastNonTtyMs >= 30_000
    if (forceLog || (key !== lastNonTtyKey && (pctJump || heartbeat || detail === '' || !lastNonTtyKey))) {
      stream.write(`[unity-win] ${formatLine()}\n`)
      lastNonTtyKey = key
      lastNonTtyMs = now
      lastNonTtyPct = pct
    }
  }

  // Keep the elapsed timer ticking on interactive TTYs even when logs are quiet.
  const timer = isTTY ? setInterval(() => { if (active) writeTTY() }, 1000) : null
  timer?.unref?.()

  return {
    /**
     * Advance to a numbered stage with an overall percentage range [rangeStart, rangeEnd].
     */
    setStage(nextStep, nextLabel, overallPct, nextDetail = '') {
      step = nextStep
      label = nextLabel
      pct = Math.max(0, Math.min(100, overallPct))
      detail = nextDetail
      emit(true)
    },
    update(overallPct, nextDetail, forceLog = false) {
      pct = Math.max(pct, Math.min(100, overallPct))
      if (nextDetail !== undefined) detail = nextDetail
      emit(forceLog)
    },
    /** Print a permanent log line without corrupting the active TTY bar. */
    log(text) {
      if (isTTY && active) stream.write('\r\x1b[K')
      stream.write(text.endsWith('\n') ? text : `${text}\n`)
      if (isTTY && active) writeTTY()
    },
    finish(summary) {
      if (!active) return
      pct = 100
      active = false
      if (timer) clearInterval(timer)
      const elapsed = formatDuration(Date.now() - startMs)
      if (isTTY) {
        stream.write(`\r\x1b[K${renderBar(100)} 100%  ${summary}  (${elapsed})\n`)
      } else {
        stream.write(`[unity-win] ${renderBar(100)} 100%  ${summary}  (${elapsed})\n`)
      }
    },
    stop() {
      if (!active) return
      active = false
      if (timer) clearInterval(timer)
      if (isTTY) stream.write('\r\x1b[K\n')
    },
  }
}

/**
 * Incrementally parses Unity's build log file and reports sub-phase progress.
 */
export function createUnityLogTailer(logPath, onUpdate, { pollMs = 500 } = {}) {
  let offset = 0
  let carry = ''
  let currentShader = ''
  let shadersSeen = 0
  let lastPhase = ''
  let stopped = false

  function handleLine(raw) {
    const line = raw.trim()
    if (!line) return

    let match = line.match(/^Compiling shader "([^"]+)"/)
    if (match) {
      currentShader = match[1]
      shadersSeen += 1
      const frac = 0.35 + Math.min(0.45, (shadersSeen / 120) * 0.45)
      onUpdate({ phase: 'shader', shader: currentShader, fraction: frac, detail: `shader: ${currentShader}` })
      return
    }

    match = line.match(/^\[(\d+)s\]\s+(\d+)\s*\/\s*(\d+)\s+variants ready/)
    if (match) {
      const done = Number(match[2])
      const total = Number(match[3])
      const ratio = total > 0 ? done / total : 0
      const shaderLabel = currentShader ? `${currentShader} ` : ''
      const frac = 0.40 + ratio * 0.45
      onUpdate({
        phase: 'variants',
        shader: currentShader,
        done,
        total,
        fraction: frac,
        detail: `${shaderLabel}(${done}/${total} variants)`,
      })
      return
    }

    if (line === '***Player size statistics***') {
      lastPhase = 'size-stats'
      onUpdate({ phase: 'size-stats', fraction: 0.88, detail: 'packing player data' })
      return
    }

    if (line === 'SpriteAtlasDatabase::Cleanup') {
      lastPhase = 'cleanup'
      onUpdate({ phase: 'cleanup', fraction: 0.93, detail: 'writing player output' })
      return
    }

    if (lastPhase === '' && /^Starting:\s+.*bee_backend|^\[ScriptCompilation\]|Compiling scripts/i.test(line)) {
      lastPhase = 'scripts'
      onUpdate({ phase: 'scripts', fraction: 0.12, detail: 'compiling scripts' })
      return
    }

    if ((lastPhase === '' || lastPhase === 'scripts') && /^Asset Pipeline Refresh|^Updating Assets|Refreshing AssetDatabase/i.test(line)) {
      lastPhase = 'assets'
      onUpdate({ phase: 'assets', fraction: 0.22, detail: 'refreshing assets' })
      return
    }

    if (line.startsWith('Building Player') || line.includes('Opening scene')) {
      if (lastPhase !== 'shader' && lastPhase !== 'size-stats' && lastPhase !== 'cleanup') {
        lastPhase = 'scene'
        onUpdate({ phase: 'scene', fraction: 0.30, detail: 'building scene' })
      }
    }
  }

  function readNew() {
    if (stopped || !existsSync(logPath)) return
    let size
    try {
      size = statSync(logPath).size
    } catch {
      return
    }
    if (size <= offset) return
    const toRead = Math.min(size - offset, 256 * 1024)
    const buf = Buffer.allocUnsafe(toRead)
    let fd
    try {
      fd = openSync(logPath, 'r')
      const bytesRead = readSync(fd, buf, 0, toRead, offset)
      if (bytesRead <= 0) return
      offset += bytesRead
      const chunk = carry + buf.toString('utf8', 0, bytesRead)
      const lines = chunk.split(/\r?\n/)
      carry = lines.pop() ?? ''
      for (const line of lines) handleLine(line)
    } catch {
      // Log may be briefly rotated or locked; retry on next tick.
    } finally {
      if (fd !== undefined) {
        try { closeSync(fd) } catch {}
      }
    }
  }

  const timer = setInterval(readNew, pollMs)
  timer?.unref?.()

  return {
    readNew,
    close() {
      stopped = true
      clearInterval(timer)
      readNew()
    },
  }
}
