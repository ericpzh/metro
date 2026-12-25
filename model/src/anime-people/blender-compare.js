/**
 * Blender 5.3 & Reference Comparison Board for /anime-people.html.
 * Mirrors the comparison workflow of .preview/genshin-human-ref/compare.html
 * and connects directly to staged Blender Phase 1 (Hair) & Phase 2 (Outfits)
 * candidates served by /api/blender/catalog and /blender-staging/*.
 */

const STORAGE_KEY = 'station-designer-blender-compare-decisions-v1';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

export function hairCodeForSpec(spec) {
  const isMale = spec.body === 'man' || spec.body === 'boy';
  const idx = Number(spec.cutIndex || 0) + 1;
  return `${isMale ? 'M' : 'F'}${String(idx).padStart(2, '0')}`;
}

/**
 * Resolve staged Blender candidate URLs for the given character spec.
 * Returns { hair, outfit, overrides } where overrides plugs straight into AnimeCharacterRig.applySpec.
 */
export function resolveBlenderOverridesForSpec(catalog, spec, { bustCache = false } = {}) {
  if (!catalog || !spec) return { hair: null, outfit: null, overrides: null };
  const code = hairCodeForSpec(spec);
  const allHairs = [...(catalog.femaleHairs ?? []), ...(catalog.maleHairs ?? [])];
  const hairRow = allHairs.find(h => h.code === code);
  const hatKey = `${spec.body}${spec.hatCompressed ? '-hat' : ''}`;
  const hairVariant = hairRow?.blender?.variants?.[hatKey]
    ?? hairRow?.blender?.variants?.[spec.body]
    ?? null;

  let outfitRow = null;
  let outfitVariant = null;
  let outfitId = null;
  if (spec.type === 'staff' && spec.city && spec.role) {
    outfitId = `${spec.city}-${spec.role}`;
    outfitRow = (catalog.staff ?? []).find(s => s.id === outfitId) ?? null;
    outfitVariant = outfitRow?.blender?.variants?.[spec.body] ?? null;
  } else if (spec.type !== 'staff' && spec.outfitId) {
    outfitId = spec.outfitId;
    outfitRow = (catalog.outfits ?? []).find(o => o.id === spec.outfitId) ?? null;
    outfitVariant = outfitRow?.blender?.variants?.[spec.body] ?? null;
  }

  if (!hairVariant && !outfitVariant) {
    return { hair: null, outfit: null, overrides: null };
  }
  return {
    hair: hairVariant ? { code, row: hairRow, variant: hairVariant } : null,
    outfit: outfitVariant ? { id: outfitId, row: outfitRow, variant: outfitVariant } : null,
    overrides: {
      hairMeshUrl: hairVariant?.meshUrl ?? null,
      hairAtlasUrl: hairVariant?.atlasUrl ?? hairRow?.blender?.atlasUrl ?? null,
      outfitMeshUrl: outfitVariant?.meshUrl ?? null,
      outfitAtlasUrl: outfitVariant?.atlasUrl ?? null,
      bustCache,
    },
  };
}

// Turnarounds cover source adults only. The mesh list also includes refitted bodies.
export function stagedBodies(row) {
  return ['woman', 'man', 'girl', 'boy'].filter(body => row.blender?.variants?.[body]?.meshUrl);
}

function renderBodyButtons(row, kind) {
  return stagedBodies(row).map(body => `
    <button type="button" class="bc-btn" data-load-${kind}="${esc(row.code ?? row.id)}" data-body="${body}" data-source="blender">${body[0].toUpperCase() + body.slice(1)} 3D</button>
  `).join('');
}

export function createBlenderCompareBoard({
  container,
  modal,
  onLoadInStudio,
  onCatalogUpdated,
}) {
  let catalog = null;
  let activeTab = 'hairs'; // 'hairs' | 'swaps' | 'all35' | 'staff' | 'phase3' | 'upgrades'
  let phase3Section = 'all'; // 'all' | 'seated' | 'footwear' | 'bags' | 'suits'
  let filterAction = 'all';
  let filterBody = 'all';
  let filterBlender = 'all';
  let filterStaffCity = 'all';
  let filterStaffRole = 'all';
  let filterStaffHat = 'all';
  let filterStaffBlender = 'all';
  let exportingKey = null;
  let decisions = {};
  try {
    decisions = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    decisions = {};
  }

  function saveDecisions() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(decisions));
    } catch {
      // ignore storage quota errors
    }
  }

  function setDecision(id, val) {
    if (decisions[id] === val) delete decisions[id];
    else decisions[id] = val;
    saveDecisions();
    render();
  }

  function openLightbox(title, url, subtitle = '') {
    if (!modal) return;
    modal.querySelector('#bc-modal-title').textContent = title;
    const img = modal.querySelector('#bc-modal-img');
    img.src = url;
    img.alt = title;
    modal.querySelector('#bc-modal-path').textContent = subtitle || url;
    modal.hidden = false;
  }

  if (modal) {
    modal.addEventListener('click', e => {
      if (e.target === modal || e.target.id === 'bc-modal-close') modal.hidden = true;
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !modal.hidden) modal.hidden = true;
    });
  }

  async function refresh() {
    const res = await fetch('/api/blender/catalog', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Blender catalog HTTP ${res.status}`);
    catalog = await res.json();
    onCatalogUpdated?.(catalog);
    render();
    return catalog;
  }

  async function triggerExport(kind, id) {
    const key = `${kind}:${id}`;
    if (exportingKey) return;
    exportingKey = key;
    render();
    try {
      const res = await fetch('/api/blender/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, id }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      await refresh();
    } catch (err) {
      alert(`Blender export failed for ${id}: ${err.message}`);
    } finally {
      exportingKey = null;
      render();
    }
  }

  function resolveBlenderRenderBody(rendersByBody, preferredBody) {
    if (!rendersByBody) return null;
    if (preferredBody && rendersByBody[preferredBody]) return preferredBody;
    if (preferredBody === 'girl' && rendersByBody.woman) return 'woman';
    if (preferredBody === 'boy' && rendersByBody.man) return 'man';
    return Object.keys(rendersByBody)[0] ?? null;
  }

  function renderTurnaroundStrip(rendersByBody, preferredBody, titlePrefix) {
    const resolvedBody = resolveBlenderRenderBody(rendersByBody, preferredBody);
    const angles = resolvedBody ? rendersByBody[resolvedBody] : null;
    if (!angles) return '';
    const order = [
      ['front', 'Front'],
      ['three-quarter', '¾'],
      ['side', 'Side'],
      ['back', 'Back'],
    ];
    const imgs = order
      .filter(([k]) => angles[k])
      .map(([k, lbl]) => `
        <div class="bc-angle" data-zoom-title="${esc(titlePrefix + ' · ' + lbl)}" data-zoom-url="${esc(angles[k])}">
          <img loading="lazy" src="${esc(angles[k])}" alt="${esc(lbl)}">
          <span>${lbl}</span>
        </div>
      `);
    return imgs.length ? `<div class="bc-angles">${imgs.join('')}</div>` : '';
  }

  function renderHairRow(h) {
    const dec = decisions[`hair:${h.code}`] || '';
    const decCls = dec === 'approve' ? 'dec-approve' : dec === 'keep' ? 'dec-keep' : '';
    const defaultBody = h.sex === 'male' ? 'man' : 'woman';
    const hasBlender = Boolean(h.blender);
    const hasBlendSrc = Boolean(h.sourceBlend);
    const busy = exportingKey === `hair:${h.code}`;

    return `
      <div class="bc-hair-row ${decCls}">
        <div class="bc-col">
          <div class="bc-head">
            <strong>${esc(h.label)}</strong>
            <span class="bc-badge ${esc(h.status)}">${esc(h.status.toUpperCase())}</span>
          </div>
          <div class="bc-thumb-box" ${h.currentImg ? `data-zoom-title="Current · ${esc(h.label)}" data-zoom-url="${esc(h.currentImg)}"` : ''}>
            ${h.currentImg
              ? `<img loading="lazy" src="${esc(h.currentImg)}" alt="${esc(h.label)}">`
              : `<div class="bc-empty-thumb">Current 3D<br><small>${esc(h.code)}</small></div>`}
          </div>
          <div class="bc-note">${esc(h.note || h.gameLabel)}</div>
          <div class="bc-actions">
            <button type="button" class="bc-btn" data-load-hair="${esc(h.code)}" data-body="${defaultBody}" data-source="current">View Current 3D</button>
          </div>
        </div>

        <div class="bc-col bc-col-blender">
          <div class="bc-head">
            <span class="bc-badge ${hasBlender ? 'staged' : 'unbuilt'}">${hasBlender ? 'BLENDER STAGED' : (hasBlendSrc ? 'BLEND READY' : 'NOT BUILT YET')}</span>
            ${hasBlender ? `<span class="bc-mono">${h.blender.triangles.toLocaleString()} tris · ${h.blender.vertices.toLocaleString()} verts</span>` : ''}
          </div>
          ${hasBlender
            ? renderTurnaroundStrip(h.blender.renders, defaultBody, `Blender · ${h.code}`)
            : `<div class="bc-scaffold-hint">
                <p>No Blender candidate exported yet for <code>${esc(h.code)}</code>.</p>
                <code>npm run blender:new-hair -- --cut ${esc(h.code)} --from-current</code>
                <code>npm run blender:export-hair -- --cut ${esc(h.code)}</code>
              </div>`}
          <div class="bc-actions">
            ${hasBlender ? `
              <button type="button" class="bc-btn btn-primary" data-load-hair="${esc(h.code)}" data-body="${defaultBody}" data-source="side-by-side">Side-by-Side 3D</button>
              ${renderBodyButtons(h, 'hair')}
            ` : ''}
            ${hasBlendSrc ? `
              <button type="button" class="bc-btn" data-export-kind="hair" data-export-id="${esc(h.code)}" ${busy ? 'disabled' : ''}>${busy ? 'Exporting…' : '↻ Re-export'}</button>
            ` : ''}
          </div>
        </div>

        <div class="bc-col">
          <div class="bc-head">
            <span class="bc-badge">REFERENCE TARGET</span>
          </div>
          <div class="bc-refs">
            ${h.refs.length
              ? h.refs.map(r => `
                <div class="bc-ref-chip" data-zoom-title="${esc(h.code + ' ref · ' + r.label)}" data-zoom-url="${esc(r.url)}">
                  <img loading="lazy" src="${esc(r.url)}" alt="${esc(r.label)}">
                  <span>${esc(r.label)}</span>
                </div>
              `).join('')
              : '<div class="bc-note">No local reference image mapped.</div>'}
          </div>
          <div class="bc-dec-bar">
            <button type="button" class="bc-dec ${dec === 'approve' ? 'active-approve' : ''}" data-dec-id="hair:${esc(h.code)}" data-dec-val="approve">✓ Approve</button>
            <button type="button" class="bc-dec ${dec === 'keep' ? 'active-keep' : ''}" data-dec-id="hair:${esc(h.code)}" data-dec-val="keep">↺ Keep Current</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderHairsTab() {
    const stagedCount = [...catalog.femaleHairs, ...catalog.maleHairs].filter(h => h.blender).length;
    return `
      <div class="bc-subbar">
        <span><strong>Phase 1 · Hairstyles (20 cuts)</strong> — Compare Current Procedural vs. Staged Blender 5.3 Candidates vs. Reference Targets.</span>
        <span>Staged in Blender: <strong>${stagedCount} / 20</strong></span>
      </div>
      <h3 class="bc-section-title">Female Hairstyles (F01–F10) <span class="bc-badge">woman · girl</span></h3>
      <div class="bc-hair-list">${catalog.femaleHairs.map(renderHairRow).join('')}</div>
      <h3 class="bc-section-title">Male Hairstyles (M01–M10) <span class="bc-badge">man · boy</span></h3>
      <div class="bc-hair-list">${catalog.maleHairs.map(renderHairRow).join('')}</div>
    `;
  }

  function renderOutfitSwapsTab() {
    const swaps = catalog.outfitSwaps ?? [];
    if (!swaps.length) {
      return `<div class="bc-subbar">No swap reference dataset loaded (<code>.preview/genshin-human-ref/compare-data.js</code> not present). Use the <strong>All 35 Outfits</strong> tab to inspect Phase 2 Blender outfits.</div>`;
    }
    const approved = swaps.filter(o => decisions[`outfit:${o.id}`] === 'approve').length;
    const kept = swaps.filter(o => decisions[`outfit:${o.id}`] === 'keep').length;
    return `
      <div class="bc-subbar">
        <span><strong>Phase 2 · 12 Proposed Outfit Swaps</strong> — Replace redundant plain recolors with layered Blender outfits.</span>
        <span>Reviewed: <strong>${approved} approved</strong> · <strong>${kept} keep-current</strong> · ${swaps.length - approved - kept} undecided</span>
      </div>
      <div class="bc-swap-list">
        ${swaps.map(o => {
          const dec = decisions[`outfit:${o.id}`] || '';
          const decCls = dec === 'approve' ? 'dec-approve' : dec === 'keep' ? 'dec-keep' : '';
          const hasBlender = Boolean(o.blender);
          const hasBlendSrc = Boolean(o.sourceBlend);
          const bodies = stagedBodies(o);
          const primaryBody = bodies.includes(o.sampleBody) ? o.sampleBody : bodies[0];
          const busy = exportingKey === `outfit:${o.id}`;
          return `
            <div class="bc-swap-row ${decCls}">
              <div class="bc-col">
                <div class="bc-head">
                  <span class="bc-badge swap">SWAP OUT</span>
                  <span class="bc-mono">${esc(o.id)}</span>
                </div>
                <div class="bc-thumb-box" ${o.currentImg ? `data-zoom-title="${esc(o.label)} (${esc(o.id)})" data-zoom-url="${esc(o.currentImg)}"` : ''}>
                  ${o.currentImg
                    ? `<img loading="lazy" src="${esc(o.currentImg)}" alt="${esc(o.label)}">`
                    : `<div class="bc-empty-thumb">${esc(o.label)}</div>`}
                </div>
                <strong>${esc(o.label)}</strong>
                <div class="bc-note">${esc(o.swap.outReason)}</div>
                <div class="bc-tags">${o.bodies.map(b => `<span class="bc-badge body">${b}</span>`).join('')}</div>
                <div class="bc-actions">
                  <button type="button" class="bc-btn" data-load-outfit="${esc(o.id)}" data-body="${esc(o.sampleBody)}" data-source="current">Current 3D</button>
                </div>
              </div>

              <div class="bc-col bc-col-blender">
                <div class="bc-head">
                  <span class="bc-badge ${hasBlender ? 'staged' : 'unbuilt'}">${hasBlender ? 'BLENDER STAGED' : (hasBlendSrc ? 'BLEND READY' : 'NOT BUILT YET')}</span>
                  ${hasBlender ? `<span class="bc-mono">${o.blender.triangles.toLocaleString()} tris</span>` : ''}
                </div>
                <strong>${esc(o.swap.inTitle)}</strong>
                <div class="bc-note">${esc(o.swap.inWhy)}</div>
                ${hasBlender
                  ? (o.blender.renders?.woman && o.blender.renders?.man
                    ? `<div class="bc-note" style="margin:4px 0 2px"><strong>Female (woman)</strong></div>
                       ${renderTurnaroundStrip(o.blender.renders, 'woman', `Blender · ${o.id} (woman)`)}
                       <div class="bc-note" style="margin:6px 0 2px"><strong>Male (man)</strong></div>
                       ${renderTurnaroundStrip(o.blender.renders, 'man', `Blender · ${o.id} (man)`)}`
                    : renderTurnaroundStrip(o.blender.renders, o.sampleBody, `Blender · ${o.id}`))
                  : `<div class="bc-scaffold-hint">
                      <code>npm run blender:new-outfit -- --outfit ${esc(o.id)}</code>
                      <code>npm run blender:export-outfit -- --outfit ${esc(o.id)}</code>
                    </div>`}
                <div class="bc-actions">
                  ${primaryBody ? `
                    <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(o.id)}" data-body="${esc(primaryBody)}" data-source="side-by-side">Side-by-Side 3D</button>
                    ${renderBodyButtons(o, 'outfit')}
                  ` : ''}
                  ${hasBlendSrc ? `
                    <button type="button" class="bc-btn" data-export-kind="outfit" data-export-id="${esc(o.id)}" ${busy ? 'disabled' : ''}>${busy ? 'Exporting…' : '↻ Re-export'}</button>
                  ` : ''}
                </div>
              </div>

              <div class="bc-col">
                <div class="bc-head"><span class="bc-badge keep">TARGET REFERENCES</span></div>
                <div class="bc-refs">
                  ${o.swap.refs.map(r => `
                    <div class="bc-ref-chip" data-zoom-title="${esc(r.label)}" data-zoom-url="${esc(r.url)}">
                      <img loading="lazy" src="${esc(r.url)}" alt="${esc(r.label)}">
                      <span>${esc(r.label)}</span>
                    </div>
                  `).join('')}
                </div>
                <div class="bc-dec-bar">
                  <button type="button" class="bc-dec ${dec === 'approve' ? 'active-approve' : ''}" data-dec-id="outfit:${esc(o.id)}" data-dec-val="approve">✓ Approve Swap</button>
                  <button type="button" class="bc-dec ${dec === 'keep' ? 'active-keep' : ''}" data-dec-id="outfit:${esc(o.id)}" data-dec-val="keep">↺ Keep Current</button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderAll35Tab() {
    const list = (catalog.outfits ?? []).filter(o => {
      if (filterAction !== 'all' && o.action !== filterAction) return false;
      if (filterBody !== 'all' && !(o.blender ? stagedBodies(o) : o.bodies).includes(filterBody)) return false;
      if (filterBlender === 'staged' && !o.blender) return false;
      if (filterBlender === 'unbuilt' && o.blender) return false;
      return true;
    });
    return `
      <div class="bc-subbar">
        <span>Showing <strong>${list.length}</strong> of ${catalog.outfits.length} outfits</span>
        <div class="bc-filters">
          <select id="bc-f-action">
            <option value="all" ${filterAction === 'all' ? 'selected' : ''}>Action: All</option>
            <option value="swap" ${filterAction === 'swap' ? 'selected' : ''}>Proposed Swaps</option>
            <option value="keep" ${filterAction === 'keep' ? 'selected' : ''}>Keep / Refine</option>
          </select>
          <select id="bc-f-body">
            <option value="all" ${filterBody === 'all' ? 'selected' : ''}>Body: All</option>
            <option value="woman" ${filterBody === 'woman' ? 'selected' : ''}>Woman</option>
            <option value="man" ${filterBody === 'man' ? 'selected' : ''}>Man</option>
            <option value="boy" ${filterBody === 'boy' ? 'selected' : ''}>Boy</option>
            <option value="girl" ${filterBody === 'girl' ? 'selected' : ''}>Girl</option>
          </select>
          <select id="bc-f-blender">
            <option value="all" ${filterBlender === 'all' ? 'selected' : ''}>Blender: All</option>
            <option value="staged" ${filterBlender === 'staged' ? 'selected' : ''}>Has Blender Candidate</option>
            <option value="unbuilt" ${filterBlender === 'unbuilt' ? 'selected' : ''}>Not Built Yet</option>
          </select>
        </div>
      </div>
      <div class="bc-outfit-grid">
        ${list.map(o => {
          const bodies = o.blender ? stagedBodies(o) : o.bodies;
          const loadBody = filterBody !== 'all' ? filterBody
            : bodies.includes(o.sampleBody) ? o.sampleBody : bodies[0];
          const renderBody = resolveBlenderRenderBody(o.blender?.renders, loadBody);
          const thumb = (renderBody && (o.blender?.renders?.[renderBody]?.['three-quarter'] || o.blender?.renders?.[renderBody]?.front))
            || o.currentImg;
          return `
            <div class="bc-outfit-card ${o.blender ? 'is-staged' : ''}">
              <div class="bc-thumb-box" ${thumb ? `data-zoom-title="${esc(o.label)} (${esc(o.id)} · ${esc(renderBody || o.sampleBody)})" data-zoom-url="${esc(thumb)}"` : ''}>
                ${thumb ? `<img loading="lazy" src="${esc(thumb)}" alt="${esc(o.label)}">` : `<div class="bc-empty-thumb">${esc(o.id)}</div>`}
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(o.label)}</strong>
                  <span class="bc-badge ${o.blender ? 'staged' : o.action}">${o.blender ? 'BLENDER' : esc(o.action.toUpperCase())}</span>
                </div>
                <span class="bc-mono">${esc(o.id)} · ${bodies.join('/')}</span>
                <div class="bc-tags">
                  ${o.adultOnly ? `<span class="bc-badge refine">ADULT ONLY</span>` : ''}
                  ${o.hasSeatedDrape ? `<span class="bc-badge keep">SEATED DRAPE</span>` : ''}
                  ${o.blenderSupportsBags && o.kind === 'streetwear' ? `<span class="bc-badge body">ALL BAGS</span>` : ''}
                </div>
                <div class="bc-actions">
                  ${o.blender
                    ? `<button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(o.id)}" data-body="${esc(loadBody)}" data-source="blender">Blender 3D</button>
                       <button type="button" class="bc-btn" data-load-outfit="${esc(o.id)}" data-body="${esc(loadBody)}" data-source="side-by-side">Compare 3D</button>`
                    : `<button type="button" class="bc-btn" data-load-outfit="${esc(o.id)}" data-body="${esc(loadBody)}" data-source="current">Current 3D</button>`}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderStaffTab() {
    const allStaff = catalog.staff ?? [];
    const cities = [...new Set(allStaff.map(s => s.city))];
    const roles = [...new Map(allStaff.map(s => [s.role, s.roleLabel || s.role])).entries()];
    const stagedCount = allStaff.filter(s => s.blender).length;
    const list = allStaff.filter(s => {
      if (filterStaffCity !== 'all' && s.city !== filterStaffCity) return false;
      if (filterStaffRole !== 'all' && s.role !== filterStaffRole) return false;
      if (filterStaffHat === 'hat' && !s.hasHat) return false;
      if (filterStaffHat === 'no-hat' && s.hasHat) return false;
      if (filterStaffBlender === 'staged' && !s.blender) return false;
      if (filterStaffBlender === 'unbuilt' && s.blender) return false;
      return true;
    });

    return `
      <div class="bc-subbar">
        <span><strong>Phase 2 · Staff Uniforms (${allStaff.length})</strong> — Showing <strong>${list.length}</strong> · Staged: <strong>${stagedCount} / ${allStaff.length}</strong></span>
        <div class="bc-filters">
          <select id="bc-f-staff-city">
            <option value="all" ${filterStaffCity === 'all' ? 'selected' : ''}>City: All (12)</option>
            ${cities.map(c => `<option value="${esc(c)}" ${filterStaffCity === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select id="bc-f-staff-role">
            <option value="all" ${filterStaffRole === 'all' ? 'selected' : ''}>Role: All (7)</option>
            ${roles.map(([k, lbl]) => `<option value="${esc(k)}" ${filterStaffRole === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
          </select>
          <select id="bc-f-staff-hat">
            <option value="all" ${filterStaffHat === 'all' ? 'selected' : ''}>Hat: All</option>
            <option value="hat" ${filterStaffHat === 'hat' ? 'selected' : ''}>With Hat</option>
            <option value="no-hat" ${filterStaffHat === 'no-hat' ? 'selected' : ''}>No Hat</option>
          </select>
          <select id="bc-f-staff-blender">
            <option value="all" ${filterStaffBlender === 'all' ? 'selected' : ''}>Blender: All</option>
            <option value="staged" ${filterStaffBlender === 'staged' ? 'selected' : ''}>Staged Only</option>
            <option value="unbuilt" ${filterStaffBlender === 'unbuilt' ? 'selected' : ''}>Not Built Yet</option>
          </select>
        </div>
      </div>
      <div class="bc-swap-list">
        ${list.map(s => {
          const dec = decisions[`staff:${s.id}`] || '';
          const decCls = dec === 'approve' ? 'dec-approve' : dec === 'keep' ? 'dec-keep' : '';
          const hasBlender = Boolean(s.blender);
          const hasBlendSrc = Boolean(s.sourceBlend);
          const busy = exportingKey === `staff:${s.id}`;
          const cutLabel = s.blender?.cut || '';
          const hatBadge = s.hasHat ? s.hat : 'No Hat';
          return `
            <div class="bc-swap-row ${decCls}">
              <div class="bc-col">
                <div class="bc-head">
                  <strong>${esc(s.city)} · ${esc(s.roleLabel || s.role)}</strong>
                  <span class="bc-badge ${hasBlender ? 'staged' : 'unbuilt'}">${hasBlender ? 'BLENDER STAGED' : (hasBlendSrc ? 'BLEND READY' : 'NOT BUILT YET')}</span>
                </div>
                <div class="bc-tags">
                  <span class="bc-badge body">${esc(s.id)}</span>
                  ${cutLabel ? `<span class="bc-badge">${esc(cutLabel)}</span>` : ''}
                  <span class="bc-badge">${esc(hatBadge)}</span>
                </div>
                ${hasBlender && s.blender.triangles ? `<div class="bc-mono" style="margin-top:6px">${s.blender.triangles.toLocaleString()} tris · ${s.blender.vertices?.toLocaleString() ?? ''} verts</div>` : ''}
                <div class="bc-actions" style="margin-top:8px">
                  ${hasBlender ? `
                    <button type="button" class="bc-btn btn-primary" data-load-staff-city="${esc(s.city)}" data-load-staff-role="${esc(s.role)}" data-body="woman" data-source="side-by-side">Side-by-Side 3D</button>
                    <button type="button" class="bc-btn" data-load-staff-city="${esc(s.city)}" data-load-staff-role="${esc(s.role)}" data-body="woman" data-source="blender">Woman 3D</button>
                    <button type="button" class="bc-btn" data-load-staff-city="${esc(s.city)}" data-load-staff-role="${esc(s.role)}" data-body="man" data-source="blender">Man 3D</button>
                  ` : `
                    <button type="button" class="bc-btn" data-load-staff-city="${esc(s.city)}" data-load-staff-role="${esc(s.role)}" data-body="woman" data-source="current">Current 3D</button>
                  `}
                  ${hasBlendSrc ? `
                    <button type="button" class="bc-btn" data-export-kind="staff" data-export-id="${esc(s.id)}" ${busy ? 'disabled' : ''}>${busy ? 'Exporting…' : '↻ Re-export'}</button>
                  ` : ''}
                </div>
                <div class="bc-dec-bar">
                  <button type="button" class="bc-dec ${dec === 'approve' ? 'active-approve' : ''}" data-dec-id="staff:${esc(s.id)}" data-dec-val="approve">✓ Approve</button>
                  <button type="button" class="bc-dec ${dec === 'keep' ? 'active-keep' : ''}" data-dec-id="staff:${esc(s.id)}" data-dec-val="keep">↺ Keep Current</button>
                </div>
              </div>

              <div class="bc-col bc-col-blender">
                <div class="bc-head"><span class="bc-badge body">WOMAN (4-ANGLE EEVEE)</span></div>
                ${hasBlender && s.blender.renders?.woman
                  ? renderTurnaroundStrip(s.blender.renders, 'woman', `Staff · ${s.id} (woman)`)
                  : `<div class="bc-scaffold-hint"><code>npm run blender:export-staff -- --city ${esc(s.city)} --role ${esc(s.role)}</code></div>`}
              </div>

              <div class="bc-col bc-col-blender">
                <div class="bc-head"><span class="bc-badge body">MAN (4-ANGLE EEVEE)</span></div>
                ${hasBlender && s.blender.renders?.man
                  ? renderTurnaroundStrip(s.blender.renders, 'man', `Staff · ${s.id} (man)`)
                  : `<div class="bc-scaffold-hint"><code>npm run blender:export-staff -- --role ${esc(s.role)} --sidecar</code></div>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderUpgradesTab() {
    const diags = catalog.diagnostics ?? [];
    if (!diags.length) {
      return `<div class="bc-subbar">No diagnostics reference dataset found.</div>`;
    }
    return `
      <div class="bc-subbar">
        <span><strong>Phase 3 · 4 Structural Model Upgrades</strong> — Current Procedural vs. <strong>Latest Blender 5.3</strong> vs. Target Reference (SeatedDrape v2, Decoupled Bags, Adult-Only Suits, Footwear Variety).</span>
      </div>
      <div class="bc-diag-grid">
        ${diags.map(d => {
          const hasBl = Boolean(d.blenderUrl);
          const lbl = d.blenderLoad?.btnLabel || 'View Blender 3D';
          const extraAttrs = [
            d.blenderLoad?.actionId ? `data-action-id="${esc(d.blenderLoad.actionId)}"` : '',
            typeof d.blenderLoad?.time === 'number' ? `data-action-time="${esc(d.blenderLoad.time)}"` : '',
            d.blenderLoad?.bagId ? `data-bag-id="${esc(d.blenderLoad.bagId)}"` : '',
          ].filter(Boolean).join(' ');
          const loadBtn = d.blenderLoad
            ? (d.blenderLoad.kind === 'hair'
              ? `<button type="button" class="bc-btn btn-primary" data-load-hair="${esc(d.blenderLoad.code)}" data-body="${esc(d.blenderLoad.body)}" data-source="blender" ${extraAttrs}>${esc(lbl)}</button>`
              : `<button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(d.blenderLoad.outfitId)}" data-body="${esc(d.blenderLoad.body)}" data-source="blender" ${extraAttrs}>${esc(lbl)}</button>`)
            : '';
          return `
            <div class="bc-diag-card">
              <div class="bc-head">
                <h3>${esc(d.title)}</h3>
                ${hasBl ? `<span class="bc-badge staged">BLENDER LATEST</span>` : ''}
              </div>
              <span class="bc-mono">${esc(d.file)}</span>
              <div class="bc-diag-pair ${hasBl ? 'has-blender' : ''}">
                ${d.beforeUrl ? `
                  <div class="bc-diag-shot" data-zoom-title="${esc(d.beforeCap)}" data-zoom-url="${esc(d.beforeUrl)}">
                    <img loading="lazy" src="${esc(d.beforeUrl)}" alt="${esc(d.beforeCap)}">
                    <span>${esc(d.beforeCap)}</span>
                  </div>
                ` : ''}
                ${hasBl ? `
                  <div class="bc-diag-shot is-blender" data-zoom-title="${esc(d.blenderCap)}" data-zoom-url="${esc(d.blenderUrl)}">
                    <img loading="lazy" src="${esc(d.blenderUrl)}" alt="${esc(d.blenderCap)}">
                    <span>${esc(d.blenderCap)}</span>
                  </div>
                ` : ''}
                ${d.afterUrl ? `
                  <div class="bc-diag-shot" data-zoom-title="${esc(d.afterCap)}" data-zoom-url="${esc(d.afterUrl)}">
                    <img loading="lazy" src="${esc(d.afterUrl)}" alt="${esc(d.afterCap)}">
                    <span>${esc(d.afterCap)}</span>
                  </div>
                ` : ''}
              </div>
              <p class="bc-note"><strong>Problem:</strong> ${esc(d.problem)}</p>
              <p class="bc-note"><strong>Blender / Target Fix:</strong> ${esc(d.fix)}</p>
              ${loadBtn ? `<div class="bc-actions">${loadBtn}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPhase3Tab() {
    const p3 = catalog.phase3;
    if (!p3) {
      return `<div class="bc-subbar">No Phase 3 upgrade data available yet.</div>`;
    }
    const c = p3.counts;
    const show = (key) => phase3Section === 'all' || phase3Section === key;

    return `
      <div class="bc-subbar">
        <span>
          <strong>Phase 3 · Model Upgrades &amp; Polish</strong> —
          <strong>${c.seatedOutfits}</strong> ANPM v2 SeatedDrape skirts ·
          <strong>${c.footwearUpgrades}</strong> new footwear silhouettes ·
          <strong>${c.decoupledStreetwear}</strong> decoupled streetwear bags (${c.totalBagOutfits}/35) ·
          <strong>${c.adultOnlySuits}</strong> adult-only suits
        </span>
        <div class="bc-p3-pills" role="group" aria-label="Phase 3 section filter">
          <button type="button" class="bc-btn ${phase3Section === 'all' ? 'btn-primary' : ''}" data-p3-sec="all">All (4)</button>
          <button type="button" class="bc-btn ${phase3Section === 'seated' ? 'btn-primary' : ''}" data-p3-sec="seated">Seated Skirts (${c.seatedCards})</button>
          <button type="button" class="bc-btn ${phase3Section === 'footwear' ? 'btn-primary' : ''}" data-p3-sec="footwear">Footwear (${c.footwearUpgrades})</button>
          <button type="button" class="bc-btn ${phase3Section === 'bags' ? 'btn-primary' : ''}" data-p3-sec="bags">Streetwear Bags (${p3.bagDecoupling.length})</button>
          <button type="button" class="bc-btn ${phase3Section === 'suits' ? 'btn-primary' : ''}" data-p3-sec="suits">Adult-Only Suits (${c.adultOnlySuits})</button>
        </div>
      </div>

      ${show('seated') ? `
        <h3 class="bc-section-title">1. ANPM v2 Seated Skirt Drape <span class="bc-badge keep">${c.seatedOutfits} SKIRTS · 3-FRAME MORPH</span></h3>
        <p class="bc-note" style="margin-bottom:10px">Baked 3-frame <code>SeatedDrape</code> morph targets (<code>30° / 60° / 90°</code> thigh pitch) so midi skirts wrap over knees onto the bench, short skirts rest flush across the lap, and morphs reset cleanly to <code>0</code> on <code>Walk</code>.</p>
        <div class="bc-p3-grid">
          ${p3.seatedDrape.map(item => `
            <div class="bc-p3-card">
              <div class="bc-thumb-box" ${item.previewUrl ? `data-zoom-title="SeatedDrape · ${esc(item.label)} (${esc(item.body)})" data-zoom-url="${esc(item.previewUrl)}"` : ''}>
                ${item.previewUrl ? `<img loading="lazy" src="${esc(item.previewUrl)}" alt="${esc(item.label)} seated">` : `<div class="bc-empty-thumb">${esc(item.outfitId)}</div>`}
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(item.label)}</strong>
                  <span class="bc-badge ${item.hasSeatedDrape ? 'keep' : 'unbuilt'}">${item.hasSeatedDrape ? 'v2 DRAPE' : 'v1'}</span>
                </div>
                <span class="bc-mono">${esc(item.outfitId)} · ${esc(item.body)}</span>
                <p class="bc-note">${esc(item.style)}</p>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="blender" data-action-id="Sit" data-action-time="4" data-bag-id="purse-left">Sit 3D (4s)</button>
                  <button type="button" class="bc-btn" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="blender" data-action-id="Walk">Walk 3D</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${show('footwear') ? `
        <h3 class="bc-section-title">2. Footwear &amp; Sock Silhouette Variety <span class="bc-badge staged">${c.footwearUpgrades} UPGRADED SILHOUETTES</span></h3>
        <p class="bc-note" style="margin-bottom:10px">Replaced repetitive white low-top sneakers with distinct commuter footwear silhouettes: suede Derby loafers, Mary Jane strap loafers, outdoor lug-sole trail boots, wheat work boots, and oxblood Chelsea ankle boots.</p>
        <div class="bc-p3-wide-grid">
          ${p3.footwearUpgrades.map(item => `
            <div class="bc-p3-card">
              <div class="bc-p3-pair">
                <div class="bc-thumb-box" ${item.closeupUrl ? `data-zoom-title="Footwear close-up · ${esc(item.label)}" data-zoom-url="${esc(item.closeupUrl)}"` : ''}>
                  ${item.closeupUrl ? `<img loading="lazy" src="${esc(item.closeupUrl)}" alt="${esc(item.label)} footwear closeup">` : `<div class="bc-empty-thumb">Close-up</div>`}
                </div>
                <div class="bc-thumb-box" ${item.fullUrl ? `data-zoom-title="Full outfit · ${esc(item.label)}" data-zoom-url="${esc(item.fullUrl)}"` : ''}>
                  ${item.fullUrl ? `<img loading="lazy" src="${esc(item.fullUrl)}" alt="${esc(item.label)} full">` : `<div class="bc-empty-thumb">Full</div>`}
                </div>
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(item.label)}</strong>
                  <span class="bc-badge staged">${esc(item.body)}</span>
                </div>
                <span class="bc-mono">${esc(item.outfitId)}</span>
                <p class="bc-note"><strong>Before:</strong> ${esc(item.beforeStyle)}</p>
                <p class="bc-note"><strong>After:</strong> ${esc(item.afterStyle)}</p>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="blender">Blender 3D</button>
                  <button type="button" class="bc-btn" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="side-by-side">Compare 3D</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${show('bags') ? `
        <h3 class="bc-section-title">3. Decoupled Modular Bags + Layer-5 Clearance <span class="bc-badge body">ALL 35 OUTFITS · 11 BAGS</span></h3>
        <p class="bc-note" style="margin-bottom:10px">Unlocked all 11 modular bags across all 10 Streetwear outfits with harmonized leather/canvas tints and automatic Layer-5 surface clearance so straps sit cleanly outside chunky coats, trench lapels, hoodies, and scarves.</p>
        <div class="bc-p3-grid">
          ${p3.bagDecoupling.map(item => `
            <div class="bc-p3-card">
              <div class="bc-thumb-box" ${item.previewUrl ? `data-zoom-title="${esc(item.label)} + ${esc(item.bagLabel)}" data-zoom-url="${esc(item.previewUrl)}"` : ''}>
                ${item.previewUrl ? `<img loading="lazy" src="${esc(item.previewUrl)}" alt="${esc(item.label)} + ${esc(item.bagId)}">` : `<div class="bc-empty-thumb">${esc(item.bagId)}</div>`}
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(item.label)}</strong>
                  <span class="bc-badge body">${esc(item.bagId)}</span>
                </div>
                <span class="bc-mono"><span class="bc-color-dot" style="background:${esc(item.bagColorHex)}"></span>${esc(item.bagLabel)} · ${esc(item.bagColorHex)}</span>
                <p class="bc-note">${esc(item.note)}</p>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="blender" data-bag-id="${esc(item.bagId)}" data-action-id="Walk">Test Bag 3D</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${show('suits') ? `
        <h3 class="bc-section-title">4. Age-Gated Adult Suits &amp; Tailored Trench <span class="bc-badge refine">5 ADULT-ONLY SETS</span></h3>
        <p class="bc-note" style="margin-bottom:10px">Restricted formal business suits and tailored adult trench coats to <code>woman</code> and <code>man</code> (pruned stale child variants and excluded from <code>boy</code> / <code>girl</code> random passenger rolls).</p>
        <div class="bc-p3-wide-grid">
          ${p3.adultOnlySuits.map(item => `
            <div class="bc-p3-card">
              <div class="bc-p3-pair">
                <div class="bc-thumb-box" ${item.womanUrl ? `data-zoom-title="${esc(item.label)} (woman)" data-zoom-url="${esc(item.womanUrl)}"` : ''}>
                  ${item.womanUrl ? `<img loading="lazy" src="${esc(item.womanUrl)}" alt="${esc(item.label)} woman">` : `<div class="bc-empty-thumb">Woman</div>`}
                </div>
                <div class="bc-thumb-box" ${item.manUrl ? `data-zoom-title="${esc(item.label)} (man)" data-zoom-url="${esc(item.manUrl)}"` : ''}>
                  ${item.manUrl ? `<img loading="lazy" src="${esc(item.manUrl)}" alt="${esc(item.label)} man">` : `<div class="bc-empty-thumb">Man</div>`}
                </div>
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(item.label)}</strong>
                  <span class="bc-badge refine">ADULT ONLY</span>
                </div>
                <span class="bc-mono">${esc(item.outfitId)} · allowed: ${item.allowedBodies.join('/')} · excluded: ${item.excludedBodies.join('/')}</span>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="woman" data-source="blender">Woman 3D</button>
                  <button type="button" class="bc-btn" data-load-outfit="${esc(item.outfitId)}" data-body="man" data-source="blender">Man 3D</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
  }

  function render() {
    if (!container) return;
    if (!catalog) {
      container.innerHTML = `<div class="bc-subbar">Loading Blender &amp; reference comparison catalog…</div>`;
      return;
    }
    const st = catalog.status;
    const blenderText = st.blender?.available
      ? `Blender ${st.blender.version}`
      : 'Blender not detected';

    let bodyHtml = '';
    if (activeTab === 'hairs') bodyHtml = renderHairsTab();
    else if (activeTab === 'swaps') bodyHtml = renderOutfitSwapsTab();
    else if (activeTab === 'all35') bodyHtml = renderAll35Tab();
    else if (activeTab === 'staff') bodyHtml = renderStaffTab();
    else if (activeTab === 'phase3') bodyHtml = renderPhase3Tab();
    else bodyHtml = renderUpgradesTab();

    const staffCount = (catalog.staff ?? []).length;

    container.innerHTML = `
      <div class="bc-toolbar">
        <div class="bc-tabs" role="tablist">
          <button type="button" class="bc-tab ${activeTab === 'hairs' ? 'active' : ''}" data-bc-tab="hairs">Phase 1 · Hairstyles (20)</button>
          <button type="button" class="bc-tab ${activeTab === 'swaps' ? 'active' : ''}" data-bc-tab="swaps">Phase 2 · Outfit Swaps (${catalog.outfitSwaps.length})</button>
          <button type="button" class="bc-tab ${activeTab === 'all35' ? 'active' : ''}" data-bc-tab="all35">All 35 Outfits</button>
          <button type="button" class="bc-tab ${activeTab === 'staff' ? 'active' : ''}" data-bc-tab="staff">Staff Uniforms (${staffCount})</button>
          <button type="button" class="bc-tab ${activeTab === 'phase3' ? 'active' : ''}" data-bc-tab="phase3">Phase 3 · Polish &amp; Upgrades</button>
          <button type="button" class="bc-tab ${activeTab === 'upgrades' ? 'active' : ''}" data-bc-tab="upgrades">Model Upgrades (${catalog.diagnostics.length})</button>
        </div>
        <div class="bc-tools-right">
          <span class="status-pill ${st.blender?.available && st.templatesReady ? 'ready' : 'batch'}">${esc(blenderText)} · ${st.stagedCounts.hairs}H / ${st.stagedCounts.outfits}O / ${st.stagedCounts.staff ?? 0}S staged</span>
          <button type="button" id="bc-refresh" class="bc-btn">↻ Refresh</button>
          <button type="button" id="bc-export-decisions" class="bc-btn">⬇ Decisions JSON</button>
        </div>
      </div>
      <div class="bc-body">${bodyHtml}</div>
    `;

    // Bind events
    container.querySelectorAll('[data-bc-tab]').forEach(btn => {
      btn.onclick = () => {
        activeTab = btn.dataset.bcTab;
        render();
      };
    });
    container.querySelectorAll('[data-p3-sec]').forEach(btn => {
      btn.onclick = () => {
        phase3Section = btn.dataset.p3Sec;
        render();
      };
    });
    const refreshBtn = container.querySelector('#bc-refresh');
    if (refreshBtn) refreshBtn.onclick = () => refresh().catch(console.error);

    const exportBtn = container.querySelector('#bc-export-decisions');
    if (exportBtn) {
      exportBtn.onclick = () => {
        const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), decisions }, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'blender-human-compare-decisions.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
    }

    const fAct = container.querySelector('#bc-f-action');
    if (fAct) fAct.onchange = () => { filterAction = fAct.value; render(); };
    const fBody = container.querySelector('#bc-f-body');
    if (fBody) fBody.onchange = () => { filterBody = fBody.value; render(); };
    const fBl = container.querySelector('#bc-f-blender');
    if (fBl) fBl.onchange = () => { filterBlender = fBl.value; render(); };
    const fSCity = container.querySelector('#bc-f-staff-city');
    if (fSCity) fSCity.onchange = () => { filterStaffCity = fSCity.value; render(); };
    const fSRole = container.querySelector('#bc-f-staff-role');
    if (fSRole) fSRole.onchange = () => { filterStaffRole = fSRole.value; render(); };
    const fSHat = container.querySelector('#bc-f-staff-hat');
    if (fSHat) fSHat.onchange = () => { filterStaffHat = fSHat.value; render(); };
    const fSBl = container.querySelector('#bc-f-staff-blender');
    if (fSBl) fSBl.onchange = () => { filterStaffBlender = fSBl.value; render(); };

    container.querySelectorAll('[data-zoom-url]').forEach(el => {
      el.onclick = () => openLightbox(el.dataset.zoomTitle || 'Preview', el.dataset.zoomUrl);
    });
    container.querySelectorAll('[data-dec-id]').forEach(btn => {
      btn.onclick = () => setDecision(btn.dataset.decId, btn.dataset.decVal);
    });
    container.querySelectorAll('[data-export-kind]').forEach(btn => {
      btn.onclick = () => triggerExport(btn.dataset.exportKind, btn.dataset.exportId);
    });
    container.querySelectorAll('[data-load-hair]').forEach(btn => {
      btn.onclick = () => {
        const code = btn.dataset.loadHair;
        const idx = parseInt(code.slice(1), 10) - 1;
        onLoadInStudio?.({
          kind: 'hair',
          code,
          body: btn.dataset.body || (code.startsWith('M') ? 'man' : 'woman'),
          cutIndex: idx,
          source: btn.dataset.source || 'side-by-side',
        });
      };
    });
    container.querySelectorAll('[data-load-outfit]').forEach(btn => {
      btn.onclick = () => {
        onLoadInStudio?.({
          kind: 'outfit',
          outfitId: btn.dataset.loadOutfit,
          body: btn.dataset.body || 'woman',
          source: btn.dataset.source || 'side-by-side',
          actionId: btn.dataset.actionId || undefined,
          time: btn.dataset.actionTime !== undefined ? Number(btn.dataset.actionTime) : undefined,
          bagId: btn.dataset.bagId || undefined,
        });
      };
    });
    container.querySelectorAll('[data-load-staff-city]').forEach(btn => {
      btn.onclick = () => {
        onLoadInStudio?.({
          kind: 'staff',
          city: btn.dataset.loadStaffCity,
          role: btn.dataset.loadStaffRole,
          body: btn.dataset.body || 'woman',
          source: btn.dataset.source || 'side-by-side',
        });
      };
    });
  }

  return {
    refresh,
    render,
    getCatalog: () => catalog,
    setTab(tab) {
      activeTab = tab;
      render();
    },
  };
}
