/** Model Library board for /trains.html */
import { msg } from '../studio-i18n.js';

export function createWorkbenchController({ onSelectPart, openModal }) {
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
    const bust = encodeURIComponent(catalog.staging?.updatedAt || Date.now());

    for (const p of parts) {
      const st = stagingParts[p.slug];
      const renders = Object.entries((hosted ? p.renders : st?.renders) || {});

      const card = document.createElement('div');
      card.className = 'wb-card';

      const thumbDiv = document.createElement('div');
      thumbDiv.className = 'wb-thumbs' + (renders.length === 1 ? ' single' : '');
      if (renders.length > 0) {
        for (const [viewName, relPath] of renders.slice(0, 2)) {
          const img = document.createElement('img');
          img.loading = 'lazy';
          const ver = hosted ? p.renderVersions?.[viewName] : null;
          img.src = hosted
            ? `./train-previews/${encodeURI(relPath)}${ver ? `?v=${encodeURIComponent(ver)}` : ''}`
            : `./train-blender-staging/${encodeURI(relPath)}?v=${bust}`;
          img.alt = `${p.slug} — ${viewName}`;
          img.title = `${p.slug} — ${viewName}`;
          img.onclick = () => openModal(`${p.slug} · ${viewName}`, `<img class="preview-big" src="${img.src}" alt="">`);
          thumbDiv.appendChild(img);
        }
      } else {
        const ph = document.createElement('div');
        ph.className = 'wb-placeholder';
        ph.textContent = p.slug;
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
        </div>
        <div class="wb-tags">
          <span class="tag">${p.stock ? msg('trains_wb_type', { stock: p.stock }) : msg('trains_stock_shared')}</span>
          <span class="tag">${kindLabel}</span>
          ${triH != null ? `<span class="tag">${msg('trains_lod_tris', { tris: triH.toLocaleString() })}</span>` : ''}
          ${doors ? `<span class="tag">${msg('trains_wb_doors', { doors })}</span>` : ''}
        </div>
      `;

      const foot = document.createElement('div');
      foot.className = 'wb-foot';

      const bView = document.createElement('button');
      bView.type = 'button';
      bView.className = 'btn-primary';
      bView.textContent = msg('trains_wb_open_studio');
      bView.onclick = () => onSelectPart(p);

      foot.append(bView);
      body.appendChild(foot);
      card.appendChild(body);
      gridEl.appendChild(card);
    }
  }

  return { setCatalog, render };
}
