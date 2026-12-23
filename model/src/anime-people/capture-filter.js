// Pure, testable filtering and auto-matching logic between Character Studio
// controls and pre-captured Unity URP stills/animations.

function modeRank(mode) {
  if (mode === 'orbit360') return 5;
  if (mode === 'video') return 4;
  if (mode === 'orbit360-still') return 3;
  if (mode === 'still') return 2;
  return 1;
}

function pixelsOf(item) {
  return (item?.width || 0) * (item?.height || 0);
}

function compareCaptures(a, b) {
  const mr = modeRank(b.mode) - modeRank(a.mode);
  if (mr !== 0) return mr;
  const pr = pixelsOf(b) - pixelsOf(a);
  if (pr !== 0) return pr;
  return (b.capturedAt || '').localeCompare(a.capturedAt || '');
}

export function isExactCaptureMatch(item, spec, actionId, handSuffix = '') {
  if (!item?.spec || !spec) return false;
  if (item.action !== actionId) return false;
  if ((item.handSuffix || '') !== (handSuffix || '')) return false;
  const s = item.spec;
  if (s.type !== spec.type || s.body !== spec.body) return false;
  if (s.type === 'staff') {
    return s.city === spec.city && s.role === spec.role && Number(s.cutIndex) === Number(spec.cutIndex);
  }
  return (
    s.outfitId === spec.outfitId &&
    Number(s.cutIndex) === Number(spec.cutIndex) &&
    (s.hairColor || 'black') === (spec.hairColor || 'black') &&
    (s.bagId || 'none') === (spec.bagId || 'none')
  );
}

/**
 * Find the best matching cached Unity capture for the exact current (spec, action, handSuffix).
 * Falls back to matching (type, body, outfit/city+role, action) ignoring hair/bag if no exact hit.
 */
export function findBestCapture(items, spec, actionId, handSuffix = '') {
  if (!items?.length || !spec) return null;
  const exact = items.filter(it => isExactCaptureMatch(it, spec, actionId, handSuffix));
  if (exact.length) return exact.sort(compareCaptures)[0];

  // Near match: same type, body, outfit (or city+role), and action
  const near = items.filter(it => {
    if (!it?.spec || it.action !== actionId) return false;
    const s = it.spec;
    if (s.type !== spec.type || s.body !== spec.body) return false;
    if (s.type === 'staff') return s.city === spec.city && s.role === spec.role;
    return s.outfitId === spec.outfitId;
  });
  if (near.length) return near.sort(compareCaptures)[0];
  return null;
}

/**
 * Score how closely a cached capture preserves the user's current (spec, actionId)
 * after applying a required constraint (e.g. changing body, outfit, city, role, or action).
 */
function similarityScore(item, prefSpec, prefAction) {
  let score = 0;
  const s = item.spec || {};
  if (item.action === prefAction) score += 20;
  if (s.type === prefSpec?.type) score += 16;
  if (s.body === prefSpec?.body) score += 12;
  if (s.type === 'passenger') {
    if (s.outfitId === prefSpec?.outfitId) score += 10;
    if ((s.hairColor || 'black') === (prefSpec?.hairColor || 'black')) score += 4;
    if (Number(s.cutIndex) === Number(prefSpec?.cutIndex)) score += 3;
    if ((s.bagId || 'none') === (prefSpec?.bagId || 'none')) score += 2;
  } else {
    if (s.city === prefSpec?.city) score += 8;
    if (s.role === prefSpec?.role) score += 8;
    if (Number(s.cutIndex) === Number(prefSpec?.cutIndex)) score += 3;
  }
  score += modeRank(item.mode) * 2;
  return score;
}

/**
 * Pick the best pre-captured item matching `predicate`, staying as close as possible
 * to the user's current (prefSpec, prefAction).
 */
export function resolveFilteredCapture(items, predicate, prefSpec, prefAction) {
  if (!items?.length) return null;
  const matches = items.filter(predicate);
  if (!matches.length) return null;
  matches.sort((a, b) => {
    const diff = similarityScore(b, prefSpec, prefAction) - similarityScore(a, prefSpec, prefAction);
    if (diff !== 0) return diff;
    return compareCaptures(a, b);
  });
  return matches[0];
}

/**
 * Summarize available captured values for all Character Studio dropdowns so the UI can
 * filter controls when "Unity captured only" is enabled and annotate captured items when off.
 */
export function summarizeCapturedInventory(items, spec) {
  const summary = {
    total: items?.length || 0,
    types: new Set(),
    bodiesForType: new Set(),
    outfitsForBody: new Set(),
    allCapturedOutfits: new Set(),
    cutsForCurrent: new Set(),
    hairColorsForCurrent: new Set(),
    hairColorsForPassengers: new Set(),
    bagsForCurrent: new Set(),
    cities: new Set(),
    roles: new Set(),
    actions: new Set(),
    actionsForModel: new Set(),
  };
  if (!items?.length) return summary;

  for (const it of items) {
    const s = it.spec;
    if (!s) continue;
    summary.types.add(s.type);
    summary.actions.add(it.action);

    if (s.type === 'passenger') {
      if (s.outfitId) summary.allCapturedOutfits.add(s.outfitId);
      summary.hairColorsForPassengers.add(s.hairColor || 'black');
    }
    if (s.type === 'staff') {
      if (s.city) summary.cities.add(s.city);
      if (s.role) summary.roles.add(s.role);
    }
    if (spec && s.type === spec.type) {
      summary.bodiesForType.add(s.body);
      if (s.body === spec.body) {
        if (s.type === 'passenger' && s.outfitId) {
          summary.outfitsForBody.add(s.outfitId);
        }
        const sameOutfitOrRole = s.type === 'staff'
          ? (s.city === spec.city && s.role === spec.role)
          : (s.outfitId === spec.outfitId);
        if (sameOutfitOrRole) {
          summary.cutsForCurrent.add(Number(s.cutIndex));
          summary.hairColorsForCurrent.add(s.hairColor || 'black');
          summary.bagsForCurrent.add(s.bagId || 'none');
          summary.actionsForModel.add(it.action);
        }
      }
    }
  }
  return summary;
}
