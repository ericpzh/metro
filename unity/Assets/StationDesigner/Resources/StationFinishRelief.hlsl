#ifndef METRO_STATION_FINISH_RELIEF
#define METRO_STATION_FINISH_RELIEF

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

bool HasRecessedFinishJoints(float3 normalWS, float4 profile)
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

void ApplyPanelRelief(float3 positionOS, float3 rayOS, float3 normalOS, float4 profile,
    inout SurfaceData surface, inout half3 normalWS)
{
    bool wall = profile.x == 4.0;
    bool acrossZ = abs(normalOS.x) > abs(normalOS.z);
    float2 planePosition = wall ? float2(acrossZ ? positionOS.z : positionOS.x, positionOS.y) : positionOS.xz;
    float2 ray = wall ? float2(acrossZ ? rayOS.z : rayOS.x, rayOS.y) : rayOS.xz;
    float2 cycles = planePosition / profile.yz;
    float2 jointWidth = (profile.x == 5.0 ? 0.009 : 0.012) / profile.yz;
    float2 footprint = fwidth(cycles);
    float2 phase = frac(cycles + jointWidth * 0.5);
    float2 gap = float2(FinishBand(phase.x, jointWidth.x, footprint.x),
        FinishBand(phase.y, jointWidth.y, footprint.y));
    float throughRecess = profile.w / max(0.035, -dot(rayOS, normalOS));
    float2 travel = clamp(ray * throughRecess / profile.yz, -jointWidth, jointWidth);
    float2 sideWidth = abs(travel);
    float2 sidePhase = phase - (jointWidth - sideWidth) * step(0.0, travel);
    float2 side = float2(FinishBand(sidePhase.x, sideWidth.x, footprint.x),
        FinishBand(sidePhase.y, sideWidth.y, footprint.y));
    half joint = max(gap.x, gap.y);
    half visibleSide = min(joint, max(side.x, side.y));
    float2 slope = -sign(travel) * side;
    float3 sideOS = wall ? float3(acrossZ ? 0 : slope.x, slope.y, acrossZ ? slope.x : 0)
        : float3(slope.x, 0, slope.y);
    normalWS = normalize(normalWS * (1.0h - visibleSide * 0.55h) + TransformObjectToWorldDir(sideOS, false));
    surface.albedo *= 1.0h - joint * 0.65h + visibleSide * 0.25h;
    surface.smoothness = lerp(surface.smoothness, 0.17h, joint);
}

void ApplyFinishRelief(float3 positionWS, float3 viewDirectionWS, float4 profile, half3 tint, bool recessedJoints,
    inout SurfaceData surface, inout half3 normalWS)
{
    // Trace into the painted face in original mesh coordinates so moving a tray
    // moves its finish, including at chunk boundaries.
    UNITY_BRANCH
    if ((!recessedJoints && (profile.x < 0.5 || profile.x > 3.5 || normalWS.y > -0.9))
        || dot(viewDirectionWS, normalWS) <= 0.0) return;
    float3 positionOS = TransformWorldToObject(positionWS);
    float3 rayOS = TransformWorldToObjectDir(-viewDirectionWS, false);
    if (profile.x >= 3.0) {
        float3 normalOS = TransformWorldToObjectNormal(normalWS);
        ApplyPanelRelief(positionOS, rayOS, normalOS, profile, surface, normalWS);
    } else {
        ApplyBaffleRelief(positionOS, rayOS, profile, tint, surface, normalWS);
    }
}

#endif
