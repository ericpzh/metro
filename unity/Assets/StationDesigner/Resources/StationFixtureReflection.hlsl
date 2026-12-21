#ifndef METRO_STATION_FIXTURE_REFLECTION
#define METRO_STATION_FIXTURE_REFLECTION

TEXTURE2D(_StationFixtureAtlas);
SAMPLER(sampler_StationFixtureAtlas);
TEXTURE2D(_StationFixtureLightField);
SAMPLER(sampler_StationFixtureLightField);
TEXTURE2D(_StationIndoorNightField);
SAMPLER(sampler_StationIndoorNightField);
TEXTURE2D(_StationAllFixtureAtlas);
SAMPLER(sampler_StationAllFixtureAtlas);
float4 _StationFixtureArea;
float4 _StationFixtureLightArea;
float4 _StationFixturePlanes;
float4 _StationFixtureBand;
float4 _StationIndoorNightArea;
float4 _StationIndoorNightCeilings[4];
float4 _StationIndoorNightFloors[4];
float4 _StationIndoorNightParams;
float4 _StationAllFixtureArea;
float4 _StationAllFixturePlanes[4];
float4 _StationAllFixtureFloors[4];
float4 _StationAllFixtureParams;
// The running rails and the bed sit one cell below the track's nominal storey datum.
static const float FixtureTrenchDepth = 1.02;

half3 FixtureLightField(float2 position)
{
    half3 field = half3(0.0, 0.0, 0.0);
    float2 uv = (position - _StationFixtureLightArea.xy) * _StationFixtureLightArea.zw;
    UNITY_BRANCH
    if (_StationFixtureBand.w > 1.5 && all(uv >= 0.0) && all(uv <= 1.0))
        field = SAMPLE_TEXTURE2D_LOD(_StationFixtureLightField, sampler_StationFixtureLightField, uv, 0.0).rgb;
    return field;
}

// Bias the upper storey and grade boundaries by +-2 cm along vertical normals so upward
// top faces sitting on `level + 5` or `0 m` cleanly exclude the room below without
// barycentric interpolation seams, while walls and ceiling undersides stay inside.
bool InFixtureBand(float3 positionWS, float3 normalWS)
{
    float upperLimit = _StationFixtureBand.y + (normalWS.y > 0.5 ? -0.02 : 0.02);
    return positionWS.y >= _StationFixtureBand.x - FixtureTrenchDepth && positionWS.y < upperLimit;
}

bool IsUndergroundFixturePoint(float3 positionWS, float3 normalWS)
{
    float gradeLimit = (_StationAllFixtureParams.w > 0.5 || (_StationFixtureBand.w >= 0.5 && _StationFixtureBand.y <= 0.0))
        ? (normalWS.y > 0.5 ? -0.02 : 0.02)
        : -0.02;
    return positionWS.y < gradeLimit;
}

half SampleAllStoreyIndoorLight(float3 positionWS, float3 normalWS)
{
    half raw = 0.0h;
    float upperBias = normalWS.y > 0.5 ? -0.02 : 0.02;
    UNITY_BRANCH
    if (_StationIndoorNightParams.w > 0.5) {
        float2 nuv = (positionWS.xz + normalWS.xz * 0.14 - _StationIndoorNightArea.xy) * _StationIndoorNightArea.zw;
        if (all(nuv >= 0.0) && all(nuv <= 1.0)) {
            int pCount = min((int)_StationIndoorNightParams.x, 16);
            [unroll]
            for (int tile = 0; tile < 4; tile++) {
                int baseIdx = tile * 4;
                if (baseIdx >= pCount) break;
                float4 cVec = _StationIndoorNightCeilings[tile];
                float4 fVec = _StationIndoorNightFloors[tile];
                bool4 inBand = bool4(
                    baseIdx + 0 < pCount && positionWS.y >= fVec.x - 0.02 && positionWS.y < cVec.x + upperBias,
                    baseIdx + 1 < pCount && positionWS.y >= fVec.y - 0.02 && positionWS.y < cVec.y + upperBias,
                    baseIdx + 2 < pCount && positionWS.y >= fVec.z - 0.02 && positionWS.y < cVec.z + upperBias,
                    baseIdx + 3 < pCount && positionWS.y >= fVec.w - 0.02 && positionWS.y < cVec.w + upperBias);
                if (any(inBand)) {
                    float2 tileOff = float2((float)(tile & 1), (float)(tile >> 1));
                    half4 nfield = SAMPLE_TEXTURE2D_LOD(_StationIndoorNightField, sampler_StationIndoorNightField,
                        (nuv + tileOff) * 0.5, 0.0);
                    if (inBand.x) raw = max(raw, nfield.r);
                    if (inBand.y) raw = max(raw, nfield.g);
                    if (inBand.z) raw = max(raw, nfield.b);
                    if (inBand.w) raw = max(raw, nfield.a);
                }
            }
        }
    }
    return raw;
}

half UndergroundFixtureLight(float3 positionWS, float3 normalWS, half transparent)
{
    half fill = 1.0h;
    UNITY_BRANCH
    if (transparent <= 0.5h && _StationAllFixtureParams.w > 0.5) {
        if (IsUndergroundFixturePoint(positionWS, normalWS)) {
            half raw = SampleAllStoreyIndoorLight(positionWS, normalWS);
            fill = lerp(0.58h, 1.0h, saturate(raw * 1.15h));
        }
    } else if (transparent <= 0.5h && _StationFixtureBand.w >= 0.5 &&
        IsUndergroundFixturePoint(positionWS, normalWS) && InFixtureBand(positionWS, normalWS)) {
        half3 field = FixtureLightField(positionWS.xz + normalWS.xz * 0.14);
        half indoor = lerp(lerp(0.58h, 0.16h, field.g), 1.0h, field.r);
        // Illuminated wayfinding lightboxes cast a subtle local glow onto nearby ceiling
        // baffles, columns, and walls without washing out the platform floor below.
        half heightShare = saturate((positionWS.y - (_StationFixtureBand.x + 1.15)) / 2.2);
        indoor += field.b * (0.04h + 0.14h * heightShare) * (1.0h - field.g * 0.85h);
        fill = positionWS.y >= _StationFixtureBand.x - 0.02 ? indoor : lerp(1.0h, indoor, field.g);
    }
    return fill;
}

// Nighttime indoor room illumination from all ceiling light planes in the station
// (floor-agnostic 16-plane `_StationIndoorNightField`, zero ActiveLevel dependency) plus
// local backlit sign spill. In daylight `nightFactor` is 0, preserving daytime shading verbatim.
half3 IndoorFixtureNightLight(float3 positionWS, float3 normalWS, half nightFactor, half allowLight)
{
    half3 irr = half3(0.0h, 0.0h, 0.0h);
    UNITY_BRANCH
    if (nightFactor > 0.001h && allowLight > 0.5h) {
        half raw = SampleAllStoreyIndoorLight(positionWS, normalWS);
        half signGlow = 0.0h;
        UNITY_BRANCH
        if (_StationAllFixtureParams.w <= 0.5 && _StationFixtureBand.w > 1.5 && InFixtureBand(positionWS, normalWS)) {
            half3 field = FixtureLightField(positionWS.xz + normalWS.xz * 0.14);
            raw = max(raw, field.r * (positionWS.y >= _StationFixtureBand.x - 0.02 ? 1.0h : field.g));
            signGlow = field.b * (1.0h - field.g * 0.85h) * 0.16h;
        }
        if (raw > 0.001h || signGlow > 0.001h) {
            half room = saturate(raw * 1.45h);
            room = room / (0.28h + 0.72h * room);
            half facing = lerp(0.52h, 1.0h, saturate((half)normalWS.y * 0.5h + 0.5h));
            // Night fill targets the daytime room irradiance (ambient + sun share, ~0.5) so a room reads the same
            // at day and night. One uniform gain for every point: no indoor/outdoor or storey test.
            half strength = (room * facing * 0.50h + signGlow * 0.5h) * nightFactor;
            irr = half3(0.98h, 0.96h, 0.91h) * strength;
        }
    }
    return irr;
}

// Uniform soft ceiling for stacked night light (ceiling planes + street lamps + signs), so many nearby
// sources never exceed the daytime reference level. Position-independent by design.
half3 StationNightLightLimit(half3 light, float3 positionWS, half3 normalWS)
{
    half peak = max(light.r, max(light.g, light.b));
    half over = max(peak - 0.50h, 0.0h);
    half limited = min(peak, 0.50h) + over / (1.0h + over * 1.6h);
    return light * (limited / max(peak, 1e-4h));
}

float TraceFixturePlanes(float3 positionWS, float3 ray, float blur, half receiverTrench, bool underground)
{
    float reflection = 0.0;
    [unroll]
    for (uint plane = 0u; plane < 4u; plane++) {
        if (plane >= (uint)_StationFixtureBand.z) break;
        float travel = (_StationFixturePlanes[plane] - positionWS.y) / ray.y;
        if (travel <= 0.0 || travel > 50.0) continue;
        float3 hit = positionWS + ray * travel;
        if (_SectionClip > 0.5 && dot(_SectionPlane, float4(hit, 1.0)) > 0.0) continue;
        float2 uv = (hit.xz - _StationFixtureArea.xy) * _StationFixtureArea.zw;
        if (any(uv < 0.0) || any(uv > 1.0)) continue;
        float2 tile = float2(plane & 1u, plane >> 1u);
        float emitter = SAMPLE_TEXTURE2D_LOD(_StationFixtureAtlas, sampler_StationFixtureAtlas,
            (uv + tile) * 0.5, min(2.5, blur + travel * 0.016)).r;
        UNITY_BRANCH
        if (emitter > 0.0 && underground) {
            half sourceTrench = FixtureLightField(hit.xz).g;
            emitter *= lerp(1.0, 0.08, abs(receiverTrench - sourceTrench));
        }
        reflection = max(reflection, emitter * (1.0 - smoothstep(18.0, 50.0, travel)));
    }
    return reflection;
}

float TraceAllFixturePlanes(float3 positionWS, float3 ray, float blur, float upperBias)
{
    float reflection = 0.0;
    int pCount = min((int)_StationAllFixtureParams.x, 16);
    [unroll]
    for (int tile = 0; tile < 4; tile++) {
        int baseIdx = tile * 4;
        if (baseIdx >= pCount) break;
        float4 pVec = _StationAllFixturePlanes[tile];
        float4 fVec = _StationAllFixtureFloors[tile];
        float2 tileOff = float2((float)(tile & 1), (float)(tile >> 1));
        [unroll]
        for (int ch = 0; ch < 4; ch++) {
            int idx = baseIdx + ch;
            if (idx >= pCount) break;
            float planeY = pVec[ch];
            float floorY = fVec[ch];
            if (positionWS.y < floorY || positionWS.y >= planeY + upperBias) continue;
            float travel = (planeY - positionWS.y) / ray.y;
            if (travel <= 0.0 || travel > 50.0) continue;
            float3 hit = positionWS + ray * travel;
            if (_SectionClip > 0.5 && dot(_SectionPlane, float4(hit, 1.0)) > 0.0) continue;
            float2 uv = (hit.xz - _StationAllFixtureArea.xy) * _StationAllFixtureArea.zw;
            if (any(uv < 0.0) || any(uv > 1.0)) continue;
            float4 sample4 = SAMPLE_TEXTURE2D_LOD(_StationAllFixtureAtlas, sampler_StationAllFixtureAtlas,
                (uv + tileOff) * 0.5, min(2.5, blur + travel * 0.016));
            float emitter = sample4[ch];
            reflection = max(reflection, emitter * (1.0 - smoothstep(18.0, 50.0, travel)));
        }
    }
    return reflection;
}

float FixtureReflection(float3 positionWS, float3 viewWS, float3 normalWS,
    float3 geometricNormal, float smoothness, float4 profile, float transparent, float normalWeight)
{
    bool glass = profile.z > 2.5 && profile.z < 3.5;
    float rawFacing = dot(viewWS, geometricNormal);
    float3 faceGeo = (glass && rawFacing < 0.0) ? -geometricNormal : geometricNormal;
    float3 faceNormal = (glass && rawFacing < 0.0) ? -normalWS : normalWS;
    float facing = abs(rawFacing);
    bool reflectiveFace = profile.z > 2.5 ||
        (profile.z < 1.5 ? faceGeo.y >= 0.9 : abs(faceGeo.y) <= 0.45);
    float reflection = 0.0;
    UNITY_BRANCH
    if (_StationAllFixtureParams.w > 0.5) {
        if (profile.x > 0.0 && _StationAllFixtureParams.x >= 1.0 && (glass || transparent <= 0.5) &&
            reflectiveFace && (glass ? facing > 0.0 : rawFacing > 0.0)) {
            float3 normal = SafeNormalize(lerp(faceGeo, faceNormal, glass ? 0.0 : normalWeight));
            float3 ray = reflect(-viewWS, normal);
            UNITY_BRANCH
            if (ray.y >= 0.005) {
                float grazing = 1.0 - saturate(facing);
                float blur = profile.y + (1.0 - smoothness) * 0.9;
                float upperBias = faceGeo.y > 0.5 ? -0.02 : 0.02;
                reflection = TraceAllFixturePlanes(positionWS, ray, blur, upperBias) * profile.x * lerp(0.23, 0.94, grazing * grazing);
            }
        }
    } else if (profile.x > 0.0 && _StationFixtureBand.z >= 1.0 && (glass || transparent <= 0.5) &&
        InFixtureBand(positionWS, faceGeo) &&
        reflectiveFace && (glass ? facing > 0.0 : rawFacing > 0.0)) {
        // A ray from the finish toward the virtual image crosses the real diffuser plane.
        float3 normal = SafeNormalize(lerp(faceGeo, faceNormal, glass ? 0.0 : normalWeight));
        float3 ray = reflect(-viewWS, normal);
        UNITY_BRANCH
        if (ray.y >= 0.005) {
            float grazing = 1.0 - saturate(facing);
            float blur = profile.y + (1.0 - smoothness) * 0.9;
            half receiverTrench = FixtureLightField(positionWS.xz + faceGeo.xz * 0.14).g;
            half bandMask = positionWS.y >= _StationFixtureBand.x - 0.02 ? 1.0h : receiverTrench;
            bool underground = IsUndergroundFixturePoint(positionWS, faceGeo);
            reflection = TraceFixturePlanes(positionWS, ray, blur, receiverTrench, underground) * bandMask * profile.x * lerp(0.23, 0.94, grazing * grazing);
        }
    }
    return reflection;
}

float FixtureReflection(float3 positionWS, float3 viewWS, float3 normalWS,
    float3 geometricNormal, float smoothness, float4 profile, float transparent)
{
    return FixtureReflection(positionWS, viewWS, normalWS, geometricNormal, smoothness, profile, transparent, 0.055);
}

#endif
