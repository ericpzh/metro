#ifndef METRO_STATION_FINISH_RELIEF
#define METRO_STATION_FINISH_RELIEF

static const float CONCRETE_RELIEF = 6.0;
static const float ALUZINC_RELIEF = 7.0;
static const float ROOF_TILE_RELIEF = 8.0;
static const float TRIANGULAR_LATTICE_RELIEF = 9.0;
static const float TRIANGULAR_LATTICE_CROSS_RELIEF = 10.0;
static const float CERAMIC_TILE_RELIEF = 14.0;
static const float MARBLE_RELIEF = 13.0;

// Oriented plan faces carry a document-XY tangent `(tx, ty)` and metre UVs.
// A zero tangent keeps the stock world-axis projection on ordinary faces in the same batch.
void ApplyFinishFrameOS(float3 normalOS, float2 finishAxis, float2 rawUv,
    inout float3 acrossOS, inout float3 upOS, inout float2 plane)
{
    if (dot(finishAxis, finishAxis) < 0.5) return;
    acrossOS = float3(finishAxis.x, 0.0, finishAxis.y);
    upOS = abs(normalOS.y) < 0.5 ? float3(0.0, 1.0, 0.0) : float3(-finishAxis.y, 0.0, finishAxis.x);
    plane = rawUv;
}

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

void ApplyBaffleRelief(float3 positionOS, float3 rayOS, float3 normalOS, float4 profile, half3 tint,
    float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS)
{
    bool wall = abs(normalOS.y) < 0.5;
    float3 acrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 upOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    float2 basePos = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    ApplyFinishFrameOS(normalOS, finishAxis, rawUv, acrossOS, upOS, basePos);
    float2 baseRay = float2(dot(rayOS, acrossOS), dot(rayOS, upOS));
    bool crosswise = profile.x == 2.0;
    float2 planePosition = crosswise ? basePos.yx : basePos;
    float2 ray = crosswise ? baseRay.yx : baseRay;
    float throughRecess = profile.w / max(0.025, -dot(rayOS, normalOS));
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
    float3 sideOS = (crosswise ? upOS : acrossOS) * -sign(sweep);
    half3 sideWS = TransformObjectToWorldNormal(sideOS, false);
    normalWS = normalize(normalWS * (1.0h - side) + sideWS * side);
}

void ApplyTriangularLattice(float3 positionOS, float3 rayOS, float3 normalOS, float4 profile, half3 tint,
    float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS)
{
    // Match ceilingLattice.ts in original station metres.
    bool wall = abs(normalOS.y) < 0.5;
    float3 acrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 upOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    bool crosswise = profile.x == TRIANGULAR_LATTICE_CROSS_RELIEF;
    float2 basePos = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    ApplyFinishFrameOS(normalOS, finishAxis, rawUv, acrossOS, upOS, basePos);
    float2 plane = basePos / profile.y;
    float3 cycle = float3(plane, crosswise ? plane.x + plane.y : plane.x - plane.y);
    float3 footprint = fwidth(cycle);
    float2 baseRay = float2(dot(rayOS, acrossOS), dot(rayOS, upOS));
    float2 recess = baseRay * (profile.w / (profile.y * max(0.025, -dot(rayOS, normalOS))));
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
    float3 diagOS = normalize(crosswise ? acrossOS + upOS : acrossOS - upOS);
    float3 sideOS = sideWeight.x * acrossOS + sideWeight.y * upOS + sideWeight.z * diagOS;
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
    float3 normalOS, float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS)
{
    float3 acrossOS, downOS;
    RoofSlopeBasisOS(normalOS, acrossOS, downOS);
    float2 plane = float2(dot(positionOS, acrossOS), dot(positionOS, downOS));
    if (dot(finishAxis, finishAxis) >= 0.5) {
        acrossOS = float3(finishAxis.x, 0.0, finishAxis.y);
        downOS = -(abs(normalOS.y) < 0.5 ? float3(0.0, 1.0, 0.0) : float3(-finishAxis.y, 0.0, finishAxis.x));
        plane = float2(rawUv.x, -rawUv.y);
    }
    float3 acrossWS = SafeNormalize(TransformObjectToWorldDir(acrossOS, false));
    float3 downWS = SafeNormalize(TransformObjectToWorldDir(downOS, false));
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
    float3 normalOS, float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS)
{
    float3 acrossOS, downOS;
    RoofSlopeBasisOS(normalOS, acrossOS, downOS);
    float2 plane = float2(dot(positionOS, acrossOS), dot(positionOS, downOS));
    if (dot(finishAxis, finishAxis) >= 0.5) {
        acrossOS = float3(finishAxis.x, 0.0, finishAxis.y);
        downOS = -(abs(normalOS.y) < 0.5 ? float3(0.0, 1.0, 0.0) : float3(-finishAxis.y, 0.0, finishAxis.x));
        plane = float2(rawUv.x, -rawUv.y);
    }
    float3 acrossWS = SafeNormalize(TransformObjectToWorldDir(acrossOS, false));
    float3 downWS = SafeNormalize(TransformObjectToWorldDir(downOS, false));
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
    float4 profile, float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS,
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
    ApplyFinishFrameOS(normalOS, finishAxis, rawUv, acrossOS, upOS, plane);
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
    float4 profile, float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS)
{
    // 16 x 4 vertical glazed ceramic strip tiles per 1 m^2 (0.0625 m x 0.25 m).
    bool wall = abs(normalOS.y) < 0.5;
    float3 acrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 upOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    float2 tileSize = profile.yz;
    float2 jointMetres = float2(0.004, 0.005);
    float depth = profile.w;

    float2 planePosition = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    ApplyFinishFrameOS(normalOS, finishAxis, rawUv, acrossOS, upOS, planePosition);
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

float StripModPos(float x, float period)
{
    return frac(x / period) * period;
}

float3 EvalExtrudedStripBar(float coord, float rayAxis, float period, float center,
    float widthM, float depthM, float fpCycle, float maxSweepM)
{
    float bw = widthM / period;
    float start = center - widthM * 0.5;
    float phase = frac((coord - start) / period);
    float front = FinishBand(phase, bw, fpCycle);
    float trueSweep = rayAxis * depthM / period;
    float sweepM = clamp(rayAxis * depthM, -maxSweepM, maxSweepM);
    float sweep = sweepM / period;
    float covered = FinishBand(phase + max(0.0, sweep), min(1.0, bw + abs(sweep)), fpCycle);
    float side = max(0.0, covered - front);
    float u = frac(phase);
    float gapU = u < bw * 0.5 ? (1.0 - bw) : max(0.0, u - bw);
    float distFromEdge = sweep > 0.0 ? (1.0 - bw) - gapU : gapU;
    float visSpan = max(0.0004, abs(trueSweep));
    float tDepth = lerp(saturate(distFromEdge / visSpan), 0.5, smoothstep(0.25, 0.75, fpCycle));
    return float3(front, side, tDepth);
}

void AccumulateStripBar(float3 bar, float depthM, float raySign, float3 axisDir, float mask,
    inout float bestFront, inout float bestSide, inout float bestZ, inout float bestT, inout float3 bestSideNormal)
{
    float f = bar.x * mask;
    float s = bar.y * mask;
    float cov = min(1.0, f + s);
    if (cov <= 0.001) return;
    float zHit = f >= s ? 0.0 : bar.z * depthM;
    if (f > 0.001) {
        bestFront = max(bestFront, f);
    }
    if (s > 0.001 && (zHit < bestZ || bestSide <= 0.001)) {
        bestZ = zHit;
        bestT = bar.z;
        bestSide = max(bestSide, s);
        bestSideNormal = axisDir * (-raySign);
    } else if (s > 0.001) {
        bestSide = max(bestSide, s);
    }
}

void ApplyMetalStripRelief(float3 positionOS, float3 rayOS, float3 normalOS, float3 geometricNormal,
    bool crosswise, half3 tint, float2 finishAxis, float2 rawUv, inout SurfaceData surface, inout half3 normalWS)
{
    // Match `game/src/render/ceilingStrips.ts` 1:1 in document metres (4.0 m x 2.0 m module).
    bool wall = abs(normalOS.y) < 0.5;
    float3 baseAcrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 baseUpOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    float2 basePos = float2(dot(positionOS, baseAcrossOS), dot(positionOS, baseUpOS));
    ApplyFinishFrameOS(normalOS, finishAxis, rawUv, baseAcrossOS, baseUpOS, basePos);
    float2 baseRay = float2(dot(rayOS, baseAcrossOS), dot(rayOS, baseUpOS));
    float2 plane = crosswise ? basePos.yx : basePos;
    float2 ray = (crosswise ? baseRay.yx : baseRay) / max(0.030, -dot(rayOS, normalOS));
    float3 acrossOS = crosswise ? baseUpOS : baseAcrossOS;
    float3 alongOS = crosswise ? baseAcrossOS : baseUpOS;
    float3 acrossDir = SafeNormalize(TransformObjectToWorldDir(acrossOS, false));
    float3 alongDir = SafeNormalize(TransformObjectToWorldDir(alongOS, false));

    float fpX4 = fwidth(plane.x * 0.25);
    float fpY2 = fwidth(plane.y * 0.5);
    float pixelM = max(0.0006, max(fpX4 * 4.0, fpY2 * 2.0));

    // Stock #dce0e6 powder-coated aluminum in linear RGB.
    float3 stripTint = float3(0.7157, 0.7454, 0.7913);

    const float beamDepth = 0.105;
    float rxSign = ray.x >= 0.0 ? 1.0 : -1.0;
    float rySign = ray.y >= 0.0 ? 1.0 : -1.0;

    // --- Group A & B: Foreground aluminum carrier frame + sparse open-grid bars (z = 0..0.105 m) ---
    float fgFront = 0.0;
    float fgSide = 0.0;
    float fgZ = 10.0;
    float fgT = 0.5;
    float3 fgSideNormal = float3(0.0, 0.0, 0.0);

    // Longitudinal main carrier box beams at x = 0.00, 2.00, 2.245 (period 4.0 m).
    AccumulateStripBar(EvalExtrudedStripBar(plane.x, ray.x, 4.0, 0.000, 0.070, beamDepth, fpX4, 1.85),
        beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
    AccumulateStripBar(EvalExtrudedStripBar(plane.x, ray.x, 4.0, 2.000, 0.070, beamDepth, fpX4, 1.85),
        beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
    AccumulateStripBar(EvalExtrudedStripBar(plane.x, ray.x, 4.0, 2.245, 0.056, beamDepth, fpX4, 0.36),
        beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);

    // Sparse open-grid longitudinal bars at x = 2.696, 3.119, 3.542 (423 mm pitch, 58 mm width -> 365 mm voids).
    AccumulateStripBar(EvalExtrudedStripBar(plane.x, ray.x, 4.0, 2.696, 0.058, beamDepth, fpX4, 0.365),
        beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
    AccumulateStripBar(EvalExtrudedStripBar(plane.x, ray.x, 4.0, 3.119, 0.058, beamDepth, fpX4, 0.365),
        beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
    AccumulateStripBar(EvalExtrudedStripBar(plane.x, ray.x, 4.0, 3.542, 0.058, beamDepth, fpX4, 0.365),
        beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);

    // Transverse main carrier beam at y = 0.00 (period 2.0 m), continuous across dense & sparse,
    // interrupted cleanly across the linear HVAC slot diffuser channel [2.035, 2.217].
    float3 barT0 = EvalExtrudedStripBar(plane.y, ray.y, 2.0, 0.000, 0.070, beamDepth, fpY2, 0.92);
    float zT0 = barT0.x >= barT0.y ? 0.0 : barT0.z * beamDepth;
    float uT0 = StripModPos(plane.x + ray.x * zT0, 4.0);
    float notDiffuserT0 = 1.0 - FinishBand(frac((uT0 - 2.035) * 0.25), 0.182 * 0.25, fpX4);
    AccumulateStripBar(barT0, beamDepth, rySign, alongDir, notDiffuserT0, fgFront, fgSide, fgZ, fgT, fgSideNormal);

    // Mid-bay transverse sparse cross-bar at y = 1.00 (period 2.0 m), inside sparse bay [2.245, 4.00].
    float3 barT1 = EvalExtrudedStripBar(plane.y, ray.y, 2.0, 1.000, 0.058, beamDepth, fpY2, 0.92);
    float zT1 = barT1.x >= barT1.y ? 0.0 : barT1.z * beamDepth;
    float uT1 = StripModPos(plane.x + ray.x * zT1, 4.0);
    float inSparseT1 = FinishBand(frac((uT1 - 2.245) * 0.25), 1.755 * 0.25, fpX4);
    AccumulateStripBar(barT1, beamDepth, rySign, alongDir, inSparseT1, fgFront, fgSide, fgZ, fgT, fgSideNormal);

    // --- Group E: Deep dark structural ceiling plenum (z = 0.165..0.30 m) ---
    float2 pSlab = plane + ray * 0.30;
    float slabMod = 0.86 + 0.28 * RoofHash(floor(pSlab * 1.5));
    float slabRib = FinishBand(frac((pSlab.y - 0.45) * 0.5), 0.11, fpY2);
    float3 plenumCol = lerp(float3(0.0085, 0.0098, 0.0128) * slabMod, float3(0.015, 0.017, 0.022), slabRib * 0.55);
    float plenumRough = 0.91;
    float plenumMetal = 0.03;
    float3 plenumNormal = geometricNormal;

    // Dark MEP cable tray & cylindrical conduit pipes at z = 0.235 m inside sparse bay.
    float2 pMep = plane + ray * 0.235;
    float uMep = StripModPos(pMep.x, 4.0);
    float trayMask = FinishBand(frac((uMep - 2.86) * 0.25), 0.30 * 0.25, fpX4);
    float trayRung = FinishBand(frac(pMep.y * 4.0), 0.14, fwidth(pMep.y * 4.0));
    float trayRail = FinishBand(frac((uMep - 2.86) * 0.25), 0.024 * 0.25, fpX4)
        + FinishBand(frac((uMep - 3.136) * 0.25), 0.024 * 0.25, fpX4);
    float trayCover = saturate(max(trayRail, trayMask * (0.28 + 0.55 * trayRung)));
    float3 trayCol = lerp(float3(0.014, 0.017, 0.023), float3(0.030, 0.035, 0.044), min(1.0, trayRail));
    plenumCol = lerp(plenumCol, trayCol, trayCover);
    plenumRough = lerp(plenumRough, 0.72, trayCover);

    // Two dark steel conduit pipes running longitudinally inside sparse bay (x = 2.52, 3.58).
    float pipe1 = FinishBand(frac((uMep - 2.496) * 0.25), 0.048 * 0.25, fpX4);
    float pipe2 = FinishBand(frac((uMep - 3.556) * 0.25), 0.048 * 0.25, fpX4);
    float pipeMask = saturate(pipe1 + pipe2);
    if (pipeMask > 0.001) {
        float pRel = pipe1 >= pipe2 ? (uMep - 2.52) / 0.024 : (uMep - 3.58) / 0.024;
        float cyl = sqrt(max(0.08, 1.0 - clamp(pRel * pRel, 0.0, 0.92)));
        float3 pipeCol = float3(0.024, 0.028, 0.036) * (0.55 + 0.65 * cyl);
        plenumCol = lerp(plenumCol, pipeCol, pipeMask);
        plenumRough = lerp(plenumRough, 0.56, pipeMask);
        plenumMetal = lerp(plenumMetal, 0.14, pipeMask);
        plenumNormal = normalize(lerp(plenumNormal, normalize(geometricNormal + acrossDir * (pRel * 0.55)), pipeMask));
    }

    // Dark steel unistrut hanger channels at z = 0.165 m (transverse every 1.0 m, offset 0.5 m).
    float2 pHanger = plane + ray * 0.165;
    float hangerMask = FinishBand(frac(pHanger.y - 0.476), 0.048, fwidth(pHanger.y));
    plenumCol = lerp(plenumCol, float3(0.022, 0.026, 0.034), hangerMask);
    plenumRough = lerp(plenumRough, 0.76, hangerMask);

    float3 bgCol = plenumCol;
    float bgRough = plenumRough;
    float bgMetal = plenumMetal;
    float3 bgNormal = plenumNormal;
    float bgDepth = 0.165;

    // --- Group D: Linear HVAC slot diffuser (x in [2.035, 2.217], z = 0.012..0.056 m) ---
    float2 pDiff = plane + ray * 0.012;
    float uDiff = StripModPos(pDiff.x, 4.0);
    float inDiff = FinishBand(frac((uDiff - 2.035) * 0.25), 0.182 * 0.25, fpX4);
    if (inDiff > 0.001) {
        float3 ductCol = float3(0.006, 0.007, 0.010);
        float fpVane = fwidth(pDiff.x / 0.0455);
        float3 vane = EvalExtrudedStripBar(uDiff - 2.035, ray.x, 0.0455, 0.0, 0.011, 0.024, fpVane, 0.0345);
        float vFront = vane.x;
        float vSide = vane.y;
        float vCov = min(1.0, vFront + vSide);
        float vShade = lerp(0.40, 0.14, vane.z);
        float3 vaneCol = stripTint * (0.88 * vFront + 0.85 * vShade * vSide);
        float3 diffCol = ductCol * (1.0 - vCov) + vaneCol;
        float3 diffNorm = normalize(geometricNormal * (1.0 - 0.65 * vSide) + acrossDir * (-rxSign * vSide * 0.65));
        bgCol = lerp(bgCol, diffCol, inDiff);
        bgRough = lerp(bgRough, lerp(0.90, 0.42, vCov), inDiff);
        bgMetal = lerp(bgMetal, lerp(0.02, 0.14, vCov), inDiff);
        bgNormal = normalize(lerp(bgNormal, diffNorm, inDiff));
        bgDepth = lerp(bgDepth, 0.012, inDiff);
    }

    // --- Group C: Dense metal strip cassette (x in [0.035, 1.965], y in [0.035, 1.965], z = 0.016..0.048 m) ---
    float2 pDense = plane + ray * 0.016;
    float uD = StripModPos(pDense.x, 4.0);
    float vD = StripModPos(pDense.y, 2.0);
    float inDenseBay = FinishBand(frac((uD - 0.035) * 0.25), 1.930 * 0.25, fpX4)
        * FinishBand(frac((vD - 0.035) * 0.5), 1.930 * 0.5, fpY2);
    if (inDenseBay > 0.001) {
        float3 denseCol = float3(0.014, 0.016, 0.021);
        float denseRough = 0.86;
        float denseMetal = 0.03;
        float3 denseNormal = geometricNormal;
        float denseZ = 0.052;

        float envX = FinishBand(frac((uD - 0.060) * 0.25), 1.880 * 0.25, fpX4);
        float envY = FinishBand(frac((vD - 0.079) * 0.5), 1.842 * 0.5, fpY2);
        float inCassette = envX * envY;

        float fpStrip = fwidth(pDense.y / 0.310);
        float3 stripBar = EvalExtrudedStripBar(vD - 0.079, ray.y, 0.310, 0.146, 0.292, 0.032, fpStrip, 0.018);
        float3 endX = EvalExtrudedStripBar(pDense.x, ray.x, 4.0, 1.000, 1.880, 0.032, fpX4, 0.025);
        float3 endY = EvalExtrudedStripBar(pDense.y, ray.y, 2.0, 1.000, 1.842, 0.032, fpY2, 0.044);

        float sFront = stripBar.x * inCassette;
        float sSideY = max(stripBar.y * inCassette, endY.y * envX);
        float sSideX = endX.y * envY;
        float sSide = saturate(max(sSideY, sSideX));
        float sCover = saturate(sFront + sSide);

        if (sCover > 0.001) {
            float stripIdx = floor(clamp((vD - 0.079) / 0.310, 0.0, 5.99));
            float2 bayId = float2(floor(pDense.x * 0.25), floor(pDense.y * 0.5));
            float toneVar = (RoofHash(bayId * 7.3 + float2(stripIdx * 3.1, 1.7)) - 0.5) * 0.045;
            float varFade = 1.0 - smoothstep(0.08, 0.35, pixelM);

            float microFade = 1.0 - smoothstep(0.007, 0.028, pixelM);
            float ribWave = sin(pDense.y * 448.8) * 0.5 + 0.5;
            float perfDot = (sin(pDense.x * 360.0) * sin(pDense.y * 360.0)) * 0.5 + 0.5;
            float microGrain = ((ribWave - 0.5) * 0.032 + (perfDot - 0.5) * 0.022) * microFade;

            float localStripY = StripModPos(vD - 0.079, 0.310);
            float edgeDist = min(localStripY, max(0.0, 0.292 - localStripY));
            float bevelFade = 1.0 - smoothstep(0.008, 0.045, pixelM);
            float edgeBevel = (1.0 - smoothstep(0.0, 0.011, edgeDist)) * bevelFade;
            float edgeSign = localStripY < 0.146 ? -1.0 : 1.0;

            float frameDist = min(min(uD - 0.060, 1.940 - uD), min(vD - 0.079, 1.921 - vD));
            float frameAo = 1.0 - (1.0 - smoothstep(0.0, 0.045, max(0.0, frameDist))) * 0.14;

            float3 panelFaceCol = stripTint * float3(0.845, 0.855, 0.868)
                * (1.0 + toneVar * varFade + microGrain - edgeBevel * 0.09) * frameAo;
            float sideDepthFrac = sSideY >= sSideX ? stripBar.z : endX.z;
            float flangeShade = lerp(0.58, 0.18, sideDepthFrac);
            float3 flangeCol = stripTint * float3(0.84, 0.85, 0.87) * flangeShade;

            float sideWeight = max(0.0, sCover - sFront);
            float3 stripHitCol = (panelFaceCol * sFront + flangeCol * sideWeight) / max(0.001, sCover);
            float3 flangeNormal = sSideY >= sSideX ? alongDir * (-rySign) : acrossDir * (-rxSign);
            float3 bevelNormal = normalize(geometricNormal + alongDir * (edgeSign * edgeBevel * 0.16));
            float3 stripHitNorm = normalize(bevelNormal * (1.0 - 0.72 * sideWeight) + flangeNormal * (0.72 * sideWeight));

            denseCol = lerp(denseCol, stripHitCol, sCover);
            denseRough = lerp(denseRough, lerp(0.38 + (1.0 - perfDot) * 0.04 * microFade, 0.48, sideWeight), sCover);
            denseMetal = lerp(denseMetal, lerp(0.15, 0.12, sideWeight), sCover);
            denseNormal = normalize(lerp(denseNormal, stripHitNorm, sCover));
            denseZ = lerp(0.052, lerp(0.016, 0.032, sideWeight), sCover);
        }

        bgCol = lerp(bgCol, denseCol, inDenseBay);
        bgRough = lerp(bgRough, denseRough, inDenseBay);
        bgMetal = lerp(bgMetal, denseMetal, inDenseBay);
        bgNormal = normalize(lerp(bgNormal, denseNormal, inDenseBay));
        bgDepth = lerp(bgDepth, denseZ, inDenseBay);
    }

    // --- Composite foreground carrier frame & sparse open-grid over background layers ---
    float inRecessed = max(inDenseBay, inDiff);
    float fgBehindRecessed = smoothstep(bgDepth - 0.002, bgDepth + 0.002, fgZ) * inRecessed * (1.0 - fgFront);
    float fgSideVisible = fgSide * (1.0 - fgBehindRecessed);
    float fgCover = saturate(fgFront + fgSideVisible);
    float fgSideWeight = max(0.0, fgCover - fgFront);

    float beamSideShade = lerp(0.78, 0.28, fgT);
    float3 beamFrontCol = stripTint * float3(1.03, 1.035, 1.045);
    float3 beamSideCol = stripTint * float3(0.98, 0.99, 1.00) * beamSideShade;
    float3 fgCol = (beamFrontCol * fgFront + beamSideCol * fgSideWeight) / max(0.001, fgCover);
    float3 fgNorm = normalize(geometricNormal * (1.0 - 0.78 * fgSideWeight) + fgSideNormal * (0.78 * fgSideWeight));

    float3 finalCol = lerp(bgCol, fgCol, fgCover);
    float finalRough = lerp(bgRough, lerp(0.35, 0.44, fgSideWeight), fgCover);
    float finalMetal = lerp(bgMetal, 0.12, fgCover);

    surface.albedo = tint * (half3)finalCol;
    surface.smoothness = 1.0h - (half)finalRough;
    surface.metallic = (half)finalMetal;
    normalWS = (half3)normalize(lerp(bgNormal, fgNorm, fgCover));
}

void ApplyFinishRelief(float3 positionWS, float3 viewDirectionWS, float3 geometricNormal,
    float4 profile, half3 tint, bool bakedJoints, float2 finishAxis, float2 rawUv,
    inout SurfaceData surface, inout half3 normalWS)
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
    bool ceiling = (profile.x >= 1.0 && profile.x <= 3.0) || lattice || strips;
    UNITY_BRANCH
    if (!(bakedJoints || concreteWall || concreteFloor || ceiling || aluzinc || roofTile || ceramic)
        || dot(viewDirectionWS, geometricNormal) <= 0.0) return;
    float3 positionOS = TransformWorldToObject(positionWS);
    float3 normalOS = TransformWorldToObjectNormal(geometricNormal);
    if (aluzinc) {
        ApplyAluzincRoofRelief(positionOS, viewDirectionWS, geometricNormal,
            normalOS, finishAxis, rawUv, surface, normalWS);
        return;
    }
    if (roofTile) {
        ApplyRoofTileRelief(positionOS, viewDirectionWS, geometricNormal,
            normalOS, finishAxis, rawUv, surface, normalWS);
        return;
    }
    float3 rayOS = TransformWorldToObjectDir(-viewDirectionWS, false);
    if (ceramic) {
        ApplyCeramicTileRelief(positionOS, rayOS, normalOS,
            profile, finishAxis, rawUv, surface, normalWS);
        return;
    }
    if (strips) {
        ApplyMetalStripRelief(positionOS, rayOS, normalOS, geometricNormal, profile.x == 12.0, tint, finishAxis, rawUv, surface, normalWS);
        return;
    }
    if (lattice) {
        ApplyTriangularLattice(positionOS, rayOS, normalOS, profile, tint, finishAxis, rawUv, surface, normalWS);
        return;
    }
    if (profile.x < 3.0) {
        ApplyBaffleRelief(positionOS, rayOS, normalOS, profile, tint, finishAxis, rawUv, surface, normalWS);
        return;
    }

    bool wall = (profile.x == 3.0 && abs(normalOS.y) < 0.5) || profile.x == 4.0 || concreteWall;
    float3 acrossOS = wall && abs(normalOS.x) > abs(normalOS.z) ? float3(0, 0, 1) : float3(1, 0, 0);
    float3 upOS = wall ? float3(0, 1, 0) : float3(0, 0, 1);
    float2 planePosition = float2(dot(positionOS, acrossOS), dot(positionOS, upOS));
    ApplyFinishFrameOS(normalOS, finishAxis, rawUv, acrossOS, upOS, planePosition);
    float2 ray = float2(dot(rayOS, acrossOS), dot(rayOS, upOS)) / max(0.035, -dot(rayOS, normalOS));
    float2 panelSize = concreteFloor ? profile.yy : profile.yz;
    float jointWidth = concrete ? (concreteWall ? 0.010 : 0.007) : (profile.x == 5.0 ? 0.009 : 0.012);
    half jointShade = concrete ? (concreteWall ? 0.57h : 0.45h) : 0.65h;
    if (concreteWall) ApplyConcreteFormwork(planePosition, panelSize, acrossOS, upOS, surface, normalWS);
    ApplyPanelRelief(planePosition, ray, acrossOS, upOS, panelSize, jointWidth, profile.w, jointShade,
        surface, normalWS);
}

#endif
