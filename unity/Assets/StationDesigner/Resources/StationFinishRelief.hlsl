#ifndef METRO_STATION_FINISH_RELIEF
#define METRO_STATION_FINISH_RELIEF

static const float CONCRETE_RELIEF = 6.0;
static const float ALUZINC_RELIEF = 7.0;
static const float ROOF_TILE_RELIEF = 8.0;
static const float TRIANGULAR_LATTICE_RELIEF = 9.0;
static const float TRIANGULAR_LATTICE_CROSS_RELIEF = 10.0;
static const float CERAMIC_TILE_RELIEF = 14.0;
static const float MARBLE_RELIEF = 13.0;

// Integrate a periodic band over a pixel footprint so distant slats and narrow
// panel joints do not alternate between solid and empty as the camera moves.
float FinishBandIntegral(float phase, float width)
{
    return floor(phase) * width + min(frac(phase), width);
}

float FinishBand(float phase, float width, float footprint)
{
    float radius = max(0.001, footprint * 0.5);
    return saturate((FinishBandIntegral(phase + radius, width) -
        FinishBandIntegral(phase - radius, width)) / (radius * 2.0));
}

void ApplyBaffleRelief(float3 positionOS, float3 rayOS, float4 profile, half3 tint,
    inout SurfaceData surface, inout half3 normalWS)
{
    bool crosswise = profile.x == 2.0;
    float2 planePosition = crosswise ? positionOS.zx : positionOS.xz;
    float2 ray = crosswise ? rayOS.zx : rayOS.xz;
    float throughRecess = profile.w / max(0.025, rayOS.y);
    float cycle = planePosition.x / profile.y;
    float start = (1.0 - profile.z) * 0.5;
    float phase = frac(cycle) - start;
    float footprint = fwidth(cycle);
    float front = FinishBand(phase, profile.z, footprint);

    // Viewed from the bottom of the fin, an oblique ray can hit the next fin's
    // vertical side before it reaches the dark ceiling behind the slots.
    float sweep = clamp(ray.x * throughRecess / profile.y, -1.0, 1.0);
    float fin = FinishBand(phase + max(0.0, sweep), min(1.0, profile.z + abs(sweep)), footprint);
    float side = max(0.0, fin - front);
    float u = frac(phase);
    float gapU = u < profile.z * 0.5 ? (1.0 - profile.z) : max(0.0, u - profile.z);
    float distFromEdge = sweep > 0.0 ? (1.0 - profile.z) - gapU : gapU;
    float visibleSideSpan = min(1.0 - profile.z, max(0.001, abs(sweep)));
    float slotDepth = lerp(saturate(distFromEdge / visibleSideSpan), 0.5, smoothstep(0.25, 0.75, footprint));
    half sideShade = lerp(0.68h, 0.22h, (half)slotDepth);
    float hangerCycle = (planePosition.y + ray.y * throughRecess) / 1.25;
    float hanger = FinishBand(frac(hangerCycle), 0.045, fwidth(hangerCycle));
    half3 recess = lerp(half3(0.035h, 0.040h, 0.050h), half3(0.10h, 0.11h, 0.12h), hanger);
    half3 slat = tint * half3(0.86h, 0.87h, 0.85h);
    // Darken fin sides deeper inside each slot so adjacent bars stay distinct even when occluded.
    surface.albedo = recess * (1.0h - fin) + slat * (front + side * sideShade);
    surface.smoothness = lerp(0.25h, 0.49h, fin);
    float3 sideOS = crosswise ? float3(0, 0, -sign(sweep)) : float3(-sign(sweep), 0, 0);
    half3 sideWS = TransformObjectToWorldNormal(sideOS, false);
    normalWS = normalize(normalWS * (1.0h - side) + sideWS * side);
}

void ApplyTriangularLattice(float3 positionOS, float3 rayOS, float4 profile, half3 tint,
    inout SurfaceData surface, inout half3 normalWS)
{
    // Match ceilingLattice.ts in original station metres.
    bool crosswise = profile.x == TRIANGULAR_LATTICE_CROSS_RELIEF;
    float2 plane = positionOS.xz / profile.y;
    float3 cycle = float3(plane, crosswise ? plane.x + plane.y : plane.x - plane.y);
    float3 footprint = fwidth(cycle);
    float2 recess = rayOS.xz * (profile.w / (profile.y * max(0.025, rayOS.y)));
    float3 sweep = clamp(float3(recess, crosswise ? recess.x + recess.y : recess.x - recess.y), -1.0, 1.0);
    float3 width = profile.z * float3(1.0, 1.0, sqrt(2.0));
    float3 phase = frac(cycle + width * 0.5);
    float3 front;
    float3 covered;
    UNITY_UNROLL
    for (int axis = 0; axis < 3; axis++) {
        front[axis] = FinishBand(phase[axis], width[axis], footprint[axis]);
        covered[axis] = FinishBand(phase[axis] + max(0.0, sweep[axis]),
            min(1.0, width[axis] + abs(sweep[axis])), footprint[axis]);
    }
    float face = 1.0 - (1.0 - front.x) * (1.0 - front.y) * (1.0 - front.z);
    float metal = 1.0 - (1.0 - covered.x) * (1.0 - covered.y) * (1.0 - covered.z);
    float side = max(0.0, metal - face);
    float3 sideWeight = max(0.0, covered - front) * -sign(sweep);
    float3 sideOS = float3(sideWeight.x, 0.0, sideWeight.y) +
        sideWeight.z * (crosswise ? float3(0.707107, 0.0, 0.707107) : float3(0.707107, 0.0, -0.707107));
    normalWS = normalize(normalWS * (1.0 - 0.8 * side) + TransformObjectToWorldNormal(sideOS, false));
    // Stock #a8a39c in linear colour, multiplied by the finish tint ratio and vertex shade.
    half3 runner = half3(0.392h, 0.366h, 0.332h);
    surface.albedo = tint * (half3(0.016h, 0.017h, 0.020h) * (1.0h - metal) + runner * (face + 0.63h * side));
    surface.smoothness = lerp(0.15h, surface.smoothness, metal);
    surface.metallic *= metal;
}

bool HasBakedFinishJoints(float3 normalWS, float4 profile)
{
    return (profile.x == 4.0 && abs(normalWS.y) < 0.1) ||
        (profile.x == 5.0 && normalWS.y > 0.9);
}

float2 FinishFaceUV(float2 uv, float panelSpacing)
{
    // Older albedos paint the joint into the colour map. Sample the panel
    // interior at those seams so the recessed joint is drawn just once.
    float2 panels = uv / panelSpacing;
    return (floor(panels) + clamp(frac(panels), 0.04, 0.96)) * panelSpacing;
}

void ApplyPanelRelief(float2 planePosition, float2 ray, float3 acrossOS, float3 upOS,
    float2 panelSize, float jointWidthMetres, float depth, half jointShade,
    inout SurfaceData surface, inout half3 normalWS)
{
    float2 cycles = planePosition / panelSize;
    float2 jointWidth = jointWidthMetres / panelSize;
    float2 footprint = fwidth(cycles);
    float2 phase = frac(cycles + jointWidth * 0.5);
    float2 gap = float2(FinishBand(phase.x, jointWidth.x, footprint.x),
        FinishBand(phase.y, jointWidth.y, footprint.y));
    float2 travel = clamp(ray * depth / panelSize, -jointWidth, jointWidth);
    float2 sideWidth = abs(travel);
    float2 sidePhase = phase - (jointWidth - sideWidth) * step(0.0, travel);
    float2 side = float2(FinishBand(sidePhase.x, sideWidth.x, footprint.x),
        FinishBand(sidePhase.y, sideWidth.y, footprint.y));
    half joint = max(gap.x, gap.y);
    half visibleSide = min(joint, max(side.x, side.y));
    float2 slope = -sign(travel) * side;
    float3 sideOS = slope.x * acrossOS + slope.y * upOS;
    normalWS = normalize(normalWS * (1.0h - visibleSide * 0.55h) + TransformObjectToWorldDir(sideOS, false));
    surface.albedo *= 1.0h - joint * jointShade + visibleSide * 0.25h;
    surface.smoothness = lerp(surface.smoothness, 0.17h, joint);
}

void ApplyConcreteFormwork(float2 planePosition, float2 panelSize, float3 acrossOS, float3 upOS,
    inout SurfaceData surface, inout half3 normalWS)
{
    float2 panel = floor(planePosition / panelSize);
    float2 local = planePosition - panel * panelSize;
    float2 footprint = fwidth(planePosition);
    half variation = (frac(dot(panel, float2(0.75487767, 0.56984029))) - 0.5) * 0.07;
    surface.albedo *= 1.0h + variation * (1.0h - saturate(max(footprint.x, footprint.y)));

    // Two recessed form-tie holes per panel, on its horizontal centreline.
    float tieSpacing = panelSize.x * 0.5;
    float2 offset = float2(local.x - (local.x < tieSpacing ? 0.5 : 1.5) * tieSpacing,
        local.y - panelSize.y * 0.5);
    float distanceToTie = length(offset);
    float pixel = max(0.001, max(footprint.x, footprint.y));
    float filterRadius = pixel * 0.5;
    float resolved = 1.0 - smoothstep(0.020, 0.080, pixel);
    half rim = (1.0 - smoothstep(0.023 - filterRadius, 0.023 + filterRadius, distanceToTie)) * resolved;
    half core = (1.0 - smoothstep(0.016 - filterRadius, 0.016 + filterRadius, distanceToTie)) * resolved;
    half bevel = rim - core;
    float3 inwardOS = -(offset.x * acrossOS + offset.y * upOS) / max(0.001, distanceToTie);
    normalWS = normalize(normalWS + TransformObjectToWorldDir(inwardOS, false) * bevel * 0.55h);
    surface.albedo *= 1.0h - bevel * 0.23h - core * 0.80h;
    surface.smoothness = lerp(surface.smoothness, 0.12h, rim);
}

void RoofSlopeBasisOS(float3 normalOS, out float3 acrossOS, out float3 downOS)
{
    if (abs(normalOS.y) >= 0.995) {
        acrossOS = float3(1.0, 0.0, 0.0);
        downOS = float3(0.0, 0.0, -1.0);
    } else if (abs(normalOS.y) <= 0.05) {
        acrossOS = SafeNormalize(cross(float3(0.0, 1.0, 0.0), normalOS));
        downOS = float3(0.0, -1.0, 0.0);
    } else {
        acrossOS = SafeNormalize(cross(float3(0.0, 1.0, 0.0), normalOS));
        downOS = SafeNormalize(cross(acrossOS, normalOS));
    }
}

float RoofHash(float2 p)
{
    return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453123);
}

float AluzincProfile(float u, float beadFade)
{
    float d = abs(u - 0.68);
    float linearRamp = saturate((0.215 - d) / 0.120);
    float softRamp = smoothstep(0.215, 0.095, d);
    float rib = lerp(linearRamp, softRamp, 0.35);
    float crownGroove = smoothstep(0.024, 0.0, d) * 0.045 * beadFade;
    float panBead1 = smoothstep(0.028, 0.008, abs(u - 0.14));
    float panBead2 = smoothstep(0.028, 0.008, abs(u - 0.30));
    float beads = (panBead1 + panBead2) * 0.085 * beadFade;
    return saturate(rib - crownGroove + beads);
}

void ApplyAluzincRoofRelief(float3 positionOS, float3 viewDirectionWS, float3 geometricNormal,
    float3 normalOS, inout SurfaceData surface, inout half3 normalWS)
{
    float3 acrossOS, downOS;
    RoofSlopeBasisOS(normalOS, acrossOS, downOS);
    float3 acrossWS = SafeNormalize(TransformObjectToWorldDir(acrossOS, false));
    float3 downWS = SafeNormalize(TransformObjectToWorldDir(downOS, false));
    float2 plane = float2(dot(positionOS, acrossOS), dot(positionOS, downOS));
    float2 footprint = fwidth(plane);
    float pixel = max(0.0005, max(footprint.x, footprint.y));

    const float ribPitch = 0.25;
    const float ribDepth = 0.036;
    float facing = max(0.22, dot(viewDirectionWS, geometricNormal));
    float parallaxFade = 1.0 - smoothstep(0.020, 0.090, pixel);
    float beadFade = 1.0 - smoothstep(0.015, 0.055, pixel);
    float normalFade = 1.0 - smoothstep(0.075, 0.240, pixel);

    float2 pHit = plane;
    float hHit = AluzincProfile(frac(plane.x / ribPitch), beadFade);
    UNITY_BRANCH
    if (parallaxFade > 0.001) {
        float2 viewDir = float2(dot(viewDirectionWS, acrossWS), dot(viewDirectionWS, downWS)) / facing;
        float2 maxShift = viewDir * (ribDepth * parallaxFade);
        float prevH = 1.0;
        float prevS = AluzincProfile(frac((plane.x + maxShift.x) / ribPitch), beadFade);
        float bestT = 0.0;
        bool hit = prevS >= 1.0;
        if (hit) bestT = 1.0;
        [unroll]
        for (int i = 1; i <= 10; i++) {
            if (!hit) {
                float t = 1.0 - (float)i / 10.0;
                float s = AluzincProfile(frac((plane.x + maxShift.x * t) / ribPitch), beadFade);
                if (s >= t) {
                    float denom = (prevH - prevS) + (s - t);
                    float f = denom > 0.0001 ? saturate((prevH - prevS) / denom) : 0.5;
                    bestT = lerp(prevH, t, f);
                    hit = true;
                }
                prevH = t;
                prevS = s;
            }
        }
        pHit = plane + maxShift * bestT;
        hHit = AluzincProfile(frac(pHit.x / ribPitch), beadFade);
    }

    float u = frac(pHit.x / ribPitch);
    float du = max(0.004, pixel * 0.45 / ribPitch);
    float hL = AluzincProfile(frac(u - du), beadFade);
    float hR = AluzincProfile(frac(u + du), beadFade);
    float slopeAcross = (hR - hL) / (2.0 * du * ribPitch) * ribDepth * normalFade;
    float slopeDown = 0.0;

    float2 sheetId = float2(floor(pHit.x), floor(pHit.y * 0.5));
    half sheetVar = (half)((RoofHash(sheetId) - 0.5) * 0.05 * (1.0 - min(1.0, pixel * 2.0)));
    surface.albedo *= 1.0h + sheetVar;

    float flankDist = abs(u - 0.68);
    float baseCrevice = smoothstep(0.045, 0.0, abs(flankDist - 0.220)) * (1.0 - hHit * 0.6);
    float crownBand = smoothstep(0.115, 0.075, flankDist);
    float shoulderEdge = smoothstep(0.025, 0.0, abs(flankDist - 0.098)) * beadFade;
    float leftFlank = smoothstep(0.42, 0.52, u) * (1.0 - smoothstep(0.55, 0.60, u));
    float rightFlank = smoothstep(0.76, 0.81, u) * (1.0 - smoothstep(0.88, 0.94, u));
    half luma = dot(surface.albedo, half3(0.299h, 0.587h, 0.114h));
    surface.albedo *= (half)(1.0 - baseCrevice * 0.22 * normalFade + leftFlank * 0.14 * normalFade - rightFlank * 0.26 * normalFade);
    surface.albedo += half3(0.035h, 0.035h, 0.035h) * (half)shoulderEdge * (0.35h + 0.65h * luma);
    surface.smoothness = lerp(surface.smoothness, 0.73h, (half)(crownBand * 0.65 * normalFade));
    surface.smoothness = lerp(surface.smoothness, 0.48h, (half)(baseCrevice * normalFade));

    // Transverse sheet overlap lap seam every 2.0 m down-slope.
    float lapLocal = frac(pHit.y * 0.5) * 2.0;
    float lapFilter = max(0.003, pixel * 0.8);
    float lapShadow = (1.0 - smoothstep(0.005, 0.015 + lapFilter, lapLocal)) * normalFade;
    float lapEdge = smoothstep(2.0 - 0.010 - lapFilter, 2.0 - 0.002, lapLocal) * beadFade;
    surface.albedo *= (half)(1.0 - lapShadow * 0.64);
    surface.albedo += half3(0.06h, 0.06h, 0.06h) * (half)lapEdge;
    slopeDown -= lapShadow * 0.65;
    surface.smoothness = lerp(surface.smoothness, 0.28h, (half)lapShadow);

    // EPDM-sealed hex washer-head self-drilling fasteners every 1.0 m in each pan.
    float screwFade = 1.0 - smoothstep(0.008, 0.036, pixel);
    UNITY_BRANCH
    if (screwFade > 0.001) {
        float sx = (u - 0.22) * ribPitch;
        float sy = frac(pHit.y + 0.58) - 0.5;
        float r = length(float2(sx, sy));
        float f = max(0.0014, pixel * 0.55);
        float washer = (1.0 - smoothstep(0.0105 - f, 0.0105 + f, r)) * screwFade;
        float head = (1.0 - smoothstep(0.0062 - f, 0.0062 + f, r)) * screwFade;
        float screwDrop = (1.0 - smoothstep(0.0095 - f, 0.0145 + f, length(float2(sx - 0.0025, sy - 0.0045)))) * (1.0 - washer) * screwFade;
        surface.albedo *= (half)(1.0 - screwDrop * 0.45);
        surface.albedo = lerp(surface.albedo, surface.albedo * 0.24h, (half)washer);
        half3 boltMetal = max(surface.albedo * 1.35h, half3(0.45h, 0.48h, 0.52h));
        surface.albedo = lerp(surface.albedo, boltMetal, (half)head);
        surface.smoothness = lerp(surface.smoothness, 0.16h, (half)washer);
        surface.smoothness = lerp(surface.smoothness, 0.80h, (half)head);
        float rim = washer - head;
        float2 radial = float2(sx, sy) / max(0.0008, r);
        slopeAcross += radial.x * rim * 0.35;
        slopeDown += radial.y * rim * 0.35;
    }

    normalWS = normalize(normalWS - (half3)acrossWS * (half)slopeAcross - (half3)downWS * (half)slopeDown);
}

float RoofTileBarrel(float u, float v)
{
    float halfW = lerp(0.350, 0.382, v);
    float dx = (u - 0.5) / halfW;
    float inside = max(0.0, 1.0 - dx * dx);
    float arch = sqrt(inside);
    float valleyU = saturate((abs(u - 0.5) - halfW) / max(0.01, 0.5 - halfW));
    float trough = 0.06 * valleyU * valleyU;
    return max(arch, trough);
}

float RoofTileHeight(float2 p)
{
    const float tileW = 0.25;
    const float courseH = 0.33333333;
    float u = frac(p.x / tileW);
    float v = frac(p.y / courseH);
    float arch = RoofTileBarrel(u, v);
    float tilt = 0.14 * v;
    float lipT = saturate((v - 0.905) / 0.095);
    float lipCap = sqrt(max(0.0, 1.0 - lipT * lipT));
    float body = (0.10 + 0.76 * arch + tilt) * lerp(1.0, lipCap, smoothstep(0.895, 0.915, v));
    return saturate(body);
}

void ApplyRoofTileRelief(float3 positionOS, float3 viewDirectionWS, float3 geometricNormal,
    float3 normalOS, inout SurfaceData surface, inout half3 normalWS)
{
    float3 acrossOS, downOS;
    RoofSlopeBasisOS(normalOS, acrossOS, downOS);
    float3 acrossWS = SafeNormalize(TransformObjectToWorldDir(acrossOS, false));
    float3 downWS = SafeNormalize(TransformObjectToWorldDir(downOS, false));
    float2 plane = float2(dot(positionOS, acrossOS), dot(positionOS, downOS));
    float2 footprint = fwidth(plane);
    float pixel = max(0.0005, max(footprint.x, footprint.y));

    const float tileW = 0.25;
    const float courseH = 0.33333333;
    const float tileDepth = 0.052;
    float facing = max(0.28, dot(viewDirectionWS, geometricNormal));
    float parallaxFade = 1.0 - smoothstep(0.022, 0.095, pixel);
    float normalFade = 1.0 - smoothstep(0.085, 0.260, pixel);

    float2 pHit = plane;
    UNITY_BRANCH
    if (parallaxFade > 0.001) {
        float2 viewDir = float2(dot(viewDirectionWS, acrossWS), dot(viewDirectionWS, downWS)) / facing;
        float2 maxShift = viewDir * (tileDepth * parallaxFade);
        float prevH = 1.0;
        float prevS = RoofTileHeight(plane + maxShift);
        float bestT = 0.0;
        bool hit = prevS >= 1.0;
        if (hit) bestT = 1.0;
        [unroll]
        for (int i = 1; i <= 10; i++) {
            if (!hit) {
                float t = 1.0 - (float)i / 10.0;
                float s = RoofTileHeight(plane + maxShift * t);
                if (s >= t) {
                    float denom = (prevH - prevS) + (s - t);
                    float f = denom > 0.0001 ? saturate((prevH - prevS) / denom) : 0.5;
                    bestT = lerp(prevH, t, f);
                    hit = true;
                }
                prevH = t;
                prevS = s;
            }
        }
        pHit = plane + maxShift * bestT;
    }

    float col = floor(pHit.x / tileW);
    float row = floor(pHit.y / courseH);
    float u = frac(pHit.x / tileW);
    float v = frac(pHit.y / courseH);
    float arch = RoofTileBarrel(u, v);

    float eps = max(0.0035, pixel * 0.35);
    float hL = RoofTileHeight(pHit - float2(eps, 0.0));
    float hR = RoofTileHeight(pHit + float2(eps, 0.0));
    float hU = RoofTileHeight(pHit - float2(0.0, eps));
    float hD = RoofTileHeight(pHit + float2(0.0, eps));
    float slopeAcross = (hR - hL) / (2.0 * eps) * tileDepth * normalFade;
    float slopeDown = (hD - hU) / (2.0 * eps) * tileDepth * normalFade;

    float h1 = RoofHash(float2(col, row));
    float h2 = RoofHash(float2(col * 1.37 + 19.1, row * 2.13 + 7.3));
    float h3 = RoofHash(float2(col * 0.73 + 5.7, row * 1.61 + 31.9));
    half tileVarFade = (half)(1.0 - smoothstep(0.18, 0.55, pixel));
    half3 kilnTint = half3(
        (half)(0.90 + h1 * 0.21),
        (half)(0.85 + h2 * 0.24 + (h1 - 0.5) * 0.05),
        (half)(0.80 + h3 * 0.22));
    surface.albedo *= lerp(half3(1.0h, 1.0h, 1.0h), kilnTint, tileVarFade);

    float crownHighlight = smoothstep(0.45, 0.96, arch);
    float streak = sin(u * 37.7 + h2 * 6.283) * 0.022 * (1.0 - smoothstep(0.015, 0.06, pixel));
    surface.albedo *= (half)(1.0 + crownHighlight * 0.075 * normalFade + streak);

    float valleyMask = 1.0 - smoothstep(0.05, 0.44, arch);
    float sideSeam = (1.0 - smoothstep(0.008, 0.036 + pixel * 1.2, min(u, 1.0 - u))) * normalFade;
    surface.albedo *= (half)(1.0 - valleyMask * 0.36 * normalFade - sideSeam * 0.24);

    float upperArch = RoofTileBarrel(u, 1.0);
    float shadowLen = 0.105 + 0.155 * upperArch;
    float shadowEdge = max(0.016, pixel * 1.6);
    float courseShadow = (1.0 - smoothstep(shadowLen - shadowEdge, shadowLen + shadowEdge * 1.4, v)) * (0.35 + 0.65 * normalFade);
    float undercut = (1.0 - smoothstep(0.012, 0.052 + shadowEdge, v)) * normalFade;
    surface.albedo *= (half)(1.0 - courseShadow * 0.60 - undercut * 0.30);

    float frontLip = smoothstep(0.84, 0.91, v) * (1.0 - smoothstep(0.95, 1.0, v)) * arch * normalFade;
    surface.albedo *= (half)(1.0 + frontLip * 0.12);

    surface.smoothness = lerp(surface.smoothness, 0.30h, (half)(crownHighlight * 0.7 * normalFade));
    surface.smoothness = lerp(surface.smoothness, 0.08h, (half)saturate(valleyMask * 0.7 + courseShadow * 0.8));

    normalWS = normalize(normalWS - (half3)acrossWS * (half)slopeAcross - (half3)downWS * (half)slopeDown);
}

float MarbleHash(float2 p)
{
    return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453123);
}

void ApplyMarbleTileRelief(float3 positionWS, float3 viewDirectionWS, float3 geometricNormal,
    float4 profile, inout SurfaceData surface, inout half3 normalWS,
    out half tileSpecMask, out half tileBevelMask, out half tileAoMask, out float2 tileTilt)
{
    tileSpecMask = 1.0h;
    tileBevelMask = 0.0h;
    tileAoMask = 1.0h;
    tileTilt = float2(0.0, 0.0);

    float facing = dot(viewDirectionWS, geometricNormal);
    bool floorOrCeil = abs(geometricNormal.y) > 0.9;
    bool wallFace = abs(geometricNormal.y) < 0.1;
    UNITY_BRANCH
    if (!(floorOrCeil || wallFace) || facing <= 0.0) return;

    float3 positionOS = TransformWorldToObject(positionWS);
    float3 normalOS = TransformWorldToObjectNormal(geometricNormal);
    float3 rayOS = TransformWorldToObjectDir(-viewDirectionWS, false);

    float3 acrossOS = wallFace && abs(normalOS.x) > abs(normalOS.z) ? float3(0.0, 0.0, 1.0) : float3(1.0, 0.0, 0.0);
    float3 upOS = wallFace ? float3(0.0, 1.0, 0.0) : float3(0.0, 0.0, 1.0);
    float2 plane = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    float2 ray = float2(dot(rayOS, acrossOS), dot(rayOS, upOS)) / max(0.04, -dot(rayOS, normalOS));

    float tileSize = max(0.1, profile.y);
    float jointWidthM = profile.z > 0.0 ? profile.z : 0.0040;
    float jointDepthM = profile.w > 0.0 ? profile.w : 0.0026;
    const float bevelWidthM = 0.009;
    const float aoWidthM = 0.018;

    float2 footprintM = fwidth(plane);
    float pixelM = max(0.0005, max(footprintM.x, footprintM.y));
    float detailFade = 1.0 - smoothstep(0.04, 0.22, pixelM);

    float2 cycles = plane / tileSize;
    float2 tileId = floor(cycles + 0.5 * (jointWidthM / tileSize));
    float2 tileLocalM = frac(cycles) * tileSize;
    float2 distEdgeM = min(tileLocalM, tileSize - tileLocalM);
    float2 jointWidth = jointWidthM / tileSize;
    float2 footprint = footprintM / tileSize;
    float2 phase = frac(cycles + jointWidth * 0.5);
    float2 gap = float2(
        FinishBand(phase.x, jointWidth.x, footprint.x),
        FinishBand(phase.y, jointWidth.y, footprint.y));

    float2 travel = clamp(ray * jointDepthM / tileSize, -jointWidth, jointWidth);
    float2 sideWidth = abs(travel);
    float2 sidePhase = phase - (jointWidth - sideWidth) * step(0.0, travel);
    float2 side = float2(
        FinishBand(sidePhase.x, sideWidth.x, footprint.x),
        FinishBand(sidePhase.y, sideWidth.y, footprint.y));
    half joint = (half)max(gap.x, gap.y);
    half visibleSide = (half)min(joint, max(side.x, side.y));

    float hTone = MarbleHash(tileId + float2(0.5, 1.7)) - 0.5;
    float hRough = MarbleHash(tileId * 1.47 + float2(5.3, 2.1)) - 0.5;
    float hLx = MarbleHash(tileId * 1.13 + float2(3.7, 19.3)) - 0.5;
    float hLy = MarbleHash(tileId * 1.71 + float2(11.1, 7.9)) - 0.5;
    float2 lippage = float2(hLx, hLy) * (0.032 * detailFade);
    surface.albedo *= (half)(1.0 + hTone * 0.068 * (1.0 - smoothstep(0.10, 0.45, pixelM)));

    float halfJoint = jointWidthM * 0.5;
    float2 distFromJointM = max(float2(0.0, 0.0), distEdgeM - halfJoint);
    float2 edgeSign = float2(
        tileLocalM.x < tileSize * 0.5 ? -1.0 : 1.0,
        tileLocalM.y < tileSize * 0.5 ? -1.0 : 1.0);
    float bevelFade = 1.0 - smoothstep(0.008, 0.045, pixelM);
    float bevelX = (1.0 - smoothstep(0.0, bevelWidthM, distFromJointM.x)) * (1.0 - gap.x) * bevelFade;
    float bevelY = (1.0 - smoothstep(0.0, bevelWidthM, distFromJointM.y)) * (1.0 - gap.y) * bevelFade;
    float2 bevelSlope = edgeSign * float2(bevelX, bevelY) * 0.42;

    float minEdgeDist = min(distFromJointM.x, distFromJointM.y);
    half ao = (half)(1.0 - (1.0 - smoothstep(0.0, aoWidthM, minEdgeDist)) * 0.09 * detailFade);
    surface.albedo *= ao;

    half luma = dot(surface.albedo, half3(0.2126h, 0.7152h, 0.0722h));
    half3 groutCol = lerp(surface.albedo * 0.42h + half3(0.018h, 0.018h, 0.018h),
        surface.albedo * 0.56h + half3(0.024h, 0.024h, 0.024h), smoothstep(0.04h, 0.25h, luma));
    groutCol *= 1.0h + visibleSide * 0.20h;
    surface.albedo = lerp(surface.albedo, groutCol, joint);

    half baseRough = 1.0h - surface.smoothness;
    half mineralRough = clamp((0.88h - luma) * 0.05h, -0.025h, 0.030h);
    half slabRough = clamp(baseRough + (half)(hRough * 0.045) + mineralRough, 0.11h, 0.32h);
    half bevelAmt = (half)max(bevelX, bevelY);
    half finalRough = lerp(slabRough, 0.88h, joint);
    finalRough = lerp(finalRough, min(0.46h, slabRough + 0.12h), bevelAmt * 0.55h);
    surface.smoothness = 1.0h - finalRough;

    float2 groutSlope = -sign(travel) * side * 0.85;
    float2 netTilt = lippage + bevelSlope;
    tileTilt = netTilt;
    float3 acrossWS = SafeNormalize(TransformObjectToWorldDir(acrossOS, false));
    float3 upWS = SafeNormalize(TransformObjectToWorldDir(upOS, false));
    normalWS = normalize(normalWS * (1.0h - visibleSide * 0.55h)
        + (half3)acrossWS * (half)(groutSlope.x + netTilt.x)
        + (half3)upWS * (half)(groutSlope.y + netTilt.y));

    tileSpecMask = 1.0h - joint;
    tileBevelMask = bevelAmt * tileSpecMask;
    tileAoMask = ao;
}

void ApplyCeramicTileRelief(float3 positionOS, float3 rayOS, float3 normalOS,
    float4 profile, inout SurfaceData surface, inout half3 normalWS)
{
    // 16 x 4 vertical glazed ceramic strip tiles per 1 m^2 (0.0625 m x 0.25 m).
    bool wall = abs(normalOS.y) < 0.5;
    float3 acrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 upOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    float2 tileSize = profile.yz;
    float2 jointMetres = float2(0.004, 0.005);
    float depth = profile.w;

    float2 planePosition = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    float2 ray = float2(dot(rayOS, acrossOS), dot(rayOS, upOS)) / max(0.035, -dot(rayOS, normalOS));
    float2 cycles = planePosition / tileSize;
    float2 jointWidth = jointMetres / tileSize;
    float2 footprint = fwidth(cycles);
    float2 phase = frac(cycles + jointWidth * 0.5);
    float2 gap = float2(FinishBand(phase.x, jointWidth.x, footprint.x),
        FinishBand(phase.y, jointWidth.y, footprint.y));
    float2 travel = clamp(ray * depth / tileSize, -jointWidth, jointWidth);
    float2 sideWidth = abs(travel);
    float2 sidePhase = phase - (jointWidth - sideWidth) * step(0.0, travel);
    float2 side = float2(FinishBand(sidePhase.x, sideWidth.x, footprint.x),
        FinishBand(sidePhase.y, sideWidth.y, footprint.y));
    half joint = max(gap.x, gap.y);
    half visibleSide = min(joint, max(side.x, side.y));

    // Subtle kiln-glazed pillow curvature across each tile so reflections roll across strips.
    float2 tileUv = saturate((phase - jointWidth) / max(float2(0.01, 0.01), 1.0 - jointWidth));
    float pillowFade = 1.0 - smoothstep(0.18, 0.55, max(footprint.x, footprint.y));
    float2 pillow = (tileUv - 0.5) * 2.0 * (1.0 - joint) * pillowFade;

    float2 tileId = floor(cycles + jointWidth * 0.5);
    half variation = (half)((RoofHash(tileId) - 0.5) * 0.05 * (1.0 - smoothstep(0.25, 0.85, max(footprint.x, footprint.y))));
    surface.albedo *= 1.0h + variation * (1.0h - joint);

    float2 slope = -sign(travel) * side * 0.72 + pillow * float2(0.12, 0.045);
    float3 sideOS = slope.x * acrossOS + slope.y * upOS;
    normalWS = normalize(normalWS * (1.0h - visibleSide * 0.55h) + TransformObjectToWorldDir(sideOS, false));
    surface.albedo *= 1.0h - joint * 0.42h + visibleSide * 0.18h;
    surface.smoothness = lerp(0.82h, 0.14h, joint);
}

void ApplyFinishRelief(float3 positionWS, float3 viewDirectionWS, float3 geometricNormal,
    float4 profile, half3 tint, bool bakedJoints, inout SurfaceData surface, inout half3 normalWS)
{
    // Trace into the painted face in original mesh coordinates so moving a tray
    // moves its finish, including at chunk boundaries.
    bool concrete = profile.x == CONCRETE_RELIEF;
    bool aluzinc = profile.x == ALUZINC_RELIEF;
    bool roofTile = profile.x == ROOF_TILE_RELIEF;
    bool ceramic = profile.x == CERAMIC_TILE_RELIEF;
    bool concreteWall = concrete && abs(geometricNormal.y) < 0.001;
    bool concreteFloor = concrete && geometricNormal.y > 0.999;
    bool lattice = profile.x == TRIANGULAR_LATTICE_RELIEF || profile.x == TRIANGULAR_LATTICE_CROSS_RELIEF;
    bool strips = profile.x == 11.0 || profile.x == 12.0;
    bool ceiling = ((profile.x >= 1.0 && profile.x <= 3.0) || lattice || strips) && geometricNormal.y < -0.9;
    UNITY_BRANCH
    if (!(bakedJoints || concreteWall || concreteFloor || ceiling || aluzinc || roofTile || ceramic)
        || dot(viewDirectionWS, geometricNormal) <= 0.0) return;
    float3 positionOS = TransformWorldToObject(positionWS);
    if (aluzinc) {
        ApplyAluzincRoofRelief(positionOS, viewDirectionWS, geometricNormal,
            TransformWorldToObjectNormal(geometricNormal), surface, normalWS);
        return;
    }
    if (roofTile) {
        ApplyRoofTileRelief(positionOS, viewDirectionWS, geometricNormal,
            TransformWorldToObjectNormal(geometricNormal), surface, normalWS);
        return;
    }
    float3 rayOS = TransformWorldToObjectDir(-viewDirectionWS, false);
    if (ceramic) {
        ApplyCeramicTileRelief(positionOS, rayOS, TransformWorldToObjectNormal(geometricNormal),
            profile, surface, normalWS);
        return;
    }
    if (strips) {
        bool crosswise = profile.x == 12.0;
        float2 plane = crosswise ? positionOS.zx : positionOS.xz;
        float2 ray = (crosswise ? rayOS.zx : rayOS.xz) / max(0.035, rayOS.y);
        // Cassette perimeter and four folded strip seams. Match finishRelief.ts.
        float stripScale = 444.0 / 490.0;
        float3 pitch = float3(2.0, 2.0, 0.375 * stripScale);
        float3 cycles = float3(plane, plane.y - 1.0 + 0.9375 * stripScale) / pitch;
        float3 width = float3(88.0 / 256.0, 68.0 / 256.0, 0.020 * stripScale) / pitch;
        float3 footprint = fwidth(cycles);
        float3 phase = frac(cycles + width * 0.5);
        float3 travel = clamp(float3(ray, ray.y) * float3(0.065, 0.065, 0.018) / pitch, -width, width);
        float3 sideWidth = abs(travel);
        float3 sidePhase = phase - (width - sideWidth) * step(0.0, travel);
        float2 cassette = frac(plane / 2.0) * 2.0;
        float2 insideFrame = step(float2(44.0, 34.0) / 256.0, cassette)
            * step(cassette, float2(468.0, 478.0) / 256.0);
        float interiorRow = step(0.32, cassette.y) * step(cassette.y, 1.68);
        float3 side = float3(FinishBand(sidePhase.x, sideWidth.x, footprint.x) * insideFrame.y,
            FinishBand(sidePhase.y, sideWidth.y, footprint.y) * insideFrame.x,
            FinishBand(sidePhase.z, sideWidth.z, footprint.z) * interiorRow * insideFrame.x);
        float visibleSide = max(side.x, max(side.y, side.z));
        float3 slope = -sign(travel) * side;
        float3 normalOS = crosswise ? float3(slope.y + slope.z, 0.0, slope.x)
            : float3(slope.x, 0.0, slope.y + slope.z);
        normalWS = normalize(normalWS * (1.0 - 0.7 * visibleSide) + TransformObjectToWorldNormal(normalOS, false));
        surface.albedo *= 1.0 + 2.5 * visibleSide;
        surface.smoothness = lerp(surface.smoothness, 0.48, visibleSide);
        return;
    }
    if (lattice) {
        ApplyTriangularLattice(positionOS, rayOS, profile, tint, surface, normalWS);
        return;
    }
    if (profile.x < 3.0) {
        ApplyBaffleRelief(positionOS, rayOS, profile, tint, surface, normalWS);
        return;
    }

    float3 normalOS = TransformWorldToObjectNormal(geometricNormal);
    bool wall = profile.x == 4.0 || concreteWall;
    float3 acrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 upOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    float2 planePosition = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    float2 ray = float2(dot(rayOS, acrossOS), dot(rayOS, upOS)) / max(0.035, -dot(rayOS, normalOS));
    float2 panelSize = concreteFloor ? profile.yy : profile.yz;
    float jointWidth = concrete ? (concreteWall ? 0.010 : 0.007) : (profile.x == 5.0 ? 0.009 : 0.012);
    half jointShade = concrete ? (concreteWall ? 0.57h : 0.45h) : 0.65h;
    if (concreteWall) ApplyConcreteFormwork(planePosition, panelSize, acrossOS, upOS, surface, normalWS);
    ApplyPanelRelief(planePosition, ray, acrossOS, upOS, panelSize, jointWidth, profile.w, jointShade,
        surface, normalWS);
}

#endif
