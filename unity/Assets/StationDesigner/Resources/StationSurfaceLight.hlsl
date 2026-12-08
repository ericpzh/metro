#ifndef METRO_STATION_SURFACE_LIGHT
#define METRO_STATION_SURFACE_LIGHT

#define MAX_STATION_SURFACE_LIGHTS 20

float _StationSurfaceLightCount;
float4 _StationSurfaceLightCenter[MAX_STATION_SURFACE_LIGHTS]; // xyz = rectangle center WS, w = maxRange
float4 _StationSurfaceLightNormal[MAX_STATION_SURFACE_LIGHTS]; // xyz = unit outward front normal WS, w = halfWidth
float4 _StationSurfaceLightRight[MAX_STATION_SURFACE_LIGHTS];  // xyz = unit horizontal right axis WS, w = halfHeight
float4 _StationSurfaceLightColor[MAX_STATION_SURFACE_LIGHTS];  // rgb = linear color * intensity, w = storeyFloorY

// Analytical rectangular surface / area illumination for upright or tilted backlit screens
// and showcase windows (vending/ATM, TVM/recharge kiosks, wall/ceiling monitors, hanging PIDS
// TVs, digital/countdown LED clocks). Replaces close-range point-light hotspots with finite-area
// forward diffuse spill and peak-normalized Most-Representative-Point (MRP) rectangular specular.
half3 StationSurfaceLighting(
    float3 positionWS, half3 normalWS, half3 viewWS,
    half3 albedo, half smoothness, half metallic, half transparent)
{
    half3 total = half3(0.0h, 0.0h, 0.0h);
    UNITY_BRANCH
    if (_StationSurfaceLightCount >= 0.5 && transparent <= 0.5h) {
        int count = min((int)_StationSurfaceLightCount, MAX_STATION_SURFACE_LIGHTS);
        float3 N = (float3)normalWS;
        float3 V = (float3)viewWS;
        float3 R = reflect(-V, N);

        half rough = max(0.22h, 1.0h - smoothness);
        half alpha = max(0.08h, rough * rough);
        half a2 = alpha * alpha;
        half3 f0 = lerp(half3(0.04h, 0.04h, 0.04h), albedo, metallic);
        // Enamel and painted semi-metals carry a dielectric top-coat; blend a small neutral
        // Fresnel floor so grazing screen reflections read subtly without neon channel clipping.
        half3 specTint = lerp(f0, max(f0, half3(0.14h, 0.14h, 0.14h)), 0.25h * smoothness);
        half3 diffAlbedo = albedo * (1.0h - metallic * 0.85h);

        [loop]
        for (int i = 0; i < MAX_STATION_SURFACE_LIGHTS; i++) {
            if (i >= count) break;
            float4 centerRange = _StationSurfaceLightCenter[i];
            float4 normalHalfW = _StationSurfaceLightNormal[i];
            float4 rightHalfH = _StationSurfaceLightRight[i];
            float4 colorFloor = _StationSurfaceLightColor[i];

            float3 center = centerRange.xyz;
            float maxRange = centerRange.w;
            float3 lightNormal = normalHalfW.xyz;
            float halfW = normalHalfW.w;
            float3 lightRight = rightHalfH.xyz;
            float halfH = rightHalfH.w;

            // Keep surface spill confined to the emitter's storey so light never bleeds across slabs.
            half bandMask = (half)(
                smoothstep(colorFloor.w - 0.18, colorFloor.w + 0.02, positionWS.y) *
                smoothstep(colorFloor.w + 4.35, colorFloor.w + 3.80, positionWS.y));
            if (bandMask <= 0.001h) continue;

            // Only illuminate the open front half-space in front of the emitting screen plane.
            float3 rel = positionWS - center;
            float frontDist = dot(rel, lightNormal);
            if (frontDist <= -0.02) continue;
            half frontFade = (half)smoothstep(-0.02, 0.08, frontDist);

            // Orthonormal in-plane up axis supports both vertical and tilted screens (e.g. TVM consoles).
            // For right = (+1,0,0), normal = (0,0,-1) -> cross(right, normal) = (0,+1,0).
            float3 lightUp = cross(lightRight, lightNormal);

            // Closest point on the emitting rectangle.
            float u = clamp(dot(rel, lightRight), -halfW, halfW);
            float v = clamp(dot(rel, lightUp), -halfH, halfH);
            float3 closestPt = center + lightRight * u + lightUp * v;
            float3 toClosest = closestPt - positionWS;
            float distSq = dot(toClosest, toClosest);
            float rangeSq = maxRange * maxRange;
            if (distSq >= rangeSq) continue;

            float dist = sqrt(distSq);
            half rangeFade = (half)saturate(1.0 - distSq / max(rangeSq, 1e-4));
            rangeFade *= rangeFade;

            // 1. Finite-area diffuse illumination (bounded at d -> 0, scales cleanly with screen area).
            float3 samplePt = lerp(closestPt, center, 0.32);
            float3 toSample = samplePt - positionWS;
            float3 lDiff = toSample * rsqrt(max(dot(toSample, toSample), 1e-5));
            half ndl = (half)saturate(dot(N, lDiff));
            half emitCos = (half)saturate(dot(lightNormal, -lDiff));
            float areaFactor = (halfW * halfH) / max((dist + halfW) * (dist + halfH), 1e-4);
            half diffWeight = (half)areaFactor * (0.28h + 0.72h * emitCos) * ndl * 2.60h;

            // 2. Rectangular Most-Representative-Point (MRP) specular reflection.
            // Intersect the reflection ray with the screen plane and clamp onto the screen rectangle.
            float denom = dot(R, lightNormal);
            float3 planeHit;
            if (denom < -1e-4) {
                float t = max(0.0, dot(center - positionWS, lightNormal) / denom);
                planeHit = positionWS + R * t;
            } else {
                float3 proj = positionWS + R * max(0.0, dot(center - positionWS, R));
                planeHit = proj - lightNormal * dot(proj - center, lightNormal);
            }
            float3 hitRel = planeHit - center;
            float ru = clamp(dot(hitRel, lightRight), -halfW, halfW);
            float rv = clamp(dot(hitRel, lightUp), -halfH, halfH);
            float3 mrp = center + lightRight * ru + lightUp * rv;

            float3 toMrp = mrp - positionWS;
            float specDistSq = max(dot(toMrp, toMrp), 0.0025);
            float specDist = sqrt(specDistSq);
            float3 lSpec = toMrp / specDist;
            half ndlSpec = (half)saturate(dot(N, lSpec));
            half emitSpec = (half)saturate(dot(lightNormal, -lSpec));
            float3 halfVec = SafeNormalize(lSpec + V);
            half ndh = (half)saturate(dot(N, halfVec));
            half ldh = (half)saturate(dot(lSpec, halfVec));

            // Peak-normalized GGX lobe: equals 1.0 when the reflection ray hits inside the
            // lit showcase rectangle and feathers smoothly outside according to surface roughness.
            half dDenom = ndh * ndh * (a2 - 1.0h) + 1.0h;
            half ggxRatio = a2 / max(dDenom, 1e-4h);
            half ggxNorm = ggxRatio * ggxRatio;
            float area = halfW * halfH;
            half solidCap = (half)saturate((area * 2.4) / (specDistSq * 3.14159265 * (float)a2 * 4.0 + area * 2.4));

            half oneMinusLdh = 1.0h - ldh;
            half f5 = oneMinusLdh * oneMinusLdh;
            f5 = f5 * f5 * oneMinusLdh;
            half3 fresnel = specTint + (1.0h - specTint) * f5;
            half specWeight = ggxNorm * solidCap * smoothstep(0.0h, 0.16h, ndlSpec)
                * (0.22h + 0.78h * emitSpec) * smoothness * 0.34h;

            half mask = bandMask * frontFade * rangeFade;
            total += (half3)colorFloor.rgb * mask * (diffAlbedo * diffWeight + fresnel * specWeight);
        }
    }
    return total;
}

#endif
