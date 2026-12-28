#ifndef METRO_STATION_TRAIN_BEAM_LIGHT
#define METRO_STATION_TRAIN_BEAM_LIGHT

#define MAX_STATION_TRAIN_BEAMS 8

float _StationTrainBeamCount;
float4 _StationTrainBeamPos[MAX_STATION_TRAIN_BEAMS];   // xyz = nose origin WS, w = range
float4 _StationTrainBeamDir[MAX_STATION_TRAIN_BEAMS];   // xyz = unit beam dir WS, w = cosOuter
float4 _StationTrainBeamColor[MAX_STATION_TRAIN_BEAMS]; // rgb = linear color * intensity, w = cosInner
float4 _StationTrainBeamBand[MAX_STATION_TRAIN_BEAMS];  // x = storeyMinY, y = storeyMaxY, z = halfCorridorWidth, w = apexBackOffset

// Analytical world-surface illumination from active train cab headlights & taillights.
// Evaluated after `UndergroundFixtureLight` in `StationFinish.shader` so train beams cut
// cleanly through dark underground tunnels (lighting tunnel concrete, sleepers, ballast,
// platform edges, ceilings, and steel running rails) with zero URP 4-light limit popping.
half3 StationTrainBeamLighting(
    float3 positionWS, half3 normalWS, half3 viewWS,
    half3 albedo, half smoothness, half metallic, half transparent)
{
    half3 total = half3(0.0h, 0.0h, 0.0h);
    UNITY_BRANCH
    if (_StationTrainBeamCount >= 0.5 && transparent <= 0.5h) {
        int count = (int)_StationTrainBeamCount;
        [loop]
        for (int i = 0; i < MAX_STATION_TRAIN_BEAMS; i++) {
            if (i >= count) break;
            float4 posRange = _StationTrainBeamPos[i];
            float4 dirOuter = _StationTrainBeamDir[i];
            float4 colInner = _StationTrainBeamColor[i];
            float4 band = _StationTrainBeamBand[i];

            float3 fromNose = positionWS - posRange.xyz;
            float noseAlong = dot(fromNose, dirOuter.xyz);
            if (noseAlong < -0.45 || noseAlong > posRange.w) continue;

            // Confine each beam to its track's storey band (including the 1 m trench below).
            half bandMask = (half)(
                smoothstep(band.x - 1.35, band.x - 0.85, positionWS.y) *
                smoothstep(band.y + 0.45, band.y - 0.15, positionWS.y));
            if (bandMask <= 0.001h) continue;

            // Offset virtual spotlight apex behind the dual-headlight nose so the cone covers
            // both tunnel walls right beside the cab while tapering smoothly down the corridor.
            float3 toFrag = fromNose + dirOuter.xyz * band.w;
            float distSq = dot(toFrag, toFrag);
            float invDist = rsqrt(max(distSq, 1e-4));
            float3 lightDir = toFrag * invDist;

            half cosTheta = (half)dot(lightDir, dirOuter.xyz);
            half cone = smoothstep((half)dirOuter.w, (half)colInner.w, cosTheta);
            if (cone <= 0.001h) continue;

            // Soft horizontal corridor guard so beams hug the tunnel and adjacent platform edge
            // without bleeding sideways through solid masonry walls into parallel halls.
            float3 lateral = fromNose - dirOuter.xyz * noseAlong;
            float crossHoriz = length(lateral.xz);
            half corridor = (half)smoothstep(band.z + 1.5, band.z, crossHoriz);
            if (corridor <= 0.001h) continue;

            half frontFade = (half)smoothstep(-0.45, 0.35, noseAlong);
            float normDist = saturate(max(0.0, noseAlong) / max(posRange.w, 0.5));
            half atten = pow(1.0h - (half)normDist, 1.45h) / (1.0h + (half)(max(0.0, noseAlong) * max(0.0, noseAlong)) * 0.011h);

            half3 lDir = (half3)(-lightDir);
            half ndl = saturate(dot(normalWS, lDir));
            // Gentle raking wrap lets parallel tunnel walls, track beds, and sleepers catch
            // dramatic forward grazing light just like real subway tunnels.
            half raking = saturate(dot(normalWS, lDir) * 0.72h + 0.28h);
            half diff = lerp(raking * 0.62h, ndl, 0.58h);

            half3 halfVec = SafeNormalize(lDir + viewWS);
            half specPower = lerp(12.0h, 96.0h, smoothness * smoothness);
            half spec = pow(saturate(dot(normalWS, halfVec)), specPower) *
                lerp(0.08h, 0.95h, max(smoothness, metallic)) * (0.28h + 0.72h * ndl);

            half weight = bandMask * cone * corridor * frontFade * atten;
            total += (half3)colInner.rgb * weight * (albedo * diff + spec);
        }
    }
    return total;
}

#define MAX_STATION_TRAIN_CABINS 16

float _StationTrainCabinCount;
float4 _StationTrainCabinPos[MAX_STATION_TRAIN_CABINS];   // xyz = cabin centre WS, w = half length
float4 _StationTrainCabinAxis[MAX_STATION_TRAIN_CABINS];  // xyz = unit long axis WS, w = half height
float4 _StationTrainCabinSide[MAX_STATION_TRAIN_CABINS];  // xyz = unit lateral axis WS, w = half width
float4 _StationTrainCabinColor[MAX_STATION_TRAIN_CABINS]; // rgb = lamp colour, w = outward window spill strength
float4 _StationTrainCabinStrip[MAX_STATION_TRAIN_CABINS]; // x = strip centre X, y = strip half length, z = strip local Y, w = strip lateral |Z|

// Train cabin interior lighting matching Train Studio's dual linear ceiling light bars.
// Each car radiates downward and slightly outward from both `cabin-light-strip` diffuser
// faces so the adjacent upper cant-rail wall is brightest and falls off smoothly toward the
// windows, seats and floor, with Karis closest-point linear specular on handrails/poles and
// analytical under-seat overhang occlusion (`cabinAo`). The same light also spills outward
// through the side window band onto platforms, rails, PSDs and tunnel walls.
half3 StationTrainCabinLighting(
    float3 positionWS, half3 normalWS, half3 viewWS,
    half3 albedo, half smoothness, half metallic, half transparent,
    out half cabinAo)
{
    half3 total = half3(0.0h, 0.0h, 0.0h);
    cabinAo = 1.0h;
    UNITY_BRANCH
    if (_StationTrainCabinCount >= 0.5 && transparent <= 0.5h) {
        int count = (int)_StationTrainCabinCount;
        float3 viewDir = normalize(float3(viewWS));
        float3 normDir = normalize(float3(normalWS));
        float3 reflDir = reflect(-viewDir, normDir);
        half specPower = lerp(14.0h, 110.0h, smoothness * smoothness);
        half specEnergy = lerp(0.06h, 0.78h, max(smoothness, metallic));
        half3 specTint = lerp(half3(1.0h, 1.0h, 1.0h), albedo, metallic);

        [loop]
        for (int i = 0; i < MAX_STATION_TRAIN_CABINS; i++) {
            if (i >= count) break;
            float4 pos = _StationTrainCabinPos[i];
            float4 axis = _StationTrainCabinAxis[i];
            float4 side = _StationTrainCabinSide[i];
            float4 col = _StationTrainCabinColor[i];
            float4 strip = _StationTrainCabinStrip[i];
            float hx = pos.w;
            float hy = axis.w;
            float hz = side.w;

            float3 d = positionWS - pos.xyz;
            float lx = dot(d, axis.xyz);
            float lz = dot(d, side.xyz);
            float ly = d.y;
            float ax = abs(lx);
            float az = abs(lz);
            if (ax > hx + 8.0 || az > hz + 8.0 || abs(ly) > hy + 3.0) continue;

            // 1. Cabin interior: dual outward-tilted linear ceiling light bars + under-seat cavity occlusion.
            half inside = (half)(smoothstep(hx + 0.12, hx - 0.04, ax) *
                                 smoothstep(hz + 0.24, hz + 0.10, az) *
                                 smoothstep(hy + 0.34, hy + 0.18, abs(ly)));
            if (inside > 0.001h) {
                float stripCenterX = strip.y > 0.01 ? strip.x : 0.0;
                float stripHalfLen = strip.y > 0.01 ? strip.y : max(0.5, hx - 0.5);
                float stripLocalY = strip.y > 0.01 ? strip.z : (hy + 0.08);
                float stripHalfZ = strip.w > 0.01 ? strip.w : min(0.83, hz * 0.62);

                // Analytical under-seat overhang shadow & recessed cavity occlusion
                // (floor at ly = -hy, cantilevered bench underside ~0.42 m above floor).
                float hFromFloor = ly + hy;
                half seatHeight = (half)smoothstep(0.45, 0.33, hFromFloor);
                half seatSide = (half)smoothstep(hz - 0.60, hz - 0.36, az);
                half seatOuterGuard = (half)smoothstep(hz + 0.03, hz - 0.04, az);
                half seatMask = inside * seatHeight * seatSide * seatOuterGuard;
                half seatOcc = 1.0h;
                if (seatMask > 0.001h) {
                    half hNorm = saturate((half)(hFromFloor / 0.42));
                    half topDark = lerp(0.24h, 0.06h, smoothstep(0.32h, 0.96h, hNorm));
                    half botCrease = lerp(0.12h, 1.0h, smoothstep(0.0h, 0.22h, hNorm));
                    seatOcc = lerp(1.0h, topDark * botCrease, seatMask);
                    cabinAo = min(cabinAo, seatOcc);
                }

                float segX = clamp(lx, stripCenterX - stripHalfLen, stripCenterX + stripHalfLen);
                float x0 = stripCenterX - stripHalfLen;
                float segLen = max(2.0 * stripHalfLen, 0.2);
                float3 Ld = axis.xyz * segLen;
                float ldDotLd = dot(Ld, Ld);
                float rDotLd = dot(reflDir, Ld);
                float tDen = max(ldDotLd - rDotLd * rDotLd, 1e-4);

                half3 stripDiffSum = half3(0.0h, 0.0h, 0.0h);
                half3 stripSpecSum = half3(0.0h, 0.0h, 0.0h);

                [unroll]
                for (int sIdx = 0; sIdx < 2; sIdx++) {
                    float sgn = sIdx == 0 ? -1.0 : 1.0;
                    float3 stripBase = pos.xyz + float3(0.0, stripLocalY - 0.015, 0.0) + side.xyz * (sgn * stripHalfZ);
                    float3 stripPt = stripBase + axis.xyz * segX;
                    // Outward-tilted face normal (~14 deg toward adjacent sloping upper cant-rail wall).
                    float3 stripN = normalize(float3(0.0, -0.971, 0.0) + side.xyz * (sgn * 0.238));

                    float3 toStrip = stripPt - positionWS;
                    float distSq = dot(toStrip, toStrip);
                    float dist = sqrt(max(distSq, 1e-4));
                    float3 L = toStrip / dist;

                    float faceDot = dot(-L, stripN);
                    half emitLobe = (half)(smoothstep(-0.06, 0.14, faceDot) * (0.18 + 0.82 * saturate(faceDot)));
                    // Linear strip falloff: brightest on the top sloping wall next to the bar,
                    // grading smoothly downward across windows, seats, and the aisle floor.
                    half atten = (half)(1.0 / (0.20 + dist * 0.62 + distSq * 0.36));

                    half rawNdl = (half)dot(normalWS, (half3)L);
                    half ndl = saturate(rawNdl);
                    half softDiff = ndl * 0.88h + saturate(rawNdl * 0.5h + 0.5h) * 0.12h;
                    stripDiffSum += (half3)col.rgb * (emitLobe * atten * softDiff);

                    // Karis closest-point-on-segment linear specular for chrome handrails & stainless seats.
                    float3 L0 = (stripBase + axis.xyz * x0) - positionWS;
                    float tSpec = saturate((dot(reflDir, L0) * rDotLd - dot(L0, Ld)) / tDen);
                    float3 toSpec = L0 + Ld * tSpec;
                    float specDistSq = dot(toSpec, toSpec);
                    float specDist = sqrt(max(specDistSq, 1e-4));
                    float3 Lspec = toSpec / specDist;
                    half specFace = (half)smoothstep(-0.04, 0.16, dot(-Lspec, stripN));
                    half specNdl = saturate((half)dot(normalWS, (half3)Lspec));
                    half3 H = SafeNormalize((half3)Lspec + viewWS);
                    half specAtten = (half)(1.0 / (0.24 + specDist * 0.55 + specDistSq * 0.30));
                    half specVal = pow(saturate(dot(normalWS, H)), specPower) * specEnergy * specFace * specAtten * (0.25h + 0.75h * specNdl);
                    stripSpecSum += (half3)col.rgb * specVal;
                }

                // Direct strip shading attenuated inside under-seat cavities; keep metallic albedo low on diffuse.
                half3 diffAlbedo = albedo * lerp(1.0h, 0.30h, metallic);
                half directOcc = lerp(1.0h, seatOcc, 0.90h);
                total += (diffAlbedo * stripDiffSum * 1.18h + specTint * stripSpecSum * 0.85h) * (inside * directOcc);
            }

            // 2. Window spill: light leaves through the side window band (about 0.85-1.8 m above the floor).
            half outside = (half)smoothstep(hz + 0.10, hz + 0.30, az);
            if (outside > 0.001h && col.w > 0.001) {
                float sgn = lz >= 0.0 ? 1.0 : -1.0;
                float y0 = -hy + 0.85;
                float y1 = min(-hy + 1.80, hy - 0.30);
                float3 win = pos.xyz + axis.xyz * clamp(lx, -(hx - 0.4), hx - 0.4)
                    + float3(0.0, clamp(ly, y0, y1), 0.0) + side.xyz * (sgn * hz);
                float3 r = positionWS - win;
                float dist = max(length(r), 0.05);
                float3 rd = r / dist;
                half cosE = saturate((half)dot(rd, side.xyz * sgn));
                half ndl = saturate((half)dot(normalWS, (half3)(-rd)));
                half atten = (half)((1.0 / (1.0 + dist * dist * 0.55)) * (1.0 - smoothstep(4.5, 7.5, dist)));
                half endFade = (half)smoothstep(hx + 1.2, hx - 0.2, ax);
                half band = (half)(smoothstep(-hy - 1.7, -hy - 0.6, ly) * smoothstep(hy + 0.9, hy + 0.1, ly));
                half diff = cosE * (0.25h + 0.75h * ndl);
                total += albedo * (half3)col.rgb * (outside * atten * endFade * band * diff * (half)col.w * 1.7h);
            }
        }
    }
    return total;
}

// Backward-compatible 4-argument overload (diffuse-only callers without view/roughness).
half3 StationTrainCabinLighting(float3 positionWS, half3 normalWS, half3 albedo, half transparent)
{
    half unusedAo;
    return StationTrainCabinLighting(positionWS, normalWS, normalWS, albedo, 0.25h, 0.0h, transparent, unusedAo);
}

// Crisp specular highlight when a train headlight sweeps across platform screen door glass.
half3 StationTrainBeamGlassGlint(float3 positionWS, half3 normalWS, half3 viewWS)
{
    half3 total = half3(0.0h, 0.0h, 0.0h);
    UNITY_BRANCH
    if (_StationTrainBeamCount >= 0.5) {
        int count = (int)_StationTrainBeamCount;
        [loop]
        for (int i = 0; i < MAX_STATION_TRAIN_BEAMS; i++) {
            if (i >= count) break;
            float4 posRange = _StationTrainBeamPos[i];
            float4 dirOuter = _StationTrainBeamDir[i];
            float4 colInner = _StationTrainBeamColor[i];
            float4 band = _StationTrainBeamBand[i];

            float3 fromNose = positionWS - posRange.xyz;
            float noseAlong = dot(fromNose, dirOuter.xyz);
            if (noseAlong < -0.35 || noseAlong > posRange.w) continue;

            half bandMask = (half)(
                smoothstep(band.x - 1.2, band.x - 0.6, positionWS.y) *
                smoothstep(band.y + 0.35, band.y - 0.15, positionWS.y));
            if (bandMask <= 0.001h) continue;

            float3 toFrag = fromNose + dirOuter.xyz * band.w;
            float3 lightDir = toFrag * rsqrt(max(dot(toFrag, toFrag), 1e-4));
            half cone = smoothstep((half)dirOuter.w, (half)colInner.w, (half)dot(lightDir, dirOuter.xyz));
            if (cone <= 0.001h) continue;

            float3 lateral = fromNose - dirOuter.xyz * noseAlong;
            half corridor = (half)smoothstep(band.z + 1.2, band.z, length(lateral.xz));
            if (corridor <= 0.001h) continue;

            float normDist = saturate(max(0.0, noseAlong) / max(posRange.w, 0.5));
            half atten = pow(1.0h - (half)normDist, 1.5h) / (1.0h + (half)(max(0.0, noseAlong) * max(0.0, noseAlong)) * 0.014h);
            half3 lDir = (half3)(-lightDir);
            half3 faceNormal = dot(normalWS, viewWS) < 0.0h ? -normalWS : normalWS;
            half3 halfVec = SafeNormalize(lDir + viewWS);
            half spec = pow(saturate(dot(faceNormal, halfVec)), 42.0h) * 0.42h;
            total += (half3)colInner.rgb * (bandMask * cone * corridor * atten * spec);
        }
    }
    return total;
}

#endif
