// Universal Anime People Generator — exact JS port of Metro.View.AnimePeopleGenerator.cs
//
// Passenger rules:
// - Body split: 40% Man, 40% Woman, 10% Boy, 10% Girl
// - Hairstyle (10 cuts/sex) and Outfit (all body-eligible Daywear + Streetwear, equal weight)
//   are sampled from two independent uniform distributions
// - Daywear bags: independent uniform draw over the 11 bag options (including 'none')
// - Dyed hair: 5% adult female (woman), 1% adult male (man), 0% children -> uniform over 6 shades
//
// Staff rules:
// - Body split: 60% Man, 40% Woman
// - Hair color: 100% black
// - Uniform determined by city style (12 cities) and occupation (7 roles)
// - Hairstyle: uniform over hat/safety-eligible cuts for that body and role

export const PASSENGER_BODY_WEIGHTS = Object.freeze({
  man: 0.40,
  woman: 0.40,
  boy: 0.10,
  girl: 0.10,
});

export const STAFF_BODY_WEIGHTS = Object.freeze({
  man: 0.60,
  woman: 0.40,
});

export const DYED_HAIR_RATE = Object.freeze({
  woman: 0.05,
  man: 0.01,
  boy: 0.0,
  girl: 0.0,
});

export function hashSeed(seed) {
  let h = 2166136261 >>> 0;
  const s = String(seed ?? 0);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

export function createRng(seed) {
  let a = (typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed)) || 1;
  return function nextFloat() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isMaleBody(body) {
  return body === 'man' || body === 'boy';
}

export function isChildBody(body) {
  return body === 'boy' || body === 'girl';
}

export function eligibleOutfitsForBody(manifest, body, blenderCatalog = null) {
  if (blenderCatalog?.outfits?.length) {
    const byId = new Map(blenderCatalog.outfits.map(o => [o.id, o]));
    return manifest.outfitDefs.filter(o => {
      const cat = byId.get(o.id);
      if (cat?.blenderBodies) return cat.blenderBodies.includes(body);
      return Boolean(o.eligible?.[body]);
    });
  }
  return manifest.outfitDefs.filter(o => o.eligible?.[body]);
}

export function outfitSupportsBags(outfit, blenderCatalog = null) {
  if (!outfit) return false;
  if (blenderCatalog?.outfits?.length) {
    const cat = blenderCatalog.outfits.find(o => o.id === outfit.id);
    if (cat && typeof cat.blenderSupportsBags === 'boolean') return cat.blenderSupportsBags;
  }
  return Boolean(outfit.supportsBags);
}

export function outfitBagColorHex(outfit, blenderCatalog = null) {
  if (!outfit) return '#ffffff';
  if (blenderCatalog?.outfits?.length) {
    const cat = blenderCatalog.outfits.find(o => o.id === outfit.id);
    if (cat?.blenderBagColorHex) return cat.blenderBagColorHex;
  }
  return outfit.bagColorHex ?? '#ffffff';
}

export function eligibleStaffCuts(manifest, body, role, hasHat) {
  if (!hasHat && role !== 'mechanic' && role !== 'store') {
    return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  }
  return body === 'woman'
    ? manifest.hairLabels.staffFemaleTucked
    : manifest.hairLabels.staffMaleShort;
}

export function dyedHairSwatches(manifest) {
  return manifest.hairColors.filter(c => c.dyed);
}

export function hairColorByKey(manifest, key) {
  return manifest.hairColors.find(c => c.key === key) ?? manifest.hairColors[0];
}

export function hairLabelsForBody(manifest, body) {
  return isMaleBody(body) ? manifest.hairLabels.male : manifest.hairLabels.female;
}

export function generateAnimePerson(manifest, options = {}) {
  const type = options.type === 'staff' ? 'staff' : 'passenger';
  const seed = options.seed ?? 1;
  const rng = createRng(seed);

  if (type === 'staff') {
    const bodyRoll = rng();
    const body = options.body === 'woman' || options.body === 'man'
      ? options.body
      : (bodyRoll < STAFF_BODY_WEIGHTS.man ? 'man' : 'woman');

    const city = options.city && manifest.staffCities[options.city]
      ? options.city
      : manifest.cities[Math.floor(rng() * manifest.cities.length)];

    const roles = manifest.staffRoles.map(r => r.key);
    const role = options.role && roles.includes(options.role)
      ? options.role
      : roles[Math.floor(rng() * roles.length)];

    const staffInfo = manifest.staffCities[city]?.[role];
    const hasHat = Boolean(staffInfo?.hasHat);
    const cuts = eligibleStaffCuts(manifest, body, role, hasHat);
    const cutIndex = Number.isInteger(options.cutIndex) && cuts.includes(options.cutIndex)
      ? options.cutIndex
      : cuts[Math.floor(rng() * cuts.length)];

    return {
      type: 'staff',
      seed,
      body,
      city,
      role,
      cutIndex,
      hairColor: 'black',
      hatCompressed: hasHat,
      outfitId: null,
      bagId: 'none',
      bagColorHex: '#ffffff',
    };
  }

  // Passenger
  const bodyRoll = rng();
  const body = ['woman', 'man', 'boy', 'girl'].includes(options.body)
    ? options.body
    : (bodyRoll < 0.40 ? 'man' : bodyRoll < 0.80 ? 'woman' : bodyRoll < 0.90 ? 'boy' : 'girl');

  // Independent uniform distribution 1: hairstyle (0..9)
  const cutRoll = rng();
  const cutIndex = Number.isInteger(options.cutIndex) && options.cutIndex >= 0 && options.cutIndex < 10
    ? options.cutIndex
    : Math.floor(cutRoll * 10);

  // Independent uniform distribution 2: outfit (eligible pool for body)
  const blenderCatalog = options.blenderCatalog ?? null;
  const outfitRoll = rng();
  const eligible = eligibleOutfitsForBody(manifest, body, blenderCatalog);
  const outfit = (options.outfitId && eligible.find(o => o.id === options.outfitId))
    ?? eligible[Math.floor(outfitRoll * eligible.length)];

  // Independent uniform distribution 3: bag (for Daywear, and all 35 outfits in Blender Phase 3 mode)
  const bagRoll = rng();
  const canCarryBag = outfitSupportsBags(outfit, blenderCatalog);
  const bagId = canCarryBag
    ? ((options.bagId && manifest.bags.includes(options.bagId))
      ? options.bagId
      : manifest.bags[Math.floor(bagRoll * manifest.bags.length)])
    : 'none';

  // Rare adult dyed hair: 5% Woman, 1% Man, 0% Boy/Girl
  const dyeChanceRoll = rng();
  const dyeColorRoll = rng();
  let hairColor = 'black';
  if (options.hairColor && manifest.hairColors.some(c => c.key === options.hairColor)) {
    hairColor = options.hairColor;
  } else {
    const rate = DYED_HAIR_RATE[body] ?? 0;
    if (rate > 0 && dyeChanceRoll < rate) {
      const dyed = dyedHairSwatches(manifest);
      hairColor = dyed[Math.floor(dyeColorRoll * dyed.length)].key;
    }
  }

  return {
    type: 'passenger',
    seed,
    body,
    city: null,
    role: null,
    cutIndex,
    hairColor,
    hatCompressed: Boolean(outfit.hasHat),
    outfitId: outfit.id,
    bagId,
    bagColorHex: outfitBagColorHex(outfit, blenderCatalog),
  };
}
