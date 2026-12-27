/** Catalogue & Workbench board for /trains.html */
import { msg } from '../studio-i18n.js';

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
    const hosted = Boolean(catalog.hosted);
    const stagingParts = catalog.staging?.parts || {};
    const promotedParts = catalog.promoted?.parts || {};
    const bust = encodeURIComponent(catalog.staging?.updatedAt || Date.now());

    for (const p of parts) {
      const st = stagingParts[p.slug];
      const pr = promotedParts[p.slug];
      const renders = Object.entries((hosted ? p.renders : st?.renders) || {});
      const vOk = hosted
        ? Boolean(p.hasUnityGlb || pr)
        : (st?.validation && Object.values(st.validation).every(v => (v.errors || 0) === 0 && (v.warnings || 0) === 0));

      const card = document.createElement('div');
      card.className = 'wb-card';

      const thumbDiv = document.createElement('div');
      thumbDiv.className = 'wb-thumbs' + (renders.length === 1 ? ' single' : '');
      if (renders.length > 0) {
        for (const [viewName, relPath] of renders.slice(0, 2)) {
          const img = document.createElement('img');
          img.loading = 'lazy';
          img.src = hosted
            ? `./train-previews/${encodeURI(relPath)}`
            : `./train-blender-staging/${encodeURI(relPath)}?v=${bust}`;
          img.alt = `${p.slug} — ${viewName}`;
          img.title = `${p.slug} — ${viewName}`;
          img.onclick = () => openModal(`${p.slug} · ${viewName}`, `<img class="preview-big" src="${img.src}" alt="">`);
          thumbDiv.appendChild(img);
        }
      } else {
        const ph = document.createElement('div');
        ph.className = 'wb-placeholder';
        ph.textContent = msg('trains_wb_placeholder', { file: p.blendRel });
        thumbDiv.appendChild(ph);
      }
      card.appendChild(thumbDiv);

      const body = document.createElement('div');
      body.className = 'wb-body';
      const triH = st?.tiers?.high?.triangles;
      const doors = st?.tiers?.high?.doors || 0;
      const kindLabel = msg(`trains_part_kind_${p.kind}`, null, p.kind);

      body.innerHTML = `
        <div class="wb-title">
          <span>${p.slug}</span>
          ${hosted
            ? (pr || p.hasUnityGlb ? `<span class="tag promoted">${msg('trains_wb_promoted')}</span>` : '')
            : `<span class="tag ${vOk ? 'ok' : ''}">${vOk ? 'glTF 0e/0w' : msg(p.hasBlend ? 'trains_wb_blend_ready' : 'trains_wb_missing')}</span>`}
        </div>
        <div class="wb-tags">
          <span class="tag">${p.stock ? msg('trains_wb_type', { stock: p.stock }) : msg('trains_stock_shared')}</span>
          <span class="tag">${kindLabel}</span>
          ${triH != null ? `<span class="tag">${msg('trains_wb_tier_h')} ${triH.toLocaleString()}</span>` : ''}
          ${doors ? `<span class="tag">${msg('trains_wb_doors', { doors })}</span>` : ''}
          ${!hosted && pr ? `<span class="tag promoted">${msg('trains_wb_promoted')}</span>` : ''}
        </div>
      `;

      const foot = document.createElement('div');
      foot.className = 'wb-foot';

      const bView = document.createElement('button');
      bView.type = 'button';
      bView.className = 'btn-primary';
      bView.textContent = msg('trains_wb_open_studio');
      bView.onclick = () => onSelectPart(p);

      if (hosted) {
        foot.append(bView);
      } else {
        const bExp = document.createElement('button');
        bExp.type = 'button';
        bExp.textContent = msg('trains_btn_export');
        bExp.onclick = async () => {
          bExp.disabled = true;
          bExp.textContent = msg('trains_btn_exporting');
          try { await onExportPart(p.slug); } finally { bExp.disabled = false; bExp.textContent = msg('trains_btn_export'); }
        };

        const bAudit = document.createElement('button');
        bAudit.type = 'button';
        bAudit.textContent = msg('trains_btn_audit');
        bAudit.onclick = () => onInspectPart(p.slug);

        const bProm = document.createElement('button');
        bProm.type = 'button';
        bProm.textContent = msg('trains_btn_promote');
        bProm.title = msg('trains_btn_promote_title');
        bProm.onclick = () => onPromotePart(p.slug);

        foot.append(bView, bExp, bAudit, bProm);
      }
      body.appendChild(foot);
      card.appendChild(body);
      gridEl.appendChild(card);
    }
  }

  return { setCatalog, render };
}
