function mountStudioCamera() {
  const GZ_LOGO_SVG =
    '<svg viewBox="0 0 84.9 100" xmlns="http://www.w3.org/2000/svg"><path d="M 38.63 100 L 38.63 50 Q 38.63 16.7 18.68 0 L 0 0 Q 23.86 20 23.86 50 L 23.86 100 Z" fill="currentColor"/><path d="M 46.27 100 L 46.27 50 Q 46.27 16.7 66.22 0 L 84.9 0 Q 61.04 20 61.04 50 L 61.04 100 Z" fill="currentColor"/></svg>'
  const GZ_ARROW_SVG =
    '<svg viewBox="0 0 100 80" xmlns="http://www.w3.org/2000/svg"><polygon points="0,30 58,30 58,4 100,40 58,76 58,50 0,50" fill="currentColor"/></svg>'
  const TRAIN_ICON_SVG =
    '<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="14" y="9" width="36" height="39" rx="8" stroke="currentColor" stroke-width="4.2"/><rect x="20" y="16" width="24" height="14" rx="3" fill="currentColor"/><circle cx="23" cy="39" r="3.4" fill="currentColor"/><circle cx="41" cy="39" r="3.4" fill="currentColor"/><path d="M22 48 L16 57 M42 48 L48 57 M20 53 L44 53" stroke="currentColor" stroke-width="3.8" stroke-linecap="round"/></svg>'

  // Clean 4-stop Guangzhou Over-Door Dynamic Route Map LCD (no Line 12 label, zero overlap!)
  function drmLcdHtml(activeIdx, lineHex = '#59621d', lang = 'zh') {
    const isEn = lang === 'en'
    const stops = isEn
      ? [
          ['01', 'STOCK', '5 TYPES'],
          ['02', 'CABIN', 'SALOON'],
          ['03', 'RUN', 'STATION'],
          ['04', 'CITIES', '12 STYLES'],
        ]
      : [
          ['01', '车型', 'STOCK'],
          ['02', '客室', 'CABIN'],
          ['03', '进站', 'RUN'],
          ['04', '城市', 'CITIES'],
        ]
    const xs = [165, 335, 505, 675]
    const trackY = 38
    const ax = xs[activeIdx]
    const chevrons = []
    for (let i = 0; i < xs.length - 1; i++) {
      const col = i >= activeIdx ? '#6fe875' : '#e6edf2'
      for (const frac of [0.35, 0.65]) {
        const cx = xs[i] + (xs[i + 1] - xs[i]) * frac
        chevrons.push(
          `<polygon points="${cx + 7},${trackY} ${cx - 2},${trackY - 4.2} ${cx - 2},${trackY - 1.8} ${cx - 7},${trackY - 1.8} ${cx - 7},${trackY + 1.8} ${cx - 2},${trackY + 1.8} ${cx - 2},${trackY + 4.2}" fill="${col}"/>`,
        )
      }
    }
    const nodes = stops.map(([code, zh, en], i) => {
      const cx = xs[i]
      const curr = i === activeIdx
      const past = i < activeIdx
      const card = curr
        ? `<rect x="${cx - 58}" y="59" width="116" height="47" rx="7" fill="url(#currCardGrad)" stroke="#383e12" stroke-width="2"/>`
        : ''
      const stroke = curr ? '#383e12' : '#56636e'
      const sw = curr ? '2.2' : '1.5'
      const zhFill = curr ? '#ffffff' : past ? '#6c7883' : '#181e24'
      const enFill = curr ? 'rgba(255,255,255,0.88)' : past ? '#8b96a0' : '#4a5560'
      return (
        card +
        `<rect x="${cx - 22}" y="${trackY - 12}" width="44" height="24" rx="12" fill="#ffffff" stroke="${stroke}" stroke-width="${sw}"/>` +
        `<text x="${cx}" y="${trackY + 4.8}" text-anchor="middle" font-family="Bahnschrift, Arial" font-size="14" font-weight="800" fill="#14191e">${code}</text>` +
        `<text x="${cx}" y="81" text-anchor="middle" font-family="${isEn ? 'Bahnschrift, Arial' : 'Noto Sans SC, Microsoft YaHei'}" font-size="${isEn ? '19' : '22'}" font-weight="900" fill="${zhFill}">${zh}</text>` +
        `<text x="${cx}" y="98" text-anchor="middle" font-family="Arial Narrow, Bahnschrift" font-size="11.5" font-weight="700" letter-spacing="0.6" fill="${enFill}">${en}</text>`
      )
    })
    return (
      '<div class="drm-lcd-wrap"><svg viewBox="0 0 760 116" width="680" height="104" xmlns="http://www.w3.org/2000/svg">' +
      '<defs>' +
      '<linearGradient id="lcdBg" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#dfe5e9"/><stop offset="28%" stop-color="#f0f4f7"/><stop offset="76%" stop-color="#e9eff3"/><stop offset="100%" stop-color="#dce3e8"/></linearGradient>' +
      '<pattern id="lcdRibs" width="6" height="116" patternUnits="userSpaceOnUse"><rect width="2" height="116" fill="rgba(120,140,156,0.06)"/></pattern>' +
      '<linearGradient id="topShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(18,26,36,0.18)"/><stop offset="100%" stop-color="rgba(18,26,36,0)"/></linearGradient>' +
      '<linearGradient id="currCardGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6f7a26"/><stop offset="100%" stop-color="#4c5417"/></linearGradient>' +
      '</defs>' +
      '<rect x="0" y="0" width="760" height="116" rx="8" fill="url(#lcdBg)"/>' +
      '<rect x="0" y="0" width="760" height="116" rx="8" fill="url(#lcdRibs)"/>' +
      '<rect x="0" y="0" width="760" height="14" rx="8" fill="url(#topShade)"/>' +
      '<rect x="12" y="10" width="64" height="96" rx="8" fill="rgba(250,252,254,0.9)" stroke="#4c5417" stroke-width="2"/>' +
      '<g transform="translate(22, 32) scale(0.52)" fill="#d81e28"><path d="M 38.63 100 L 38.63 50 Q 38.63 16.7 18.68 0 L 0 0 Q 23.86 20 23.86 50 L 23.86 100 Z"/><path d="M 46.27 100 L 46.27 50 Q 46.27 16.7 66.22 0 L 84.9 0 Q 61.04 20 61.04 50 L 61.04 100 Z"/></g>' +
      `<rect x="104" y="${trackY - 6}" width="${Math.max(0, ax - 104)}" height="12" rx="6" fill="#7c8a95"/>` +
      `<rect x="${ax}" y="${trackY - 6}" width="${736 - ax}" height="12" rx="6" fill="${lineHex}"/>` +
      `<rect x="106" y="${trackY - 6}" width="626" height="2" fill="rgba(255,255,255,0.28)"/>` +
      chevrons.join('') +
      nodes.join('') +
      '</svg></div>'
    )
  }

  function splitPill(num, topLbl, botLbl, cls) {
    return (
      `<div class="gz-pill ${cls}">` +
      `<span class="num">${num}</span>` +
      `<span class="lbl"><b>${topLbl}</b><i>${botLbl}</i></span>` +
      '</div>'
    )
  }

  const $ = (s) => document.querySelector(s)
  const { viewport: v } = window.__trainStudio

  if (!$('#film')) {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="film"></div><div id="pointer"><i></i><svg width="62" height="76" viewBox="0 0 62 76"><path d="M6 5 L54 40 L32 42 L45 65 L32 71 L20 48 L5 64 Z" stroke="#fff" stroke-width="5" stroke-linejoin="round" fill="#101620"/></svg></div>',
    )
  }
  const film = $('#film'),
    ptr = $('#pointer')
  let cam

  window.applyLine12Olive = () => {
    const inp = $('#livery-custom')
    if (inp) {
      inp.value = '#59621d'
      inp.dispatchEvent(new Event('input', { bubbles: true }))
      inp.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }

  window.cursorAt = (x, y, p) => {
    ptr.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    const ring = ptr.firstChild
    ring.style.opacity = Math.max(0, 1 - p / 12)
    ring.style.transform = 'scale(' + (0.35 + p / 9) + ')'
    ptr.lastChild.style.transformOrigin = 'top left'
    ptr.lastChild.style.transform = 'scale(' + (1 - 0.22 * Math.max(0, 1 - p / 5)) + ')'
  }

  window.setup = (o) => {
    cam = o.cam
    window.__trainStudio.stopTrainAnimations({ resetOffset: true })
    const chk = $('#chk-cutaway')
    if (chk && chk.checked) chk.click()
    v.guides.userData.platformGroup.visible = !['title', 'A', 'B', 'C', 'D', 'L', 'six'].includes(
      cam,
    )
    $('[data-psd=' + o.psd + ']').click()
    const lightBtn = $('[data-lighting="' + (cam === 'six' ? 'night' : 'daylight') + '"]')
    if (lightBtn) lightBtn.click()
    $('#sun-angle-slider').value = 42
    $('#sun-angle-slider').dispatchEvent(new Event('input'))
    document.body.classList.toggle('controls', cam === 'ui')
    ptr.hidden = cam !== 'ui'

    const isEn = o.lang === 'en'
    if (cam === 'title') {
      // Match end badges: 5 款车型 + 12 座城市 (no line numbers!)
      const pills = isEn
        ? splitPill('5', 'TYPES', 'STOCK', 'l12') + splitPill('12', 'CITIES', 'STYLES', 'l18')
        : splitPill('5', '款车型', 'STOCKS', 'l12') + splitPill('12', '座城市', 'CITIES', 'l18')
      const nl = o.label.indexOf('\n')
      const split = nl > 0 ? nl : o.label.lastIndexOf(' ')
      const line1Raw = split > 0 ? o.label.slice(0, split) : o.label
      const line2 = split > 0 ? o.label.slice(split + 1) : ''
      const line1Html = isEn
        ? line1Raw
        : line1Raw.replace(/([A-Za-z0-9.-]+)/g, '<span class="en">$1</span>')
      film.innerHTML =
        '<div class="hero-wrap">' +
        '<div class="air-wash"></div>' +
        '<div class="hero-content' + (isEn ? ' is-en' : '') + '">' +
        '<div class="way-row">' +
        `<div class="logo-box">${GZ_LOGO_SVG}</div><div class="v-sep"></div>` +
        pills +
        `<div class="train-box">${TRAIN_ICON_SVG}</div>` +
        `<div class="arr-box">${GZ_ARROW_SVG}</div>` +
        '</div>' +
        '<div class="hairline"></div>' +
        `<div class="hero-t1">${line1Html}</div>` +
        (line2 ? `<div class="hero-t2">${line2}</div>` : '') +
        '<div class="hero-bar"><span class="b1"></span><span class="b2"></span></div>' +
        `<div class="hero-sub">${o.sub}</div>` +
        '</div></div>'
    } else if (cam === 'end') {
      const pills = isEn
        ? splitPill('GO', 'TRY FREE', 'OPEN', 'open') +
          splitPill('5', 'TYPES', 'STOCK', 'l12') +
          splitPill('12', 'CITIES', 'STYLES', 'l18')
        : splitPill('出', '免费体验', 'OPEN', 'open') +
          splitPill('5', '款车型', 'STOCKS', 'l12') +
          splitPill('12', '座城市', 'CITIES', 'l18')
      film.innerHTML =
        '<div class="hero-wrap">' +
        '<div class="air-wash"></div>' +
        '<div class="hero-content is-end' + (isEn ? ' is-en' : '') + '">' +
        '<div class="way-row">' +
        `<div class="logo-box">${GZ_LOGO_SVG}</div><div class="v-sep"></div>` +
        pills +
        `<div class="train-box">${TRAIN_ICON_SVG}</div>` +
        `<div class="arr-box">${GZ_ARROW_SVG}</div>` +
        '</div>' +
        '<div class="hairline"></div>' +
        `<div class="hero-t1">${o.label}</div>` +
        '<div class="hero-bar"><span class="b1"></span><span class="b2"></span></div>' +
        `<div class="hero-sub url">${o.sub}</div>` +
        '</div></div>'
    } else {
      const zoneCls = 'zone-' + (o.zone || 'top-left')
      const inkCls = o.ink === 'light' ? 'ink-light' : 'ink-dark'
      const drm = o.rail !== null && o.rail !== undefined ? drmLcdHtml(o.rail, '#59621d', o.lang || 'zh') : ''
      film.innerHTML =
        `<div class="chapter-wrap ${zoneCls} ${inkCls}">` +
        drm +
        '<div class="soft-wash"></div>' +
        '<div class="lt">' +
        '<div class="lt-top">' +
        `<div class="badge" style="background:${o.badgeBg}"><span class="c">${o.code}</span><span class="s">${o.subCode}</span></div>` +
        `<div class="lt-title">${o.label}</div>` +
        '</div>' +
        `<div class="lt-sub">${o.sub}</div>` +
        '</div>' +
        '</div>'
    }
    v.resize()
  }

  window.direct = (u, clock) => {
    if (clock !== null && clock !== undefined) {
      const scrub = $('#run-scrub')
      scrub.step = 'any'
      scrub.value = clock
      scrub.dispatchEvent(new Event('input'))
    }
    const n = v.currentBounds.max.x,
      m = v.currentBounds.min.x,
      dx = v.trainOffsetX || 0,
      x = n + dx
    const a = v.camera.position.clone(),
      z = v.controls.target.clone()
    let fov = 43,
      shift = 0
    const k = u * u * (3 - 2 * u)
    // Relay timing: slow linger on front/rear cab faces (v=0), faster glide through mid-train (v=2.4, C1-matched across cuts)
    const easeFromCab = (x) => 0.6 * x * x + 0.4 * x * x * x
    const easeToCab = (x) => 1 - easeFromCab(1 - x)
    const lerp = (p, q, t) => p + (q - p) * t

    const setSunSmooth = (deg) => {
      v.sunAzimuthDeg = deg
      v._updateKeyShadowFrustum()
      v.markShadowsDirty()
    }
    if (cam !== 'cabin-A' && cam !== 'cabin-D') {
      // Keep exterior and station shots at the crisp default 42° sun azimuth
      if (v.sunAzimuthDeg !== 42) setSunSmooth(42)
    }

    const look = (ex, ey, ez, tx, ty, tz, f = 43, h = 0) => {
      a.set(ex, ey, ez)
      z.set(tx, ty, tz)
      fov = f
      shift = h
    }
    const nose = (ex, y, ez, tx, ty, f, h = 0) => look(x + ex, y, ez, x + tx, ty, 0, f, h)
    const front = (s, dist = 1) => nose(6.1 * dist, 2.35, -5.15 * dist, -1.85, 1.18, 39, s)

    switch (cam) {
      case 'title': {
        // Dramatic low front reveal sweeping subtly into a clean 3/4 stance as the title fades out
        const deg = lerp(6, 17, k)
        const phi = (deg * Math.PI) / 180
        const range = lerp(6.7, 8.1, k)
        const tx = lerp(-1.25, -1.85, k)
        const ey = lerp(0.75, 0.92, k)
        const off = lerp(430, 320, k)
        nose(tx + range * Math.cos(phi), ey, -range * Math.sin(phi), tx, 1.24, 42, off)
        const f = Math.max(0, (u - 0.72) / 0.28)
        const wrap = $('.hero-wrap')
        if (wrap) wrap.style.opacity = 1 - f * f * (3 - 2 * f)
        break
      }
      case 'A': {
        // Relay leg 1 (Front -> Middle): slow linger on Type A front cab -> speeds up into mid-train
        const t = easeFromCab(u)
        const bow = Math.sin(Math.PI * t)
        const ex = lerp(n + 5.6, 3.5, t)
        const ey = lerp(1.12, 2.55, t)
        const ez = lerp(-4.8, -11.6, t) - 1.5 * bow
        const tx = lerp(n - 2.0, -3.5, t)
        const ty = lerp(1.72, 2.08, t)
        look(ex, ey, ez, tx, ty, 0, lerp(41, 44, t))
        break
      }
      case 'B': {
        // Relay leg 2 (Middle -> Rear): fast velocity-matched entry at mid-train -> slows down & lingers on Type B rear cab!
        const t = easeToCab(u)
        const bow = Math.sin(Math.PI * t)
        const ex = lerp(3.5, m - 5.8, t)
        const ey = lerp(2.55, 1.32, t)
        const ez = lerp(-11.6, -5.2, t) - 1.5 * bow
        const tx = lerp(-3.5, m + 2.2, t)
        const ty = lerp(2.08, 1.74, t)
        look(ex, ey, ez, tx, ty, 0, lerp(44, 41, t))
        break
      }
      case 'C': {
        // Relay leg 3 (Rear -> Middle): slow linger on Type C rear cab -> speeds up forward back to mid-train!
        const t = easeFromCab(u)
        const bow = Math.sin(Math.PI * t)
        const ex = lerp(m - 5.8, -3.5, t)
        const ey = lerp(1.32, 2.55, t)
        const ez = lerp(-5.2, -11.6, t) - 1.5 * bow
        const tx = lerp(m + 2.2, 3.5, t)
        const ty = lerp(1.74, 2.08, t)
        look(ex, ey, ez, tx, ty, 0, lerp(41, 44, t))
        break
      }
      case 'D': {
        // Relay leg 4 (Middle -Z -> Front Nose): fast entry at mid-train -> slows down & lingers wrapping around Type D's bullet nose!
        const t = easeToCab(u), mt = 1 - t
        const bez = (p0, p1, p2, p3) =>
          mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3
        const ex = bez(-3.5, n - 4.0, n + 7.2, n + 7.4)
        const ez = bez(-11.6, -14.2, -9.2, -0.6)
        const ey = bez(2.55, 2.05, 1.25, 1.12)
        const tx = bez(3.5, n - 12.0, n - 2.2, n - 2.0)
        const ty = bez(2.08, 1.98, 1.72, 1.68)
        look(ex, ey, ez, tx, ty, 0, lerp(44, 41, t))
        break
      }
      case 'L': {
        // Relay leg 5 (Front Nose -> Right +Z Flank -> Middle +Z): slow linger on Type L crimson nose & wrap -> speeds up down right (+Z) flank!
        const t = easeFromCab(u), mt = 1 - t
        const bez = (p0, p1, p2, p3) =>
          mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3
        const ex = bez(n + 7.4, n + 7.0, n - 4.0, 3.2)
        const ez = bez(-0.6, 8.8, 14.2, 11.4)
        const ey = bez(1.12, 1.25, 2.05, 2.65)
        const tx = bez(n - 2.0, n - 2.2, n - 12.0, -3.2)
        const ty = bez(1.68, 1.72, 1.98, 2.08)
        look(ex, ey, ez, tx, ty, 0, lerp(41, 44, t))
        break
      }
      case 'six': {
        // 4.5s night 6-car fly-along with cinematic slow-start -> fast mid sweep -> slow settle at rear tail!
        const q = u * u * u * (u * (6 * u - 15) + 10)
        const s = 0.28 * q + 0.72 * (q * q * (3 - 2 * q))
        const ex = lerp(n + 5.5, m - 9.5, s)
        const tx = lerp(n - 5.5, m + 3.5, s)
        const arc = Math.sin(Math.PI * s)
        const ey = 3.8 + 3.2 * arc
        const ez = -10.8 - 3.6 * arc
        look(ex, ey, ez, tx, 1.45, 0, 46)
        break
      }
      case 'cabin-A':
        // Continuous sun sweep 0° -> 45° across Type A's longitudinal stainless benches
        setSunSmooth(lerp(0, 45, u))
        look(-6.2 + 5.8 * u, 1.68, -0.44 + 0.06 * k, 4.5 + 5.8 * u, 1.38, 0.34, 64)
        break
      case 'cabin-D':
        // Continues seamlessly 45° -> 90° across Type D's transverse 2+2 express seats
        setSunSmooth(lerp(45, 90, u))
        look(-4.8 + 5.2 * u, 1.78, -0.22 + 0.14 * k, 6.5 + 5.2 * u, 1.36, 0.18, 65)
        break
      case 'arrive': {
        const left = 1 - k
        look(
          x + 2.35 + 3.3 * left - 0.25 * dx,
          2.18 + 3.55 * left,
          -6.85 + 0.085 * dx,
          x - 1.55,
          1.23,
          -1.34 * k,
          44,
          90 * left,
        )
        break
      }
      case 'driver':
        look(
          n + 2.35 - 1.94 * k,
          2.18 - 0.47 * k,
          -6.85 + 0.58 * k,
          n - 1.55 - 0.32 * k,
          1.23 - 0.08 * k,
          -1.34 - 0.21 * k,
          44,
        )
        break
      case 'half': {
        // Middle-car oblique platform dolly — OPENING stroke (glides left along the opening doors)
        const ex = lerp(8.6, 5.4, k)
        const ey = lerp(1.94, 1.82, k)
        const ez = lerp(-6.0, -5.3, k)
        const tx = lerp(-2.0, -3.8, k)
        look(ex, ey, ez, tx, 1.38, -1.25, 46)
        break
      }
      case 'full': {
        // Middle-car oblique platform dolly — CLOSING stroke (continues glide seamlessly as full PSDs close)
        const ex = lerp(5.4, 2.6, k)
        const ey = lerp(1.82, 1.74, k)
        const ez = lerp(-5.3, -4.8, k)
        const tx = lerp(-3.8, -5.4, k)
        look(ex, ey, ez, tx, 1.38, -1.25, 46)
        break
      }
      case 'ui':
        front(205, 0.94)
        break
      case 'end':
        nose(
          5.73 + 9.0 * k,
          2.25 + 10.5 * k,
          -4.84 - 2.6 * k,
          -1.85 - 5.25 * k,
          1.18 - 1.25 * k,
          39,
          205 + 220 * k,
        )
        break
    }
    v.camera.clearViewOffset()
    v.camera.fov = fov
    if (shift) v.camera.setViewOffset(1920, 1080, -shift, 0, 1920, 1080)
    v.camera.updateProjectionMatrix()
    v.copyCameraFrom(a, z)
    v.tick(0)
  }
}
