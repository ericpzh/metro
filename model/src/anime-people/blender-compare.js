/**
 * People Model Library showcase for /anime-people.html.
 * Displays the shipped Blender character models (hairstyles, passenger outfits,
 * city/role staff uniforms, and detail showcases) with one-click 3D preview.
 */
import { hasMsg, localizeCity, msg } from '../studio-i18n.js';

const localizeBodyShort = key => msg(`body_short_${key}`, null, key);
const localizeOutfit = (id, fallback) => msg(`outfit_${id}`, null, fallback ?? id);
const localizeHair = (code, fallback) => (
  hasMsg(`hair_style_${code}`) ? `${code} ${msg(`hair_style_${code}`)}` : (fallback ?? code)
);
const localizeStaffRole = (key, fallback) => msg(`staff_role_${key}`, null, fallback ?? key);
const localizeBag = id => msg(`bag_${id}`, null, id);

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
 * Resolve Blender asset URLs for the given character spec.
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

export function stagedBodies(row) {
  return ['woman', 'man', 'girl', 'boy'].filter(body => row.blender?.variants?.[body]?.meshUrl);
}

function renderBodyButtons(row, kind) {
  return stagedBodies(row).map(body => `
    <button type="button" class="bc-btn" data-load-${kind}="${esc(row.code ?? row.id)}" data-body="${body}" data-source="current">${esc(msg('bc_btn_body_3d', { body: localizeBodyShort(body) }))}</button>
  `).join('');
}

export function createBlenderCompareBoard({
  container,
  modal,
  onLoadInStudio,
  onCatalogUpdated,
}) {
  let catalog = null;
  let activeTab = 'hairs'; // 'hairs' | 'outfits' | 'staff' | 'details'
  let detailSection = 'all'; // 'all' | 'seated' | 'footwear' | 'bags' | 'suits'
  let filterBody = 'all';
  let filterStaffCity = 'all';
  let filterStaffRole = 'all';
  let filterStaffHat = 'all';

  function openLightbox(title, url, subtitle = '') {
    if (!modal) return;
    modal.querySelector('#bc-modal-title').textContent = title;
    const img = modal.querySelector('#bc-modal-img');
    img.src = url;
    img.alt = title;
    modal.querySelector('#bc-modal-path').textContent = subtitle || title;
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
    const res = await fetch('./api/blender/catalog', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Blender catalog HTTP ${res.status}`);
    catalog = await res.json();
    onCatalogUpdated?.(catalog);
    render();
    return catalog;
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
      ['front', msg('people_angle_front')],
      ['three-quarter', msg('people_angle_3q')],
      ['side', msg('people_angle_side')],
      ['back', msg('people_angle_back')],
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
    const defaultBody = h.sex === 'male' ? 'man' : 'woman';
    const hasBlender = Boolean(h.blender);
    const title = localizeHair(h.code, h.label);

    return `
      <div class="bc-hair-row">
        <div class="bc-head">
          <strong>${esc(title)}</strong>
          ${hasBlender ? `<span class="bc-mono">${esc(msg('bc_mesh_stats', { tris: h.blender.triangles.toLocaleString(), verts: h.blender.vertices.toLocaleString() }))}</span>` : ''}
        </div>
        ${hasBlender ? renderTurnaroundStrip(h.blender.renders, defaultBody, title) : ''}
        <div class="bc-actions">
          <button type="button" class="bc-btn btn-primary" data-load-hair="${esc(h.code)}" data-body="${defaultBody}" data-source="current">${esc(msg('bc_btn_view_live_3d'))}</button>
          ${hasBlender ? renderBodyButtons(h, 'hair') : ''}
        </div>
      </div>
    `;
  }

  function renderHairsTab() {
    const total = (catalog.femaleHairs?.length ?? 0) + (catalog.maleHairs?.length ?? 0);
    return `
      <div class="bc-subbar">
        <span>${msg('bc_hairs_subbar', { total })}</span>
      </div>
      <h3 class="bc-section-title">${msg('bc_female_hairs_heading')}</h3>
      <div class="bc-hair-list">${catalog.femaleHairs.map(renderHairRow).join('')}</div>
      <h3 class="bc-section-title">${msg('bc_male_hairs_heading')}</h3>
      <div class="bc-hair-list">${catalog.maleHairs.map(renderHairRow).join('')}</div>
    `;
  }

  function renderOutfitsTab() {
    const allOutfits = catalog.outfits ?? [];
    const list = allOutfits.filter(o => {
      if (filterBody !== 'all' && !(o.blender ? stagedBodies(o) : o.bodies).includes(filterBody)) return false;
      return true;
    });
    return `
      <div class="bc-subbar">
        <span>${msg('bc_outfits_subbar', { shown: list.length, total: allOutfits.length })}</span>
        <div class="bc-filters">
          <select id="bc-f-body">
            <option value="all" ${filterBody === 'all' ? 'selected' : ''}>${esc(msg('bc_filter_body_all'))}</option>
            <option value="woman" ${filterBody === 'woman' ? 'selected' : ''}>${esc(localizeBodyShort('woman'))}</option>
            <option value="man" ${filterBody === 'man' ? 'selected' : ''}>${esc(localizeBodyShort('man'))}</option>
            <option value="boy" ${filterBody === 'boy' ? 'selected' : ''}>${esc(localizeBodyShort('boy'))}</option>
            <option value="girl" ${filterBody === 'girl' ? 'selected' : ''}>${esc(localizeBodyShort('girl'))}</option>
          </select>
        </div>
      </div>
      <div class="bc-outfit-grid">
        ${list.map(o => {
          const bodies = o.blender ? stagedBodies(o) : o.bodies;
          const loadBody = filterBody !== 'all' ? filterBody
            : bodies.includes(o.sampleBody) ? o.sampleBody : bodies[0];
          const renderBody = resolveBlenderRenderBody(o.blender?.renders, loadBody);
          const thumb = renderBody && (o.blender?.renders?.[renderBody]?.['three-quarter'] || o.blender?.renders?.[renderBody]?.front);
          const outfitLabel = localizeOutfit(o.id, o.label);
          return `
            <div class="bc-outfit-card">
              <div class="bc-thumb-box" ${thumb ? `data-zoom-title="${esc(outfitLabel)} · ${esc(localizeBodyShort(renderBody || o.sampleBody))}" data-zoom-url="${esc(thumb)}"` : ''}>
                ${thumb ? `<img loading="lazy" src="${esc(thumb)}" alt="${esc(outfitLabel)}">` : `<div class="bc-empty-thumb">${esc(outfitLabel)}</div>`}
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(outfitLabel)}</strong>
                </div>
                <span class="bc-mono">${bodies.map(localizeBodyShort).join(' · ')}</span>
                ${(o.adultOnly || o.hasSeatedDrape) ? `
                  <div class="bc-tags">
                    ${o.adultOnly ? `<span class="bc-badge refine">${esc(msg('bc_badge_adult_only'))}</span>` : ''}
                    ${o.hasSeatedDrape ? `<span class="bc-badge keep">${esc(msg('bc_badge_seated_drape'))}</span>` : ''}
                  </div>
                ` : ''}
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(o.id)}" data-body="${esc(loadBody)}" data-source="current">${esc(msg('bc_btn_view_live_3d'))}</button>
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
    const roles = [...new Map(allStaff.map(s => [s.role, localizeStaffRole(s.role, s.roleLabel || s.role)])).entries()];
    const list = allStaff.filter(s => {
      if (filterStaffCity !== 'all' && s.city !== filterStaffCity) return false;
      if (filterStaffRole !== 'all' && s.role !== filterStaffRole) return false;
      if (filterStaffHat === 'hat' && !s.hasHat) return false;
      if (filterStaffHat === 'no-hat' && s.hasHat) return false;
      return true;
    });

    return `
      <div class="bc-subbar">
        <span>${msg('bc_staff_subbar', { shown: list.length, total: allStaff.length })}</span>
        <div class="bc-filters">
          <select id="bc-f-staff-city">
            <option value="all" ${filterStaffCity === 'all' ? 'selected' : ''}>${esc(msg('bc_filter_city_all'))}</option>
            ${cities.map(c => `<option value="${esc(c)}" ${filterStaffCity === c ? 'selected' : ''}>${esc(localizeCity(c))}</option>`).join('')}
          </select>
          <select id="bc-f-staff-role">
            <option value="all" ${filterStaffRole === 'all' ? 'selected' : ''}>${esc(msg('bc_filter_role_all'))}</option>
            ${roles.map(([k, lbl]) => `<option value="${esc(k)}" ${filterStaffRole === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
          </select>
          <select id="bc-f-staff-hat">
            <option value="all" ${filterStaffHat === 'all' ? 'selected' : ''}>${esc(msg('bc_filter_hat_all'))}</option>
            <option value="hat" ${filterStaffHat === 'hat' ? 'selected' : ''}>${esc(msg('bc_filter_hat_yes'))}</option>
            <option value="no-hat" ${filterStaffHat === 'no-hat' ? 'selected' : ''}>${esc(msg('bc_filter_hat_no'))}</option>
          </select>
        </div>
      </div>
      <div class="bc-staff-list">
        ${list.map(s => {
          const hasBlender = Boolean(s.blender);
          const hatBadge = s.hasHat ? msg('bc_filter_hat_yes') : msg('bc_badge_no_hat');
          return `
            <div class="bc-staff-row">
              <div class="bc-col">
                <div class="bc-head">
                  <strong>${esc(localizeCity(s.city))} · ${esc(localizeStaffRole(s.role, s.roleLabel || s.role))}</strong>
                </div>
                <div class="bc-tags">
                  <span class="bc-badge">${esc(hatBadge)}</span>
                </div>
                ${hasBlender && s.blender.triangles ? `<div class="bc-mono">${esc(msg('bc_mesh_stats', { tris: s.blender.triangles.toLocaleString(), verts: s.blender.vertices?.toLocaleString() ?? '' }))}</div>` : ''}
                <div class="bc-actions" style="margin-top:auto">
                  <button type="button" class="bc-btn btn-primary" data-load-staff-city="${esc(s.city)}" data-load-staff-role="${esc(s.role)}" data-body="woman" data-source="current">${esc(msg('bc_btn_body_3d', { body: localizeBodyShort('woman') }))}</button>
                  <button type="button" class="bc-btn" data-load-staff-city="${esc(s.city)}" data-load-staff-role="${esc(s.role)}" data-body="man" data-source="current">${esc(msg('bc_btn_body_3d', { body: localizeBodyShort('man') }))}</button>
                </div>
              </div>

              <div class="bc-col bc-col-blender">
                <div class="bc-head"><span class="bc-badge body">${esc(msg('bc_badge_woman_4angle'))}</span></div>
                ${hasBlender && s.blender.renders?.woman
                  ? renderTurnaroundStrip(s.blender.renders, 'woman', `${localizeCity(s.city)} ${localizeStaffRole(s.role)} (${localizeBodyShort('woman')})`)
                  : ''}
              </div>

              <div class="bc-col bc-col-blender">
                <div class="bc-head"><span class="bc-badge body">${esc(msg('bc_badge_man_4angle'))}</span></div>
                ${hasBlender && s.blender.renders?.man
                  ? renderTurnaroundStrip(s.blender.renders, 'man', `${localizeCity(s.city)} ${localizeStaffRole(s.role)} (${localizeBodyShort('man')})`)
                  : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderDetailsTab() {
    const p3 = catalog.phase3;
    if (!p3) return '';
    const c = p3.counts;
    const show = (key) => detailSection === 'all' || detailSection === key;

    return `
      <div class="bc-subbar">
        <span>${msg('bc_details_subbar', { seated: c.seatedOutfits, footwear: c.footwearUpgrades, bags: p3.bagDecoupling.length, suits: c.adultOnlySuits })}</span>
        <div class="bc-p3-pills" role="group" aria-label="${esc(msg('bc_details_filter_aria'))}">
          <button type="button" class="bc-btn ${detailSection === 'all' ? 'btn-primary' : ''}" data-p3-sec="all">${esc(msg('bc_details_sec_all'))}</button>
          <button type="button" class="bc-btn ${detailSection === 'seated' ? 'btn-primary' : ''}" data-p3-sec="seated">${esc(msg('bc_details_sec_seated', { count: c.seatedCards }))}</button>
          <button type="button" class="bc-btn ${detailSection === 'footwear' ? 'btn-primary' : ''}" data-p3-sec="footwear">${esc(msg('bc_details_sec_footwear', { count: c.footwearUpgrades }))}</button>
          <button type="button" class="bc-btn ${detailSection === 'bags' ? 'btn-primary' : ''}" data-p3-sec="bags">${esc(msg('bc_details_sec_bags', { count: p3.bagDecoupling.length }))}</button>
          <button type="button" class="bc-btn ${detailSection === 'suits' ? 'btn-primary' : ''}" data-p3-sec="suits">${esc(msg('bc_details_sec_suits', { count: c.adultOnlySuits }))}</button>
        </div>
      </div>

      ${show('seated') ? `
        <h3 class="bc-section-title">${msg('bc_details_seated_heading', { count: c.seatedOutfits })}</h3>
        <div class="bc-p3-grid">
          ${p3.seatedDrape.map(item => {
            const label = localizeOutfit(item.outfitId, item.label);
            return `
            <div class="bc-p3-card">
              <div class="bc-thumb-box" ${item.previewUrl ? `data-zoom-title="${esc(msg('bc_details_zoom_seated', { label, body: localizeBodyShort(item.body) }))}" data-zoom-url="${esc(item.previewUrl)}"` : ''}>
                ${item.previewUrl ? `<img loading="lazy" src="${esc(item.previewUrl)}" alt="${esc(label)}">` : `<div class="bc-empty-thumb">${esc(label)}</div>`}
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(label)}</strong>
                  <span class="bc-badge body">${esc(localizeBodyShort(item.body))}</span>
                </div>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="current" data-action-id="Sit" data-action-time="4" data-bag-id="purse-left">${esc(msg('bc_details_btn_sit_3d'))}</button>
                  <button type="button" class="bc-btn" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="current" data-action-id="Walk">${esc(msg('bc_details_btn_walk_3d'))}</button>
                </div>
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : ''}

      ${show('footwear') ? `
        <h3 class="bc-section-title">${msg('bc_details_footwear_heading', { count: c.footwearUpgrades })}</h3>
        <div class="bc-p3-wide-grid">
          ${p3.footwearUpgrades.map(item => {
            const label = localizeOutfit(item.outfitId, item.label);
            return `
            <div class="bc-p3-card">
              <div class="bc-p3-pair">
                <div class="bc-thumb-box" ${item.closeupUrl ? `data-zoom-title="${esc(msg('bc_details_zoom_footwear_closeup', { label }))}" data-zoom-url="${esc(item.closeupUrl)}"` : ''}>
                  ${item.closeupUrl ? `<img loading="lazy" src="${esc(item.closeupUrl)}" alt="${esc(label)}">` : `<div class="bc-empty-thumb">${esc(msg('bc_details_closeup'))}</div>`}
                </div>
                <div class="bc-thumb-box" ${item.fullUrl ? `data-zoom-title="${esc(msg('bc_details_zoom_footwear_full', { label }))}" data-zoom-url="${esc(item.fullUrl)}"` : ''}>
                  ${item.fullUrl ? `<img loading="lazy" src="${esc(item.fullUrl)}" alt="${esc(label)}">` : `<div class="bc-empty-thumb">${esc(msg('bc_details_full'))}</div>`}
                </div>
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(label)}</strong>
                  <span class="bc-badge body">${esc(localizeBodyShort(item.body))}</span>
                </div>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="current">${esc(msg('bc_btn_view_live_3d'))}</button>
                </div>
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : ''}

      ${show('bags') ? `
        <h3 class="bc-section-title">${msg('bc_details_bags_heading')}</h3>
        <div class="bc-p3-grid">
          ${p3.bagDecoupling.map(item => {
            const label = localizeOutfit(item.outfitId, item.label);
            const bagName = localizeBag(item.bagId);
            return `
            <div class="bc-p3-card">
              <div class="bc-thumb-box" ${item.previewUrl ? `data-zoom-title="${esc(label + ' + ' + bagName)}" data-zoom-url="${esc(item.previewUrl)}"` : ''}>
                ${item.previewUrl ? `<img loading="lazy" src="${esc(item.previewUrl)}" alt="${esc(label)}">` : `<div class="bc-empty-thumb">${esc(bagName)}</div>`}
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(label)}</strong>
                  <span class="bc-badge body">${esc(bagName)}</span>
                </div>
                <span class="bc-mono"><span class="bc-color-dot" style="background:${esc(item.bagColorHex)}"></span>${esc(item.bagColorHex)}</span>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="${esc(item.body)}" data-source="current" data-bag-id="${esc(item.bagId)}" data-action-id="Walk">${esc(msg('bc_details_btn_test_bag'))}</button>
                </div>
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : ''}

      ${show('suits') ? `
        <h3 class="bc-section-title">${msg('bc_details_suits_heading', { count: c.adultOnlySuits })}</h3>
        <div class="bc-p3-wide-grid">
          ${p3.adultOnlySuits.map(item => {
            const label = localizeOutfit(item.outfitId, item.label);
            return `
            <div class="bc-p3-card">
              <div class="bc-p3-pair">
                <div class="bc-thumb-box" ${item.womanUrl ? `data-zoom-title="${esc(label)} (${esc(localizeBodyShort('woman'))})" data-zoom-url="${esc(item.womanUrl)}"` : ''}>
                  ${item.womanUrl ? `<img loading="lazy" src="${esc(item.womanUrl)}" alt="${esc(label)}">` : `<div class="bc-empty-thumb">${esc(localizeBodyShort('woman'))}</div>`}
                </div>
                <div class="bc-thumb-box" ${item.manUrl ? `data-zoom-title="${esc(label)} (${esc(localizeBodyShort('man'))})" data-zoom-url="${esc(item.manUrl)}"` : ''}>
                  ${item.manUrl ? `<img loading="lazy" src="${esc(item.manUrl)}" alt="${esc(label)}">` : `<div class="bc-empty-thumb">${esc(localizeBodyShort('man'))}</div>`}
                </div>
              </div>
              <div class="bc-card-meta">
                <div class="bc-head">
                  <strong>${esc(label)}</strong>
                  <span class="bc-badge refine">${esc(msg('bc_badge_adult_only'))}</span>
                </div>
                <div class="bc-actions">
                  <button type="button" class="bc-btn btn-primary" data-load-outfit="${esc(item.outfitId)}" data-body="woman" data-source="current">${esc(msg('bc_btn_body_3d', { body: localizeBodyShort('woman') }))}</button>
                  <button type="button" class="bc-btn" data-load-outfit="${esc(item.outfitId)}" data-body="man" data-source="current">${esc(msg('bc_btn_body_3d', { body: localizeBodyShort('man') }))}</button>
                </div>
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : ''}
    `;
  }

  function render() {
    if (!container) return;
    if (!catalog) {
      container.innerHTML = `<div class="bc-subbar">${esc(msg('bc_loading'))}</div>`;
      return;
    }

    const hairCount = (catalog.femaleHairs?.length ?? 0) + (catalog.maleHairs?.length ?? 0);
    const outfitCount = (catalog.outfits ?? []).length;
    const staffCount = (catalog.staff ?? []).length;
    const hasDetails = Boolean(catalog.phase3);

    if (activeTab === 'details' && !hasDetails) activeTab = 'hairs';

    let bodyHtml = '';
    if (activeTab === 'hairs') bodyHtml = renderHairsTab();
    else if (activeTab === 'outfits') bodyHtml = renderOutfitsTab();
    else if (activeTab === 'staff') bodyHtml = renderStaffTab();
    else bodyHtml = renderDetailsTab();

    container.innerHTML = `
      <div class="bc-toolbar">
        <div class="bc-tabs" role="tablist">
          <button type="button" class="bc-tab ${activeTab === 'hairs' ? 'active' : ''}" data-bc-tab="hairs">${esc(msg('bc_tab_hairs', { count: hairCount }))}</button>
          <button type="button" class="bc-tab ${activeTab === 'outfits' ? 'active' : ''}" data-bc-tab="outfits">${esc(msg('bc_tab_outfits', { count: outfitCount }))}</button>
          <button type="button" class="bc-tab ${activeTab === 'staff' ? 'active' : ''}" data-bc-tab="staff">${esc(msg('bc_tab_staff', { count: staffCount }))}</button>
          ${hasDetails ? `<button type="button" class="bc-tab ${activeTab === 'details' ? 'active' : ''}" data-bc-tab="details">${esc(msg('bc_tab_details'))}</button>` : ''}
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
        detailSection = btn.dataset.p3Sec;
        render();
      };
    });

    const fBody = container.querySelector('#bc-f-body');
    if (fBody) fBody.onchange = () => { filterBody = fBody.value; render(); };
    const fSCity = container.querySelector('#bc-f-staff-city');
    if (fSCity) fSCity.onchange = () => { filterStaffCity = fSCity.value; render(); };
    const fSRole = container.querySelector('#bc-f-staff-role');
    if (fSRole) fSRole.onchange = () => { filterStaffRole = fSRole.value; render(); };
    const fSHat = container.querySelector('#bc-f-staff-hat');
    if (fSHat) fSHat.onchange = () => { filterStaffHat = fSHat.value; render(); };

    container.querySelectorAll('[data-zoom-url]').forEach(el => {
      el.onclick = () => openLightbox(el.dataset.zoomTitle || msg('people_modal_title'), el.dataset.zoomUrl);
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
          source: 'current',
        });
      };
    });
    container.querySelectorAll('[data-load-outfit]').forEach(btn => {
      btn.onclick = () => {
        onLoadInStudio?.({
          kind: 'outfit',
          outfitId: btn.dataset.loadOutfit,
          body: btn.dataset.body || 'woman',
          source: 'current',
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
          source: 'current',
        });
      };
    });
  }

  return {
    refresh,
    render,
    getCatalog: () => catalog,
    setTab(tab) {
      if (tab === 'all35' || tab === 'swaps') activeTab = 'outfits';
      else if (tab === 'phase3') activeTab = 'details';
      else activeTab = tab;
      render();
    },
  };
}
