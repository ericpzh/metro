#ifndef METRO_STATION_FINISH_RELIEF
#define METRO_STATION_FINISH_RELIEF

static const float CONCRETE_RELIEF = 6.0;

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
    float hangerCycle = (planePosition.y + ray.y * throughRecess) / 1.25;
    float hanger = FinishBand(frac(hangerCycle), 0.045, fwidth(hangerCycle));
    half3 recess = lerp(half3(0.035h, 0.040h, 0.050h), half3(0.10h, 0.11h, 0.12h), hanger);
    half3 slat = tint * half3(0.86h, 0.87h, 0.85h);
    // Keep side paint darker within the slot, with its own response to light.
    surface.albedo = recess * (1.0h - fin) + slat * (front + side * 0.69h);
    surface.smoothness = lerp(0.25h, 0.49h, fin);
    float3 sideOS = crosswise ? float3(0, 0, -sign(sweep)) : float3(-sign(sweep), 0, 0);
    half3 sideWS = TransformObjectToWorldNormal(sideOS, false);
    normalWS = normalize(normalWS * (1.0h - side) + sideWS * side);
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

void ApplyFinishRelief(float3 positionWS, float3 viewDirectionWS, float3 geometricNormal,
    float4 profile, half3 tint, bool bakedJoints, inout SurfaceData surface, inout half3 normalWS)
{
    // Trace into the painted face in original mesh coordinates so moving a tray
    // moves its finish, including at chunk boundaries.
    bool concrete = profile.x == CONCRETE_RELIEF;
    bool concreteWall = concrete && abs(geometricNormal.y) < 0.001;
    bool concreteFloor = concrete && geometricNormal.y > 0.999;
    bool ceiling = profile.x >= 1.0 && profile.x <= 3.0 && geometricNormal.y < -0.9;
    UNITY_BRANCH
    if (!(bakedJoints || concreteWall || concreteFloor || ceiling)
        || dot(viewDirectionWS, geometricNormal) <= 0.0) return;
    float3 positionOS = TransformWorldToObject(positionWS);
    float3 rayOS = TransformWorldToObjectDir(-viewDirectionWS, false);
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
