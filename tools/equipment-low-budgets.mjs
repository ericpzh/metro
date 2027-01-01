// Strict <10% geometry targets, with explicit minimum-shape exceptions agreed
// for small equipment. These limits never depend on the current Low count.
const exceptions = new Map()
const coveredExitIds = new Set(['exit-covered-1', 'exit', 'exit-covered-3'])
const minimum = (ids, triangles, reason) => {
  for (const id of ids.split(' ')) exceptions.set(id, { triangles, reason })
}
minimum('checkout-generic', 28, 'Closed cabinet, plinth, worktop and supported cashier screen.')
minimum('court-divider', 52, 'Fabric screen, two uprights, top/bottom rails and stable T-feet.')
minimum('court-pickleball', 88, 'Court surface, eight playable boundary/service lines, two posts, feet and top tape; open net uses lines.')
minimum('court-badminton', 100, 'Court surface, twelve doubles/singles/service markings, two posts, feet and top tape; open net uses lines.')
minimum('bin', 26, 'Two open hoppers, outer cabinet faces, dark wells and sorting label.')
minimum('bench-seat-1', 28, 'Seat, back, crossbeam and four splayed legs.')
minimum('bench-steel-1', 16, 'Two-sided seat pan plus two supports.')
minimum('door-wood-1', 20, 'Four frame members and a two-sided leaf.')
minimum('psd-end', 30, 'Shortened fixed glass, separate housing/trim faces and artwork.')
minimum('tv-double', 28, 'Two back-to-back TV screens with shared housing and suspension.')
minimum('tv', 22, 'Two suspension rods, bezel, live station board, video window and status light.')
minimum('noise-barrier noise-barrier-half', 58, 'Posts, end caps and separate opaque/glazed bands, keeping all bay cutouts.')
minimum('sign-ceiling', 18, 'Two suspension rods, backing and readable sign face.')
minimum('monitor-ceiling', 20, 'Two rods, housing, printed camera view and status light.')
minimum('tactile-guide', 10, 'Tile top and four continuous raised guide ribs.')
minimum('guidepost', 57, 'Three independently printed sides, shaped logo collar and triangular column sections.')
minimum('exit-virtual', 46, 'Three printed sides and shaped metro-logo collar.')
minimum('curtain-wall glass-1x1 glass-2x1 glass-3x1 glass-1x2 glass-2x2 glass-3x2', 18, 'Four frame members and one double-sided glass surface.')
minimum('road', 10, 'Road surface plus four lane/edge markings.')
minimum('pillar-slim', 16, 'Shaft and end collars, preserving height and support footprint.')
minimum('stair-block', 34, 'All four solid treads, exposed risers and closed side silhouette.')
minimum('billboard-wide billboard-standard billboard-large billboard-panorama billboard-portrait billboard-square billboard-16x9-2m billboard-16x9-3m billboard-16x9-4m billboard-4x3-2m billboard-4x3-3m billboard-4x3-4m', 4, 'Original cropped artwork and frame surface.')
minimum('linemap-stand', 16, 'Base, support and two separately oriented readable map faces.')
minimum('linemap-wall', 4, 'Frame surface and original cropped map face.')
minimum('hanger-roof', 6, 'Support bar visible from every direction.')
minimum('hanger-post', 14, 'Bar, upright and base.')
minimum('exit-doorway-1 exit-doorway-2 exit-doorway-3 exit-doorway-4', 10, 'Doorway framing and independently readable header faces.')
minimum('roof-shell', 8, 'Two pitched sheets visible from above and below.')
minimum('noise-barrier-railing', 32, 'Open railing silhouette, centre post and end caps.')
minimum('light-rectangular', 6, 'Steel rim visible above/below and a two-sided luminous diffuser.')
minimum('vent', 32, 'Frame, dark duct and three louver strips visible above and below.')
minimum('psd-end-cover', 4, 'One sheet with both opposing faces.')
minimum('roof', 12, 'Solid 25 cm thin roof slab requires a closed six-face box.')
minimum('sidewalk-granite sidewalk-slate sidewalk-warm-stone sidewalk-rose-granite sidewalk-basketweave sidewalk-checker', 12, 'Raised 10 cm paving slab requires a closed six-face box.')

export function equipmentLowBudget(id, high) {
  const exception = exceptions.get(id)
  if (exception) return { limit: exception.triangles, reason: exception.reason }
  if (high <= 2) return { limit: 2, reason: 'A single printed quad is already the minimum usable rectangular surface.' }
  const relative = Math.ceil(high / 10) - 1
  if (coveredExitIds.has(id) && relative < 80) {
    return { limit: 80, reason: 'Covered head-house envelope, red portal frames and sills, three glazed sides, plinth and sign.' }
  }
  return { limit: relative, reason: null }
}
