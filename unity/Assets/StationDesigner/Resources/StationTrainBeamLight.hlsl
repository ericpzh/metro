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
