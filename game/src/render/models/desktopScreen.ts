import * as THREE from 'three'

export const DESKTOP_SCREEN_COLS = 3
export const DESKTOP_SCREEN_ROWS = 2
export const DESKTOP_SCREEN_TILE_COUNT = DESKTOP_SCREEN_COLS * DESKTOP_SCREEN_ROWS

/**
 * Deterministically picks one of the 6 workstation screen tiles for a desk monitor:
 * 0 = Metro SCADA operations, 1 = 4-channel CCTV grid, 2 = Dispatch timetable & console,
 * 3 = System shutting down (~10%), 4 = Powered off / dark standby (~14%),
 * 5 = Station flow & gate analytics. Dual monitors on the same desk avoid duplicating.
 */
export function pickDeskScreenTile(seed: number, monitorIndex: number): number {
  const h0 = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0
  const pick = (h: number): number => {
    const r = h % 100
    if (r < 14) return 4 // ~14% powered off / dark screen
    if (r < 24) return 3 // ~10% shutting down
    const active = [0, 1, 2, 5]
    return active[r % active.length]
  }
  const t0 = pick(h0)
  if (monitorIndex <= 0) return t0
  const h1 = Math.imul(((seed >>> 0) + Math.imul(monitorIndex, 0x27d4eb2d)) ^ 0xc2b2ae35, 0x165667b1) >>> 0
  let t1 = pick(h1)
  if (t1 === t0) {
    const active = [0, 1, 2, 5]
    t1 = active[(active.indexOf(t0) + 1) % active.length]
  }
  return t1
}

/** Remaps a PlaneGeometry mesh's UVs from [0,1] into one cell of the 3x2 desktopScreen atlas. */
export function applyDesktopScreenTile(mesh: THREE.Mesh, tileIndex: number): THREE.Mesh {
  const idx = ((tileIndex % DESKTOP_SCREEN_TILE_COUNT) + DESKTOP_SCREEN_TILE_COUNT) % DESKTOP_SCREEN_TILE_COUNT
  const col = idx % DESKTOP_SCREEN_COLS
  const row = Math.floor(idx / DESKTOP_SCREEN_COLS)
  const pad = 0.002
  const u0 = col / DESKTOP_SCREEN_COLS + pad
  const u1 = (col + 1) / DESKTOP_SCREEN_COLS - pad
  // Canvas row 0 is at the top of the image -> Three.js CanvasTexture flipY=true maps top to v in [0.5, 1.0].
  const v1 = 1 - row / DESKTOP_SCREEN_ROWS - pad
  const v0 = 1 - (row + 1) / DESKTOP_SCREEN_ROWS + pad
  const uv = mesh.geometry.getAttribute('uv')
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0))
    }
    uv.needsUpdate = true
  }
  return mesh
}

function drawTaskbar(g: CanvasRenderingContext2D, activeIndex: number): void {
  g.fillStyle = '#0a1c30'
  g.fillRect(0, 292, 512, 28)
  g.fillStyle = '#254a6e'
  g.fillRect(0, 292, 512, 1.5)

  // Start button (4-pane glyph).
  g.fillStyle = '#6ad4ff'
  for (const gx of [12, 20]) for (const gy of [299, 307]) g.fillRect(gx, gy, 6, 6)

  // Search box.
  g.fillStyle = '#173554'
  g.fillRect(38, 298, 96, 16)
  g.strokeStyle = '#386894'
  g.lineWidth = 1
  g.strokeRect(38.5, 298.5, 95, 15)
  g.fillStyle = '#8db4d6'
  g.fillRect(46, 305, 42, 2.5)

  // Pinned taskbar apps with active underline indicator.
  const pinned = ['#3bbde7', '#ffd269', '#38e69a', '#eef4fa']
  for (let i = 0; i < pinned.length; i++) {
    const px = 148 + i * 28
    g.fillStyle = pinned[i]
    g.fillRect(px, 299, 14, 12)
    if (i === activeIndex) {
      g.fillStyle = '#7de6ff'
      g.fillRect(px - 2, 316, 18, 2.5)
    }
  }

  // System tray & clock.
  g.fillStyle = '#7ba3c7'
  for (let b = 0; b < 3; b++) g.fillRect(422 + b * 4, 309 - b * 3, 2.5, 4 + b * 3)
  g.fillStyle = '#d4e9fc'
  g.fillRect(450, 300, 44, 4)
  g.fillStyle = '#89aecf'
  g.fillRect(456, 308, 38, 3)
}

/** Tile 0: Metro SCADA / Track Operations desktop. */
function drawScadaTile(g: CanvasRenderingContext2D): void {
  const bg = g.createLinearGradient(0, 0, 512, 290)
  bg.addColorStop(0, '#09233e')
  bg.addColorStop(0.52, '#0b4475')
  bg.addColorStop(1, '#0d68a6')
  g.fillStyle = bg
  g.fillRect(0, 0, 512, 320)

  const glow = g.createRadialGradient(350, 128, 12, 350, 128, 220)
  glow.addColorStop(0, 'rgba(72, 206, 255, 0.38)')
  glow.addColorStop(0.6, 'rgba(18, 138, 214, 0.14)')
  glow.addColorStop(1, 'rgba(7, 36, 66, 0)')
  g.fillStyle = glow
  g.fillRect(0, 0, 512, 292)

  // Left desktop shortcut icons.
  const icons: readonly { labelW: number; top: string; accent: string; kind: 'doc' | 'app' | 'folder' | 'grid' }[] = [
    { labelW: 36, top: '#f2f6fa', accent: '#48b6f0', kind: 'doc' },
    { labelW: 40, top: '#2ed1a8', accent: '#127a66', kind: 'app' },
    { labelW: 34, top: '#f7c95c', accent: '#d99a26', kind: 'folder' },
    { labelW: 38, top: '#94b8de', accent: '#3f76b5', kind: 'grid' },
  ]
  for (let i = 0; i < icons.length; i++) {
    const ic = icons[i]
    const ix = 16
    const iy = 18 + i * 62
    if (ic.kind === 'doc') {
      g.fillStyle = ic.top
      g.fillRect(ix + 5, iy, 22, 28)
      g.fillStyle = ic.accent
      g.fillRect(ix + 21, iy, 6, 6)
      g.fillStyle = '#9bb8d4'
      g.fillRect(ix + 9, iy + 10, 14, 2)
      g.fillRect(ix + 9, iy + 15, 11, 2)
      g.fillRect(ix + 9, iy + 20, 14, 2)
    } else if (ic.kind === 'app') {
      g.fillStyle = ic.accent
      g.fillRect(ix + 3, iy + 2, 26, 24)
      g.fillStyle = ic.top
      g.fillRect(ix + 6, iy + 6, 20, 14)
      g.fillStyle = '#0c3b5c'
      g.fillRect(ix + 9, iy + 13, 4, 5)
      g.fillRect(ix + 15, iy + 10, 4, 8)
      g.fillRect(ix + 21, iy + 8, 3, 10)
    } else if (ic.kind === 'folder') {
      g.fillStyle = ic.accent
      g.fillRect(ix + 3, iy + 3, 11, 5)
      g.fillStyle = ic.top
      g.fillRect(ix + 3, iy + 7, 26, 19)
    } else {
      g.fillStyle = ic.accent
      g.fillRect(ix + 3, iy + 2, 26, 24)
      g.fillStyle = ic.top
      for (let gx = 0; gx < 2; gx++) {
        for (let gy = 0; gy < 2; gy++) g.fillRect(ix + 7 + gx * 10, iy + 6 + gy * 9, 8, 7)
      }
    }
    g.fillStyle = 'rgba(226, 242, 255, 0.88)'
    g.fillRect(ix + 16 - ic.labelW / 2, iy + 34, ic.labelW, 3)
  }

  // Floating Station Operations / SCADA window.
  const wx = 84, wy = 22, ww = 406, wh = 250
  g.fillStyle = 'rgba(4, 14, 28, 0.45)'
  g.fillRect(wx + 4, wy + 5, ww, wh)
  g.fillStyle = '#0f2035'
  g.fillRect(wx, wy, ww, wh)
  g.strokeStyle = '#366899'
  g.lineWidth = 1.5
  g.strokeRect(wx + 0.75, wy + 0.75, ww - 1.5, wh - 1.5)

  // Title bar + ONLINE status pill + window buttons.
  g.fillStyle = '#15314f'
  g.fillRect(wx + 1, wy + 1, ww - 2, 24)
  g.fillStyle = '#48d6ff'
  g.fillRect(wx + 10, wy + 8, 10, 10)
  g.fillStyle = '#dbeaf8'
  g.fillRect(wx + 28, wy + 10, 92, 4)
  g.fillStyle = '#144438'
  g.fillRect(wx + ww - 108, wy + 6, 44, 13)
  g.fillStyle = '#39e59b'
  g.fillRect(wx + ww - 103, wy + 10, 5, 5)
  g.fillStyle = '#b9f7dc'
  g.fillRect(wx + ww - 94, wy + 11, 24, 3)
  g.fillStyle = '#8eb3d4'
  g.fillRect(wx + ww - 50, wy + 13, 8, 2)
  g.strokeStyle = '#8eb3d4'
  g.lineWidth = 1.4
  g.strokeRect(wx + ww - 35, wy + 9, 8, 7)
  g.fillStyle = '#e0635a'
  g.fillRect(wx + ww - 20, wy + 9, 8, 7)

  // Sidebar.
  g.fillStyle = '#12263d'
  g.fillRect(wx + 1, wy + 25, 52, wh - 26)
  for (let i = 0; i < 6; i++) {
    const ny = wy + 36 + i * 28
    if (i === 0) {
      g.fillStyle = '#1e4873'
      g.fillRect(wx + 4, ny - 4, 46, 20)
      g.fillStyle = '#53d8ff'
      g.fillRect(wx + 4, ny - 4, 3, 20)
    }
    g.fillStyle = i === 0 ? '#7ae4ff' : '#577b9e'
    g.fillRect(wx + 13, ny + 1, 10, 10)
    g.fillStyle = i === 0 ? '#d8eeff' : '#6c8eae'
    g.fillRect(wx + 27, ny + 4, 18, 3)
  }

  // Dual-track schematic diagram.
  const sx0 = wx + 64, sy0 = wy + 34, sw = ww - 76, sh = 92
  g.fillStyle = '#0a1728'
  g.fillRect(sx0, sy0, sw, sh)
  g.strokeStyle = '#234466'
  g.lineWidth = 1
  g.strokeRect(sx0 + 0.5, sy0 + 0.5, sw - 1, sh - 1)
  g.fillStyle = 'rgba(72, 136, 194, 0.14)'
  for (let gx = sx0 + 24; gx < sx0 + sw; gx += 24) g.fillRect(gx, sy0 + 1, 1, sh - 2)
  for (let gy = sy0 + 22; gy < sy0 + sh; gy += 22) g.fillRect(sx0 + 1, gy, sw - 2, 1)

  g.fillStyle = '#29b6f6'
  g.fillRect(sx0 + 14, sy0 + 30, sw - 28, 4)
  g.fillStyle = '#f5b841'
  g.fillRect(sx0 + 14, sy0 + 60, sw - 28, 4)
  g.strokeStyle = '#6ec8f5'
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(sx0 + 150, sy0 + 32)
  g.lineTo(sx0 + 178, sy0 + 62)
  g.stroke()

  for (let i = 0; i < 6; i++) {
    const nx = sx0 + 28 + i * 54
    for (const ny of [sy0 + 32, sy0 + 62]) {
      g.fillStyle = '#0a1728'
      g.beginPath()
      g.arc(nx, ny, 5.5, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = ny === sy0 + 32 ? '#7ce2ff' : '#ffd87a'
      g.lineWidth = 2
      g.stroke()
    }
  }
  for (const [tx, ty] of [[sx0 + 64, sy0 + 25], [sx0 + 210, sy0 + 25], [sx0 + 122, sy0 + 55], [sx0 + 264, sy0 + 55]]) {
    g.fillStyle = '#38e69a'
    g.fillRect(tx, ty, 20, 7)
    g.fillStyle = '#ffffff'
    g.fillRect(tx + 15, ty + 1, 3, 5)
  }

  // 3 KPI telemetry cards.
  const cardY = sy0 + sh + 10, cardW = 104, cardH = 54
  const cards = [
    { accent: '#38e69a', bars: [14, 22, 18, 26, 24, 30] },
    { accent: '#48c8ff', bars: [24, 20, 28, 19, 25, 22] },
    { accent: '#f7b944', bars: [10, 16, 26, 30, 22, 18] },
  ]
  for (let c = 0; c < cards.length; c++) {
    const cx = sx0 + c * (cardW + 9)
    g.fillStyle = '#132840'
    g.fillRect(cx, cardY, cardW, cardH)
    g.fillStyle = cards[c].accent
    g.fillRect(cx, cardY, cardW, 3)
    g.fillStyle = '#89aecf'
    g.fillRect(cx + 8, cardY + 9, 44, 3)
    g.fillStyle = '#ebf5ff'
    g.fillRect(cx + 8, cardY + 17, 28, 6)
    for (let b = 0; b < cards[c].bars.length; b++) {
      const bh = Math.round(cards[c].bars[b] * 0.65)
      g.fillStyle = cards[c].accent
      g.fillRect(cx + 46 + b * 8, cardY + cardH - 6 - bh, 5, bh)
    }
  }

  // Event log strip.
  const logY = cardY + cardH + 10
  g.fillStyle = '#0b1a2d'
  g.fillRect(sx0, logY, sw, 42)
  const logColors = ['#38e69a', '#48c8ff', '#f7b944']
  for (let r = 0; r < 3; r++) {
    const ry = logY + 8 + r * 11
    g.fillStyle = logColors[r]
    g.fillRect(sx0 + 8, ry, 5, 5)
    g.fillStyle = '#6f93b5'
    g.fillRect(sx0 + 19, ry + 1, 36, 3)
    g.fillStyle = '#c2dcf5'
    g.fillRect(sx0 + 64, ry + 1, 130 + (r % 2) * 48, 3)
  }

  drawTaskbar(g, 0)
}

/** Tile 1: 4-channel Station CCTV / Surveillance NVR Grid. */
function drawCctvTile(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#0b1018'
  g.fillRect(0, 0, 512, 320)

  g.fillStyle = '#131d2b'
  g.fillRect(0, 0, 512, 24)
  g.fillStyle = '#39e59b'
  g.fillRect(10, 9, 6, 6)
  g.fillStyle = '#d4e6f7'
  g.fillRect(24, 10, 88, 4)
  g.fillStyle = '#6b8aa8'
  g.fillRect(126, 10, 52, 4)
  g.fillStyle = '#e54d4d'
  g.fillRect(434, 8, 8, 8)
  g.fillStyle = '#f5c2c2'
  g.fillRect(448, 10, 48, 4)

  const feeds = [
    { x: 10, y: 32, tint: '#1b2c3b', floor: '#2a3e50', accent: '#39d8ff', active: true },
    { x: 260, y: 32, tint: '#1d2934', floor: '#2c3945', accent: '#f5b841', active: false },
    { x: 10, y: 164, tint: '#1a2730', floor: '#283842', accent: '#38e69a', active: false },
    { x: 260, y: 164, tint: '#1e2835', floor: '#2c3847', accent: '#8db4e8', active: false },
  ]
  const fw = 242, fh = 124
  for (let i = 0; i < feeds.length; i++) {
    const f = feeds[i]
    g.fillStyle = f.tint
    g.fillRect(f.x, f.y, fw, fh)
    g.fillStyle = f.floor
    g.beginPath()
    g.moveTo(f.x, f.y + fh)
    g.lineTo(f.x + 56, f.y + 52)
    g.lineTo(f.x + fw - 56, f.y + 52)
    g.lineTo(f.x + fw, f.y + fh)
    g.closePath()
    g.fill()
    g.fillStyle = 'rgba(215, 238, 255, 0.35)'
    g.fillRect(f.x + 74, f.y + 16, 94, 4)
    g.fillStyle = f.accent
    g.fillRect(f.x + 44, f.y + 92, fw - 88, 3)
    g.fillStyle = '#0e1721'
    for (const [px, py, ph] of [[78, 72, 26], [136, 66, 22], [174, 78, 28]]) {
      g.fillRect(f.x + px, f.y + py, 9, ph)
    }
    g.fillStyle = 'rgba(0, 0, 0, 0.14)'
    for (let sy = f.y + 4; sy < f.y + fh; sy += 6) g.fillRect(f.x, sy, fw, 1)
    g.fillStyle = 'rgba(8, 14, 22, 0.72)'
    g.fillRect(f.x + 6, f.y + 6, 56, 14)
    g.fillStyle = '#dceeff'
    g.fillRect(f.x + 12, f.y + 11, 34, 4)
    g.fillStyle = '#ff4b4b'
    g.beginPath()
    g.arc(f.x + fw - 14, f.y + 13, 3.5, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = f.active ? '#46d8ff' : '#2a3d52'
    g.lineWidth = f.active ? 2 : 1
    g.strokeRect(f.x + 0.5, f.y + 0.5, fw - 1, fh - 1)
  }

  g.fillStyle = '#121b28'
  g.fillRect(0, 294, 512, 26)
  g.fillStyle = '#23364d'
  g.fillRect(16, 304, 480, 6)
  g.fillStyle = '#38e69a'
  g.fillRect(16, 304, 340, 6)
  g.fillStyle = '#f5b841'
  g.fillRect(190, 304, 28, 6)
  g.fillStyle = '#ffffff'
  g.fillRect(354, 300, 3, 14)
}

/** Tile 2: Dispatch Timetable Matrix & Diagnostics Terminal. */
function drawDispatchTile(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#101c2b'
  g.fillRect(0, 0, 512, 320)

  const lx = 12, ly = 14, lw = 286, lh = 268
  g.fillStyle = '#16263a'
  g.fillRect(lx, ly, lw, lh)
  g.strokeStyle = '#2e5175'
  g.lineWidth = 1
  g.strokeRect(lx + 0.5, ly + 0.5, lw - 1, lh - 1)

  g.fillStyle = '#1e3958'
  g.fillRect(lx + 1, ly + 1, lw - 2, 24)
  g.fillStyle = '#e5f2ff'
  g.fillRect(lx + 10, ly + 10, 96, 4)
  g.fillStyle = '#6cc6f5'
  g.fillRect(lx + lw - 62, ly + 10, 50, 4)

  const lineCols = ['#29b6f6', '#f5b841', '#38e69a', '#e8685a', '#a382f5', '#29b6f6', '#f5b841', '#38e69a']
  for (let r = 0; r < 8; r++) {
    const ry = ly + 32 + r * 28
    g.fillStyle = r % 2 === 0 ? '#132234' : '#182b42'
    g.fillRect(lx + 6, ry, lw - 12, 23)
    g.fillStyle = lineCols[r]
    g.fillRect(lx + 12, ry + 5, 22, 13)
    g.fillStyle = '#dceeff'
    g.fillRect(lx + 42, ry + 9, 44, 4)
    g.fillStyle = '#89aecf'
    g.fillRect(lx + 96, ry + 9, 58, 4)
    g.fillStyle = '#0c1826'
    g.fillRect(lx + 166, ry + 8, 72, 7)
    g.fillStyle = r === 3 ? '#f5b841' : '#38e69a'
    g.fillRect(lx + 166, ry + 8, 28 + ((r * 19) % 40), 7)
    g.fillStyle = r === 3 ? '#f5b841' : '#38e69a'
    g.fillRect(lx + lw - 24, ry + 8, 7, 7)
  }

  const rx = 308, ry0 = 14, rw = 192, rh = 268
  g.fillStyle = '#09111c'
  g.fillRect(rx, ry0, rw, rh)
  g.strokeStyle = '#24425e'
  g.lineWidth = 1
  g.strokeRect(rx + 0.5, ry0 + 0.5, rw - 1, rh - 1)
  g.fillStyle = '#14263b'
  g.fillRect(rx + 1, ry0 + 1, rw - 2, 20)
  g.fillStyle = '#38e69a'
  g.fillRect(rx + 8, ry0 + 8, 54, 4)

  const widths = [110, 146, 92, 158, 124, 78, 142, 130, 162, 100, 136, 84, 150, 118, 64]
  for (let i = 0; i < widths.length; i++) {
    const ty = ry0 + 30 + i * 15
    g.fillStyle = i % 5 === 0 ? '#48d6ff' : i % 4 === 0 ? '#f5b841' : '#38e69a'
    g.fillRect(rx + 10, ty, 12, 3)
    g.fillStyle = i % 5 === 0 ? '#d2ecff' : '#7ba4c7'
    g.fillRect(rx + 28, ty, Math.min(rw - 40, widths[i]), 3)
  }
  g.fillStyle = '#38e69a'
  g.fillRect(rx + 96, ry0 + 30 + 14 * 15 - 1, 7, 6)

  drawTaskbar(g, 2)
}

/** Tile 3: System Shutting Down screen (workstation OS shutdown state). */
function drawShutdownTile(g: CanvasRenderingContext2D): void {
  const bg = g.createRadialGradient(256, 154, 18, 256, 160, 310)
  bg.addColorStop(0, '#0f62a8')
  bg.addColorStop(0.65, '#0b4a82')
  bg.addColorStop(1, '#07315a')
  g.fillStyle = bg
  g.fillRect(0, 0, 512, 320)

  g.fillStyle = 'rgba(4, 18, 36, 0.25)'
  g.fillRect(0, 0, 512, 18)
  g.fillRect(0, 302, 512, 18)

  const cx = 256, cy = 128, ringR = 26
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI * 2) / 8 - Math.PI * 0.5
    const alpha = 0.22 + (i / 7) * 0.78
    const dotR = i >= 6 ? 4.6 : 3.6
    g.fillStyle = `rgba(235, 247, 255, ${alpha.toFixed(2)})`
    g.beginPath()
    g.arc(cx + Math.cos(angle) * ringR, cy + Math.sin(angle) * ringR, dotR, 0, Math.PI * 2)
    g.fill()
  }

  g.strokeStyle = 'rgba(180, 228, 255, 0.55)'
  g.lineWidth = 2.4
  g.beginPath()
  g.arc(cx, cy + 1, 9, -Math.PI * 0.28, Math.PI * 1.28)
  g.stroke()
  g.beginPath()
  g.moveTo(cx, cy - 10)
  g.lineTo(cx, cy - 1)
  g.stroke()

  g.fillStyle = '#ebf6ff'
  g.font = '600 20px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('Shutting down...', cx, 186)

  g.fillStyle = 'rgba(205, 234, 255, 0.65)'
  g.fillRect(cx - 58, 212, 116, 3)
  g.fillStyle = '#7ce2ff'
  g.fillRect(cx - 58, 212, 74, 3)

  g.fillStyle = 'rgba(215, 240, 255, 0.45)'
  for (const gx of [cx - 8, cx + 1]) for (const gy of [266, 275]) g.fillRect(gx, gy, 7, 7)
}

/** Tile 4: Powered off / dark standby LCD screen with subtle anti-glare reflection. */
function drawDarkOffTile(g: CanvasRenderingContext2D): void {
  const bg = g.createLinearGradient(0, 0, 512, 320)
  bg.addColorStop(0, '#13171d')
  bg.addColorStop(0.5, '#0c0f14')
  bg.addColorStop(1, '#080a0e')
  g.fillStyle = bg
  g.fillRect(0, 0, 512, 320)

  // Faint diagonal glass reflection streak across the matte off LCD.
  g.fillStyle = 'rgba(185, 210, 235, 0.045)'
  g.beginPath()
  g.moveTo(70, 0)
  g.lineTo(185, 0)
  g.lineTo(65, 320)
  g.lineTo(0, 320)
  g.closePath()
  g.fill()

  g.fillStyle = 'rgba(185, 210, 235, 0.025)'
  g.beginPath()
  g.moveTo(210, 0)
  g.lineTo(255, 0)
  g.lineTo(135, 320)
  g.lineTo(90, 320)
  g.closePath()
  g.fill()

  // Subtle dark inner vignette framing the powered-off panel.
  g.strokeStyle = 'rgba(0, 0, 0, 0.55)'
  g.lineWidth = 8
  g.strokeRect(4, 4, 504, 312)
}

/** Tile 5: Station Flow & Fare-Gate Analytics Dashboard. */
function drawAnalyticsTile(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#0d1826'
  g.fillRect(0, 0, 512, 320)

  // Top bar.
  g.fillStyle = '#152940'
  g.fillRect(0, 0, 512, 26)
  g.fillStyle = '#38e69a'
  g.fillRect(14, 9, 8, 8)
  g.fillStyle = '#dceeff'
  g.fillRect(30, 11, 112, 4)
  g.fillStyle = '#48c8ff'
  g.fillRect(426, 9, 72, 8)

  // Left card: Circular passenger load gauges.
  g.fillStyle = '#132438'
  g.fillRect(14, 38, 174, 152)
  const rings = [
    { cx: 62, cy: 96, color: '#38e69a', end: 1.45 },
    { cx: 140, cy: 96, color: '#48c8ff', end: 1.15 },
  ]
  for (const r of rings) {
    g.strokeStyle = '#1f3b58'
    g.lineWidth = 7
    g.beginPath()
    g.arc(r.cx, r.cy, 24, 0, Math.PI * 2)
    g.stroke()
    g.strokeStyle = r.color
    g.beginPath()
    g.arc(r.cx, r.cy, 24, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * r.end)
    g.stroke()
    g.fillStyle = '#e5f3ff'
    g.fillRect(r.cx - 10, r.cy - 2, 20, 4)
  }
  // Fare-gate bank status dots.
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i === 5 ? '#f5b841' : '#38e69a'
    g.fillRect(26 + i * 19, 154, 12, 20)
  }

  // Right card: Multi-series passenger flow area chart.
  g.fillStyle = '#132438'
  g.fillRect(200, 38, 298, 152)
  g.fillStyle = 'rgba(72, 136, 194, 0.16)'
  for (let y = 66; y < 180; y += 26) g.fillRect(212, y, 274, 1)
  const pts = [132, 118, 96, 84, 72, 86, 104, 92, 74, 62, 78, 94]
  g.fillStyle = 'rgba(56, 230, 154, 0.22)'
  g.beginPath()
  g.moveTo(212, 178)
  for (let i = 0; i < pts.length; i++) g.lineTo(212 + i * 24.8, pts[i])
  g.lineTo(485, 178)
  g.closePath()
  g.fill()
  g.strokeStyle = '#38e69a'
  g.lineWidth = 2.2
  g.beginPath()
  for (let i = 0; i < pts.length; i++) {
    const px = 212 + i * 24.8
    if (i === 0) g.moveTo(px, pts[i])
    else g.lineTo(px, pts[i])
  }
  g.stroke()

  // Bottom strip: 4 compact zone status cards.
  const zCols = ['#38e69a', '#48c8ff', '#f5b841', '#38e69a']
  for (let i = 0; i < 4; i++) {
    const zx = 14 + i * 123
    g.fillStyle = '#132438'
    g.fillRect(zx, 202, 115, 78)
    g.fillStyle = zCols[i]
    g.fillRect(zx, 202, 115, 3)
    g.fillStyle = '#89aecf'
    g.fillRect(zx + 10, 214, 54, 4)
    g.fillStyle = '#ebf5ff'
    g.fillRect(zx + 10, 228, 42, 8)
    g.fillStyle = '#0c1826'
    g.fillRect(zx + 10, 250, 95, 8)
    g.fillStyle = zCols[i]
    g.fillRect(zx + 10, 250, 48 + i * 11, 8)
  }

  drawTaskbar(g, 1)
}

/** 3x2 workstation desktop screen atlas (1536x640 = six 512x320 screens). */
export function drawDesktopScreen(g: CanvasRenderingContext2D): void {
  const w = g.canvas.width || 1536
  const h = g.canvas.height || 640
  const sx = w / 1536
  const sy = h / 640

  const renderTile = (col: number, row: number, draw: (ctx: CanvasRenderingContext2D) => void) => {
    g.save()
    g.scale(sx, sy)
    g.translate(col * 512, row * 320)
    g.beginPath()
    g.rect(0, 0, 512, 320)
    g.clip()
    draw(g)
    g.restore()
  }

  renderTile(0, 0, drawScadaTile)
  renderTile(1, 0, drawCctvTile)
  renderTile(2, 0, drawDispatchTile)
  renderTile(0, 1, drawShutdownTile)
  renderTile(1, 1, drawDarkOffTile)
  renderTile(2, 1, drawAnalyticsTile)
}
