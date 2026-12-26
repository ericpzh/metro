/** Catalogue & Workbench board for /trains.html */

export function createWorkbenchController({ onSelectPart, onExportPart, onInspectPart, onPromotePart, openModal }) {
  let catalog = null;
  let activeStock = 'ALL';

  const gridEl = document.getElementById('wb-grid');
  const filterBar = document.getElementById('wb-stock-filter');
  const navPill = document.getElementById('wb-nav-pill');

  filterBar.addEventListener('click', e => {
    const btn = e.target.closest('button[data-wb-stock]');
    if (!btn) return;
    activeStock = btn.dataset.wbStock;
    for (const b of filterBar.querySelectorAll('button')) b.classList.toggle('active', b === btn);
    render();
  });

  function setCatalog(data) {
    catalog = data;
    navPill.textContent = String(data?.parts?.length || 0);
    render();
  }

  function render() {
    if (!catalog) return;
    const parts = (catalog.parts || []).filter(p => {
      if (activeStock === 'ALL') return true;
      if (activeStock === 'SHARED') return !p.stock;
      return p.stock === activeStock;
    });

    gridEl.innerHTML = '';
    const stagingParts = catalog.staging?.parts || {};
    const promotedParts = catalog.promoted?.parts || {};
    const bust = encodeURIComponent(catalog.staging?.updatedAt || Date.now());

    for (const p of parts) {
      const st = stagingParts[p.slug];
      const pr = promotedParts[p.slug];
      const renders = Object.entries(st?.renders || {});
      const vOk = st?.validation && Object.values(st.validation).every(v => (v.errors || 0) === 0 && (v.warnings || 0) === 0);

      const card = document.createElement('div');
      card.className = 'wb-card';

      const thumbDiv = document.createElement('div');
      thumbDiv.className = 'wb-thumbs' + (renders.length === 1 ? ' single' : '');
      if (renders.length > 0) {
        for (const [viewName, relPath] of renders.slice(0, 2)) {
          const img = document.createElement('img');
          img.loading = 'lazy';
          img.src = `/train-blender-staging/${encodeURI(relPath)}?v=${bust}`;
          img.title = `${p.slug} — ${viewName}`;
          img.onclick = () => openModal(`${p.slug} · ${viewName}`, `<img class="preview-big" src="${img.src}" alt="">`);
          thumbDiv.appendChild(img);
        }
      } else {
        const ph = document.createElement('div');
        ph.className = 'wb-placeholder';
        ph.textContent = `${p.blendRel} (click ↻ Export to render preview)`;
        thumbDiv.appendChild(ph);
      }
      card.appendChild(thumbDiv);

      const body = document.createElement('div');
      body.className = 'wb-body';
      const triH = st?.tiers?.high?.triangles;
      const triB = st?.tiers?.balanced?.triangles;
      const triL = st?.tiers?.low?.triangles;
      const doors = st?.tiers?.high?.doors || 0;

      body.innerHTML = `
        <div class="wb-title">
          <span>${p.slug}</span>
          <span class="tag ${vOk ? 'ok' : ''}">${vOk ? 'glTF 0e/0w' : (p.hasBlend ? '.blend ready' : 'missing')}</span>
        </div>
        <div class="wb-tags">
          <span class="tag">${p.stock ? 'Type ' + p.stock : 'Shared'}</span>
          <span class="tag">${p.kind}</span>
          ${triH != null ? `<span class="tag">H ${triH.toLocaleString()}t</span>` : ''}
          ${triB != null ? `<span class="tag">B ${triB.toLocaleString()}t</span>` : ''}
          ${triL != null ? `<span class="tag">L ${triL.toLocaleString()}t</span>` : ''}
          ${doors ? `<span class="tag">${doors} doors</span>` : ''}
          ${pr ? `<span class="tag promoted">Promoted</span>` : ''}
        </div>
      `;

      const foot = document.createElement('div');
      foot.className = 'wb-foot';

      const bView = document.createElement('button');
      bView.type = 'button';
      bView.className = 'btn-primary';
      bView.textContent = '3D Studio';
      bView.onclick = () => onSelectPart(p);

      const bExp = document.createElement('button');
      bExp.type = 'button';
      bExp.textContent = '↻ Export';
      bExp.onclick = async () => {
        bExp.disabled = true;
        bExp.textContent = 'Exporting…';
        try { await onExportPart(p.slug); } finally { bExp.disabled = false; bExp.textContent = '↻ Export'; }
      };

      const bAudit = document.createElement('button');
      bAudit.type = 'button';
      bAudit.textContent = '🔍 Audit';
      bAudit.onclick = () => onInspectPart(p.slug);

      const bProm = document.createElement('button');
      bProm.type = 'button';
      bProm.textContent = '⬆';
      bProm.title = 'Promote GLB to Unity Generated/Models/';
      bProm.onclick = () => onPromotePart(p.slug);

      foot.append(bView, bExp, bAudit, bProm);
      body.appendChild(foot);
      card.appendChild(body);
      gridEl.appendChild(card);
    }
  }

  return { setCatalog, render };
}
