import { Color, Vector4, type Material } from 'three'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import type { StaffRole } from '../sim/stationStaff.ts'
import { STAFF_CUTS, STAFF_HATS, STAFF_MARKS, staffUniformFor } from './staffUniformCatalogue.ts'

interface UniformBinding {
  role: StaffRole
  city?: CityStyle
  values: ReturnType<typeof inkUniforms>
}

function inkUniforms() {
  return {
    staffShirt: { value: new Color() },
    staffTrousers: { value: new Color() },
    staffAccent: { value: new Color() },
    staffTrim: { value: new Color() },
    staffHat: { value: new Color() },
    staffStyle: { value: new Vector4() },
  }
}

const bindings = new WeakMap<Material, UniformBinding>()

/** Keep uniform references stable when the city changes, including ghosted drivers. */
export function bindStaffUniform(material: Material, role: StaffRole): UniformBinding['values'] {
  const values = inkUniforms()
  bindings.set(material, { role, values })
  setStaffUniformCity(material, undefined)
  return values
}

export function setStaffUniformCity(material: Material, city: unknown): boolean {
  const binding = bindings.get(material)
  const normalized = normalizeCityStyle(city)
  if (!binding || binding.city === normalized) return false
  binding.city = normalized
  const { values } = binding
  const { shirt, trousers, accent, trim, cut, mark, extra, hat } = staffUniformFor(normalized, binding.role)
  values.staffShirt.value.setHex(shirt)
  values.staffTrousers.value.setHex(trousers)
  values.staffAccent.value.setHex(accent)
  values.staffTrim.value.setHex(trim ?? accent)
  values.staffHat.value.setHex(hat?.[1] ?? 0x2d2c2b)
  values.staffStyle.value.set(STAFF_CUTS[cut ?? 'shirt'], STAFF_MARKS[mark ?? 'none'],
    STAFF_MARKS[extra ?? 'none'], STAFF_HATS[hat?.[0] ?? 'none'])
  return true
}

export function staffUniformShader(topRegion: number, bottomRegion: number, trimRegion: number, zipRegion: number): string {
  const cut = STAFF_CUTS, mark = STAFF_MARKS, hat = STAFF_HATS
  return `
    uniform vec3 staffShirt;
    uniform vec3 staffTrousers;
    uniform vec3 staffAccent;
    uniform vec3 staffTrim;
    uniform vec3 staffHat;
    uniform vec4 staffStyle;

    // Bind-space garment masks stay registered to the body throughout animated poses.
    bool staffTie(vec3 p) {
      return p.x > .015 && abs(p.y) < .022 && p.z > 1.08 && p.z < 1.48;
    }

    bool staffMark(float kind, vec3 p) {
      bool front = p.x > .015;
      float side = abs(p.y);
      if (kind == ${mark.tie}.0 || kind == ${mark.stripedTie}.0) return staffTie(p);
      if (kind == ${mark.scarf}.0) return front && p.z > 1.27 && p.z < 1.45 && abs(p.y + (1.41-p.z)*.48) < .052;
      if (kind == ${mark.epaulettes}.0) return p.z > 1.38 && p.z < 1.49 && side > .14;
      if (kind == ${mark.badge}.0) return front && p.y > .09 && p.y < .16 && p.z > 1.28 && p.z < 1.32;
      if (kind == ${mark.armband}.0) return p.y > .23 && p.z > 1.14 && p.z < 1.24;
      if (kind == ${mark.sleeveBadge}.0) return side > .23 && p.z > 1.14 && p.z < 1.22;
      if (kind == ${mark.cuffBands}.0) return side > .28 && p.z > .985 && p.z < 1.14 && mod(p.z, .047) < .015;
      if (kind == ${mark.harness}.0) return p.z > 1.15 && p.z < 1.24 || p.z > 1.29 && p.z < 1.46 && side > .11 && side < .16;
      if (kind == ${mark.reflective}.0) return side < .195 && p.z > 1.005 && p.z < 1.042 ||
        p.z > 1.27 && p.z < 1.31 && side < .19 || side > .25 && p.z > 1.105 && p.z < 1.13;
      if (kind == ${mark.collarAndCuffs}.0) return p.z > 1.34 && side < .145 || side > .265 && p.z > 1.02 && p.z < 1.115;
      if (kind == ${mark.chestStripe}.0) return p.z > 1.29 && p.z < 1.35;
      if (kind == ${mark.piping}.0) return p.z > 1.31 && p.z < 1.336 || front && side < .014 && p.z > .82 && p.z < 1.32;
      if (kind == ${mark.lanyard}.0) return front && p.z > 1.13 && p.z < 1.47 &&
        (abs(side - .34*(p.z-1.13)) < .015 || (side < .034 && p.z < 1.19));
      return false;
    }

    vec3 staffHeadInk(vec3 p, vec3 hair) {
      if (staffStyle.w == ${hat.hardHat}.0 && p.z > 1.55)
        return staffHat * (p.z < 1.605 ? .76 : (abs(p.y) < .031 ? 1.12 : 1.0));
      if (staffStyle.w == ${hat.peaked}.0 && p.z > 1.58)
        return p.z < 1.614 && p.x > .02 ? staffHat * .46 : staffHat * (p.z < 1.63 ? .73 : 1.0);
      if (staffStyle.w == ${hat.cap}.0 && p.z > 1.60)
        return staffHat * (p.x > .085 && p.z < 1.635 ? .51 : 1.0);
      if (staffStyle.w == ${hat.visor}.0 && p.z > 1.585 && p.z < 1.632)
        return staffHat;
      return hair;
    }

    vec3 staffJacketInk(vec3 p, vec3 shirt) {
      float side = abs(p.y);
      bool front = p.x > .015;
      bool blazer = staffStyle.x == ${cut.blazer}.0;
      bool vest = staffStyle.x == ${cut.vest}.0 || staffStyle.x == ${cut.highVisibility}.0;
      bool apron = staffStyle.x == ${cut.apron}.0 || staffStyle.x == ${cut.stripedApron}.0;

      if (staffStyle.x == ${cut.stripedApron}.0 && mod(p.z, .093) < .033) shirt = staffTrim;
      if (apron && front) {
        float edge = .19 - .17 * max(p.z - .85, 0.0);
        if (p.z > .73 && p.z < 1.29 && side < edge || p.z > 1.26 && p.z < 1.42 && abs(side-.108) < .018)
          return staffAccent;
      }
      if (vest && side < .205 && p.z > .73 && p.z < 1.40 && (!front || p.z < 1.14 + side * 1.7)) return staffAccent;
      if (staffStyle.x == ${cut.twoTone}.0 && p.z > 1.17) return staffAccent;
      if ((blazer || staffStyle.x == ${cut.doubleBreasted}.0) && front) {
        if (p.z > 1.19 && p.z < 1.43 && abs(side - (p.z-1.15)*.36) < .022) return staffTrim;
        float row = mod(p.z-.885, .13);
        float button = blazer ? side : abs(side-.067);
        if (p.z > .89 && p.z < 1.21 && length(vec2(button, row-.05)) < .018) return staffAccent;
      }
      return shirt;
    }

    vec3 uniformInk(vec3 ink, float region, vec3 p) {
      bool trim = abs(region-${trimRegion.toFixed(1)}) < .25;
      bool shirt = abs(region-${topRegion.toFixed(1)}) < .25 || trim || abs(region-${zipRegion.toFixed(1)}) < .25;
      if (p.z > 1.50) return staffHeadInk(p, trim ? vec3(.026, .025, .024) : ink);
      if (staffStyle.y == ${mark.gloves}.0 && abs(p.y) > .21 && p.z > .60 && p.z < .98) return staffAccent;
      if (shirt) {
        if (staffMark(staffStyle.z, p)) {
          if (staffStyle.z == ${mark.stripedTie}.0 && mod(p.z+p.y, .079) < .031) return staffAccent;
          return staffTrim;
        }
        if (staffMark(staffStyle.y, p)) {
          if (staffStyle.y == ${mark.stripedTie}.0 && mod(p.z+p.y, .079) < .031) return staffTrim;
          if (staffStyle.x == ${cut.highVisibility}.0 && staffStyle.y == ${mark.reflective}.0) return staffTrim;
          return staffAccent;
        }
        return staffJacketInk(p, staffShirt);
      }
      if (abs(region-${bottomRegion.toFixed(1)}) < .25) return staffTrousers;
      return ink;
    }
  `
}
