#ifndef METRO_STATION_STAINLESS
#define METRO_STATION_STAINLESS

// Physically-based #4 hairline-brushed 304 stainless steel shading for URP.
//
// The station render rig sets `RenderSettings.reflectionIntensity = 0` so diffuse
// concrete and plaster finishes match the Three.js reference without picking up the
// default Unity skybox. Pure metals (`metallic ~ 0.93`) lose ~93% of their diffuse
// reflectance and turn dark grey without environment specular. This module evaluates:
//   1. Object-space upright metric projection with continuous tangent derivatives
//      (zero UV stretching across thin lips, wide seats, posts, and walls).
//   2. Calibrated #4 hairline micro-groove normals + gentle rolling-mill sheet wave.
//   3. Burley/Heitz anisotropic GGX direct BRDF for key, fill, and local bulb lights.
//   4. High-contrast dual-context anisotropic metallic IBL (daylight sky + bright
//      horizon + architectural negative-fill band + structured sunlit/shaded paving
//      reflections above grade; crisp linear concourse luminaire strips + dark bays +
//      live ceiling fixture reflections underground; local `_StationGlassProbe` blend).
//   5. Photographic highlight shoulder preserving luminous silver tone without chalk clipping.

float3x3 BuildStainlessFrame(float3 positionWS, float3 geometricNormal, float density, float mode,
    float2 meshUV,
    out float2 albedoUV, out float2 albedoDuvdx, out float2 albedoDuvdy,
    out float2 surfUV, out float2 surfDuvdx, out float2 surfDuvdy,
    out float3 pLocal)
{
    float4x4 objToWorld = GetObjectToWorldMatrix();
    float3 objOrigin = float3(objToWorld._m03, objToWorld._m13, objToWorld._m23);
    float3 relWS = positionWS - objOrigin;

    // Derive an upright horizontal basis tied to the object's yaw so compacted batches,
    // uncompacted glTF children (-90 deg X), and rotated instances share identical grain.
    float3 rawRight = float3(objToWorld._m00, 0.0, objToWorld._m20);
    float rightLenSq = dot(rawRight, rawRight);
    if (rightLenSq < 1e-6) {
        rawRight = float3(objToWorld._m02, 0.0, objToWorld._m22);
        rightLenSq = dot(rawRight, rawRight);
    }
    float3 objRight = rightLenSq > 1e-6 ? rawRight * rsqrt(rightLenSq) : float3(1.0, 0.0, 0.0);
    float3 objUp = float3(0.0, 1.0, 0.0);
    float3 objFwd = normalize(cross(objUp, objRight));

    pLocal = float3(dot(relWS, objRight), dot(relWS, objUp), dot(relWS, objFwd));
    float3 nLocal = float3(dot(geometricNormal, objRight), dot(geometricNormal, objUp), dot(geometricNormal, objFwd));
    float3 an = abs(nLocal);

    float3 rawT;
    float3 rawB;
    float2 metricUV;
    if (an.y >= an.x + 1e-3 && an.y >= an.z + 1e-3) {
        // Horizontal sheet (bench seat, shelf, cap): brush runs lengthwise along object X.
        rawT = objRight;
        rawB = objFwd;
        metricUV = pLocal.xz * density;
    } else if (an.z + 1e-3 >= an.x) {
        // Front/back vertical face (bench apron, leg front, wall): horizontal brush along X.
        rawT = objRight;
        rawB = objUp;
        metricUV = pLocal.xy * density;
    } else {
        // Left/right side vertical face (bench end, leg flank, side wall): horizontal brush along Z.
        rawT = objFwd;
        rawB = objUp;
        metricUV = pLocal.zy * density;
    }

    float3 T = SafeNormalize(rawT - geometricNormal * dot(geometricNormal, rawT));
    if (dot(T, T) < 0.25) T = SafeNormalize(rawB - geometricNormal * dot(geometricNormal, rawB));
    float3 B = SafeNormalize(cross(geometricNormal, T));

    // Project continuous world-space derivatives onto (T, B) so hardware anisotropic
    // mip selection stays artifact-free even across curved bevels and axis transitions.
    float3 dpdx = ddx(positionWS);
    float3 dpdy = ddy(positionWS);
    float2 metricDuvdx = float2(dot(dpdx, T), dot(dpdx, B)) * density;
    float2 metricDuvdy = float2(dot(dpdy, T), dot(dpdy, B)) * density;
    float2 meshDuvdx = ddx(meshUV);
    float2 meshDuvdy = ddy(meshUV);

    // mode 0: metric albedo + metric micro-surface (standard 304 stainless steel)
    // mode 1: mesh UV albedo + mesh UV micro-surface
    // mode 2: hybrid mesh UV albedo (e.g. modular LiftArt sheet panels) + metric micro-surface
    if (density <= 0.001) {
        albedoUV = meshUV;
        albedoDuvdx = meshDuvdx;
        albedoDuvdy = meshDuvdy;
        surfUV = meshUV;
        surfDuvdx = meshDuvdx;
        surfDuvdy = meshDuvdy;
    } else if (mode >= 1.5) {
        albedoUV = meshUV;
        albedoDuvdx = meshDuvdx;
        albedoDuvdy = meshDuvdy;
        surfUV = metricUV;
        surfDuvdx = metricDuvdx;
        surfDuvdy = metricDuvdy;
    } else if (mode > 0.5) {
        albedoUV = meshUV;
        albedoDuvdx = meshDuvdx;
        albedoDuvdy = meshDuvdy;
        surfUV = meshUV;
        surfDuvdx = meshDuvdx;
        surfDuvdy = meshDuvdy;
    } else {
        albedoUV = metricUV;
        albedoDuvdx = metricDuvdx;
        albedoDuvdy = metricDuvdy;
        surfUV = metricUV;
        surfDuvdx = metricDuvdx;
        surfDuvdy = metricDuvdy;
    }

    return float3x3(T, B, geometricNormal);
}

// Heitz/Burley Anisotropic GGX NDF & Smith height-correlated visibility.
half D_GGX_Aniso(half TdotH, half BdotH, half NdotH, half ax, half ay)
{
    half a2 = ax * ay;
    half3 v = half3(ay * TdotH, ax * BdotH, a2 * NdotH);
    half v2 = dot(v, v);
    half w2 = a2 / max(v2, 1e-5h);
    return a2 * w2 * w2 * (1.0h / 3.14159265h);
}

half V_SmithGGX_Aniso(half ax, half ay, half TdotV, half BdotV, half TdotL, half BdotL, half NdotV, half NdotL)
{
    half lambdaV = NdotL * length(half3(ax * TdotV, ay * BdotV, NdotV));
    half lambdaL = NdotV * length(half3(ax * TdotL, ay * BdotL, NdotL));
    return 0.5h / max(lambdaV + lambdaL, 1e-4h);
}

half3 F_SchlickMetal(half3 f0, half u)
{
    half f = 1.0h - saturate(u);
    half f2 = f * f;
    return f0 + (1.0h - f0) * (f2 * f2 * f);
}

half3 F_SchlickRoughness(half3 f0, half NdotV, half roughness)
{
    half f = 1.0h - saturate(NdotV);
    half f2 = f * f;
    half3 maxSpec = max(half3(1.0h - roughness, 1.0h - roughness, 1.0h - roughness), f0);
    return f0 + (maxSpec - f0) * (f2 * f2 * f);
}

half3 StainlessDirectLobe(Light light, half3 N, half3 T, half3 B, half3 V,
    half3 f0, half3 diffuseColor, half ax, half ay, half specBoost)
{
    half3 L = light.direction;
    half NdotL = saturate(dot(N, L));
    if (NdotL <= 1e-4h) return half3(0.0h, 0.0h, 0.0h);

    half NdotV = max(dot(N, V), 1e-4h);
    half3 H = SafeNormalize(L + V);
    half NdotH = saturate(dot(N, H));
    half LdotH = saturate(dot(L, H));
    half TdotH = dot(T, H);
    half BdotH = dot(B, H);
    half TdotV = dot(T, V);
    half BdotV = dot(B, V);
    half TdotL = dot(T, L);
    half BdotL = dot(B, L);

    half D = D_GGX_Aniso(TdotH, BdotH, NdotH, ax, ay);
    half Vis = V_SmithGGX_Aniso(ax, ay, TdotV, BdotV, TdotL, BdotL, NdotV, NdotL);
    half3 F = F_SchlickMetal(f0, LdotH);

    half3 spec = D * Vis * F * specBoost;
    half3 radiance = light.color * (light.distanceAttenuation * light.shadowAttenuation * NdotL);
    return (diffuseColor + spec) * radiance;
}

// Soft photographic highlight shoulder: keeps peak glints crisp silver-white without
// flattening bright top faces into dead chalk white under linear->sRGB output.
half3 StainlessHighlightShoulder(half3 linearRgb)
{
    const half knee = 0.64h;
    half3 over = max(linearRgb - knee, half3(0.0h, 0.0h, 0.0h));
    return min(linearRgb, knee) + over / (1.0h + over * 2.0h);
}

// High-contrast physically-calibrated reflection dome for brushed 304 stainless steel.
// Balances bright sky/horizon/luminaire bands with dark architectural negative-fill bands
// and azimuth key/fill contrast so orthogonal vertical faces, legs, and curved bends all
// exhibit crisp metallic reflection gradients from both low and isometric camera angles.
half3 SampleStainlessEnvironment(float3 R, half roughness, float3 worldPos,
    bool underground, half undergroundFill, half3 keyDir, half3 keyCol)
{
    float ry = R.y;
    float az = atan2(R.z, R.x);
    half roughDamp = 1.0h - roughness * 0.36h;

    // Horizontal azimuth alignment with the scene's Daylight key light so adjacent
    // perpendicular vertical faces (e.g. bench front vs bench end / post flank) reflect
    // distinct bright-skyline vs deep-pewter architectural zones.
    float2 rawKeyXZ = float2(keyDir.x, keyDir.z);
    float keyXZLen = length(rawKeyXZ);
    float2 keyXZ = keyXZLen > 1e-4 ? rawKeyXZ / keyXZLen : float2(0.55, 0.83);
    float2 rXZ = float2(R.x, R.z);
    float rXZLen = length(rXZ);
    float2 rHoriz = rXZLen > 1e-4 ? rXZ / rXZLen : float2(1.0, 0.0);
    half keyAz = (half)dot(rHoriz, keyXZ);       // +1 toward sunlit side, -1 opposite
    half crossAz = (half)(rHoriz.x * (-keyXZ.y) + rHoriz.y * keyXZ.x);

    // Rich studio/architectural reflection bands around the azimuth (bright sunlit facades &
    // sky gaps alternating with deeper structural shadow pillars).
    half archBands = (half)(0.50
        + 0.34 * keyAz
        + 0.22 * sin(az * 2.0 + 0.45)
        + 0.14 * cos(az * 4.0 - 0.85));
    archBands = saturate(archBands);

    half skyVeil = (half)(0.50
        + 0.28 * sin(az * 1.0 + 0.70 + ry * 2.1)
        + 0.22 * cos(az * 2.0 - 0.55 - ry * 2.6));

    half3 env;
    UNITY_BRANCH
    if (underground) {
        // Underground metro concourse: luminous linear ceiling light bays contrasted against
        // deeper station soffits, dark enamel/column shadow bands, and polished stone floor.
        half bayWave = (half)(0.5 + 0.5 * cos(az * 4.0 + 0.35));
        half strip1Arg = ((half)ry - 0.62h) / max(0.095h, roughness * 0.44h);
        half strip2Arg = ((half)ry - 0.26h) / max(0.085h, roughness * 0.38h);
        half strip3Arg = ((half)ry + 0.34h) / max(0.11h, roughness * 0.46h);
        half ceilingStrips = exp(-(strip1Arg * strip1Arg)) * (0.62h + 0.38h * bayWave)
            + exp(-(strip2Arg * strip2Arg)) * (0.42h + 0.58h * (1.0h - bayWave)) * 0.75h;
        // Reflected floor-glare sheen from overhead concourse lights (visible on vertical legs).
        half floorLightBounce = exp(-(strip3Arg * strip3Arg)) * (0.35h + 0.65h * archBands);

        half3 ceilingDark = half3(0.22h, 0.24h, 0.27h);
        half3 wallSilver = half3(0.14h, 0.155h, 0.18h) * (0.52h + 1.15h * archBands * roughDamp);
        half3 darkBay = half3(0.055h, 0.062h, 0.074h);
        half3 floorBounce = half3(0.11h, 0.12h, 0.14h) * (0.55h + 0.95h * archBands * roughDamp);

        half blur = lerp(0.055h, 0.22h, roughness);
        half above = smoothstep(-blur, blur, (half)ry);
        half high = smoothstep(0.12h, 0.82h, (half)ry);
        half low = smoothstep(-0.08h, -0.72h, (half)ry);

        half3 upper = lerp(wallSilver * 1.25h, ceilingDark, high)
            + half3(0.84h, 0.82h, 0.78h) * ceilingStrips;
        half hShadowArg = ((half)ry + 0.08h) / max(0.09h, roughness * 0.42h);
        half horizonShadow = exp(-(hShadowArg * hShadowArg));
        half3 lower = lerp(wallSilver, floorBounce, low)
            + half3(0.24h, 0.25h, 0.27h) * floorLightBounce * roughDamp;
        lower = lerp(lower, darkBay, horizonShadow * 0.62h * roughDamp);

        env = lerp(lower, upper, above);
        env *= lerp(0.26h, 1.0h, undergroundFill);
    } else {
        // Outdoor / plaza daylight dome calibrated to real 304 brushed stainless bench photos:
        //   - Luminous pale overcast-silver sky overhead with soft cloud sheen
        //   - Gleaming silver atmospheric horizon ribbon right above ry = 0
        //   - Deep dark metallic horizon/skyline negative-fill band right below ry = 0
        //   - Structured sunlit-vs-shaded stone paving & architectural reflection bands below
        //     ry = -0.25 so even flat vertical legs viewed from a 35-deg isometric camera show
        //     unmistakable metallic silver-to-pewter plane contrast and sheen sweeps!
        half3 zenithCol = half3(0.38h, 0.45h, 0.55h);
        half3 midSkyCol = half3(0.58h, 0.64h, 0.71h);
        half3 horizonSkyCol = half3(0.86h, 0.89h, 0.93h);

        half skyT = saturate((half)max(0.0, ry));
        half3 sky = lerp(horizonSkyCol, midSkyCol, smoothstep(0.0h, 0.34h, skyT));
        sky = lerp(sky, zenithCol, smoothstep(0.30h, 0.96h, skyT));
        sky *= 0.82h + 0.32h * skyVeil * roughDamp;

        // Broad sunlit sky bloom aligned with Daylight key direction.
        half outdoorDaylight = StationOutdoorDaylight();
        half rDotKey = saturate(dot((half3)R, keyDir));
        half broadSun = pow(rDotKey, lerp(8.0h, 3.2h, roughness));
        half tightSun = pow(rDotKey, lerp(42.0h, 11.0h, roughness));
        half3 sunTint = lerp(half3(1.0h, 0.99h, 0.96h), keyCol, 0.22h);
        sky += sunTint * (broadSun * 0.24h + tightSun * 0.36h) * smoothstep(-0.14h, 0.16h, (half)ry) * outdoorDaylight;

        // Lower hemisphere: rich dark horizon negative-fill + structured architectural/paving
        // bounce so vertical legs and aprons reflect distinct sunlit silver vs cool pewter.
        half groundT = saturate((half)max(0.0, -ry));
        half3 skylineDark = half3(0.068h, 0.076h, 0.090h);
        half3 pavingMid = half3(0.24h, 0.255h, 0.28h);
        half3 nadirDark = half3(0.065h, 0.072h, 0.082h);

        half bandArg = ((half)ry + 0.12h) / max(0.10h, roughness * 0.44h);
        half darkHorizonBand = exp(-(bandArg * bandArg));

        // Sunlit plaza sheen band around ry ~ -0.42 (right in the vertical-face isometric
        // reflection zone!) contrasting with darker perpendicular shadow flanks.
        half plazaArg = ((half)ry + 0.42h) / max(0.16h, roughness * 0.65h);
        half plazaSheen = exp(-(plazaArg * plazaArg)) * (0.35h + 0.65h * saturate(0.5h + 0.65h * keyAz + 0.25h * crossAz));

        half3 ground = lerp(pavingMid, nadirDark, smoothstep(0.45h, 0.96h, groundT));
        ground = lerp(ground, skylineDark, darkHorizonBand * 0.72h * roughDamp);
        ground = ground * (0.48h + 0.96h * archBands * roughDamp)
            + half3(0.22h, 0.23h, 0.25h) * plazaSheen * roughDamp;

        // Crisp metallic horizon transition widened gently by roughness.
        half horizonBlur = lerp(0.05h, 0.22h, roughness);
        half skyMix = smoothstep(-horizonBlur, horizonBlur, (half)ry);
        env = lerp(ground, sky, skyMix);

        // Luminous silver horizon crest right above the dark skyline band.
        half crestArg = ((half)ry - 0.07h) / max(0.08h, roughness * 0.38h);
        half horizonCrest = exp(-(crestArg * crestArg));
        env += half3(0.28h, 0.29h, 0.31h) * horizonCrest * (1.0h - roughness * 0.32h);

        // Scale the synthetic outdoor daylight dome with outdoor daylight so stainless poles,
        // railings, and street furniture stay dark at night unless lit by real local lights.
        half3 nightEnvTint = lerp(half3(0.76h, 0.86h, 1.08h), half3(1.0h, 1.0h, 1.0h), outdoorDaylight);
        env *= lerp(0.032h, 1.0h, outdoorDaylight) * nightEnvTint;
    }

    // Blend a restrained share of the real live station local cubemap when active so
    // nearby station walls, trains, and coloured signage subtly reflect in the metal.
    UNITY_BRANCH
    if (_StationGlassProbeCenter.w > 0.5) {
        float3 position = worldPos - _StationGlassProbeCenter.xyz;
        float3 edge = _StationGlassProbeExtents - abs(position);
        half weight = smoothstep(0.0, 2.0, min(edge.x, min(edge.y, edge.z))) * 0.26h;
        if (weight > 0.001h) {
            float3 side = step(0.0, R) * 2.0 - 1.0;
            float3 hit = (side * _StationGlassProbeExtents - position) / (side * max(abs(R), 0.0001));
            float3 lookup = position + min(hit.x, min(hit.y, hit.z)) * R;
            half3 probe = SAMPLE_TEXTURECUBE_LOD(_StationGlassProbe, sampler_StationGlassProbe,
                lookup, 1.5 + roughness * 3.0).rgb;
            env = lerp(env, probe * 1.10h, weight);
        }
    }

    return env;
}

half4 EvaluateStationStainless(
    float3 positionWS,
    half3 geometricNormal,
    float2 meshUV,
    half4 baseColor,
    half vertexAo,
    half smoothnessProp,
    half metallicProp,
    float4 stainlessParams,
    float4 fixtureProfile,
    half surfaceTransparent,
    float4 positionCS,
    half fogFactor,
    half3 ambientIrradiance)
{
    float density = stainlessParams.z;
    float mode = stainlessParams.w;
    float2 albedoUV, albedoDuvdx, albedoDuvdy;
    float2 surfUV, surfDuvdx, surfDuvdy;
    float3 pLocal;
    float3x3 frame = BuildStainlessFrame(positionWS, geometricNormal, density, mode, meshUV,
        albedoUV, albedoDuvdx, albedoDuvdy,
        surfUV, surfDuvdx, surfDuvdy,
        pLocal);
    float3 T = frame[0];
    float3 B = frame[1];

    half4 texAlbedo = SAMPLE_TEXTURE2D_GRAD(_BaseMap, sampler_BaseMap, albedoUV, albedoDuvdx, albedoDuvdy);
    half4 texSurf = SAMPLE_TEXTURE2D_GRAD(_FinishSurface, sampler_FinishSurface, surfUV, surfDuvdx, surfDuvdy);

    half4 albedo = texAlbedo * baseColor;
    albedo.rgb *= vertexAo;

    half4 result = half4(0.0h, 0.0h, 0.0h, 1.0h);

    // Ghost / Clear storey transparency: bypass metallic IBL and render a clean translucent ghost.
    UNITY_BRANCH
    if (surfaceTransparent > 0.5h) {
        half3 ghostRgb = albedo.rgb * (ambientIrradiance + half3(0.22h, 0.24h, 0.26h));
        ghostRgb = MixFog(ghostRgb, fogFactor);
        result = half4(ghostRgb, albedo.a);
    } else {
        // Calibrated #4 brushed micro-groove normal perturbation (crisp hairline lustre visible
        // both up close and at mid-range without looking corrugated) + subtle broad sheet-metal
        // rolling-mill curvature so flat aprons and legs catch silky metallic sheen waves.
        half2 slopes = (texSurf.rg * 255.0h - 128.0h) / 127.0h;
        float wave1 = sin(pLocal.x * 3.1 + pLocal.z * 2.0 + pLocal.y * 2.4);
        float wave2 = cos(pLocal.x * 1.8 - pLocal.y * 3.4 + pLocal.z * 2.6);
        float3 microNormal = SafeNormalize((float3)geometricNormal
            + T * (slopes.x * 0.038 + wave1 * 0.024)
            + B * (slopes.y * 0.105 + wave2 * 0.044));

        // Combine coherent hairline surface roughness with material smoothness.
        half mapRoughness = clamp(texSurf.b, 0.12h, 0.52h);
        half targetRoughness = clamp(1.0h - smoothnessProp, 0.12h, 0.62h);
        half roughness = clamp(lerp(targetRoughness, mapRoughness + (targetRoughness - 0.23h) * 0.65h, 0.88h), 0.13h, 0.58h);
        half cavityAo = lerp(0.90h, 1.0h, texSurf.a);

        half aniso = clamp((half)stainlessParams.y, 0.0h, 0.88h);
        half aBase = max(0.045h, roughness * roughness);
        half aspect = sqrt(max(0.08h, 1.0h - 0.84h * aniso));
        half ax = max(0.035h, aBase * aspect);
        half ay = min(0.82h, max(0.075h, aBase / aspect));

        half metallic = clamp(metallicProp, 0.60h, 0.98h);
        half3 f0 = lerp(half3(0.04h, 0.04h, 0.04h), albedo.rgb, metallic);
        half3 diffuseColor = albedo.rgb * (1.0h - metallic);

        half3 viewWS = GetWorldSpaceNormalizeViewDir(positionWS);
        half3 N = (half3)microNormal;
        half3 Th = (half3)T;
        half3 Bh = (half3)B;
        half NdotV = max(dot(N, viewWS), 0.001h);

        InputData inputData = (InputData)0;
        inputData.positionWS = positionWS;
        inputData.normalWS = N;
        inputData.viewDirectionWS = viewWS;
        inputData.shadowCoord = 0.0;
        inputData.fogCoord = fogFactor;
        inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(positionCS);
        inputData.shadowMask = half4(0.0h, 0.0h, 0.0h, 0.0h);

        AmbientOcclusionFactor aoFactor = (AmbientOcclusionFactor)0;
        aoFactor.indirectAmbientOcclusion = cavityAo;
        aoFactor.directAmbientOcclusion = 1.0h;
        uint meshRenderingLayers = GetMeshRenderingLayer();

        Light mainLight = GetMainLight(inputData, inputData.shadowMask, aoFactor);

        bool underground = IsUndergroundFixturePoint(positionWS, geometricNormal);
        half undergroundFill = UndergroundFixtureLight(positionWS, geometricNormal, surfaceTransparent);

        // 1. Anisotropic environment reflection (Lagarde bent normal + 3-tap cross-grain spread).
        float3 anisoBi = SafeNormalize(cross(T, (float3)viewWS));
        float3 anisoN = SafeNormalize(cross(anisoBi, T));
        float3 bentN = SafeNormalize(lerp(microNormal, anisoN, (float)aniso * 0.30));

        float spread = (float)roughness * (0.14 + 0.22 * (float)aniso);
        float3 R0 = reflect(-(float3)viewWS, bentN);
        float3 R1 = reflect(-(float3)viewWS, SafeNormalize(bentN + B * spread));
        float3 R2 = reflect(-(float3)viewWS, SafeNormalize(bentN - B * spread));

        half3 keyDir = mainLight.direction;
        half3 keyCol = mainLight.color * 3.14159265h;

        half3 env0 = SampleStainlessEnvironment(R0, roughness, positionWS, underground, undergroundFill, keyDir, keyCol);
        half3 env1 = SampleStainlessEnvironment(R1, roughness, positionWS, underground, undergroundFill, keyDir, keyCol);
        half3 env2 = SampleStainlessEnvironment(R2, roughness, positionWS, underground, undergroundFill, keyDir, keyCol);
        half3 envRadiance = env0 * 0.50h + (env1 + env2) * 0.25h;

        // Conductor Fresnel + subtle rough-metal multiscatter + delicate grazing-angle silver kick
        // (matches the gleaming oblique rims on brushed 304 steel panels in the reference photos).
        half3 fresnelIBL = F_SchlickRoughness(f0, NdotV, roughness);
        half grazing = 1.0h - saturate(NdotV);
        half grazingLift = 1.0h + (grazing * grazing * grazing) * 0.28h;
        half3 multiScatter = 1.0h + f0 * (0.20h * roughness);
        half iblStrength = clamp((half)stainlessParams.x, 0.0h, 1.25h);
        half3 indirectSpec = envRadiance * fresnelIBL * multiScatter * grazingLift * cavityAo * iblStrength;

        // Subtle ground-bounce darkening on downward undersides.
        half undersideOcclusion = lerp(0.66h, 1.0h, smoothstep(-0.85h, 0.15h, geometricNormal.y));
        indirectSpec *= undersideOcclusion;

        half3 indirectDiffuse = diffuseColor * ambientIrradiance * cavityAo * undergroundFill;

        // 2. Direct anisotropic lighting (key sun + fill directional + uncrushed local bulbs).
        half specBoost = 1.65h;
        half3 globalDirect = half3(0.0h, 0.0h, 0.0h);
#ifdef _LIGHT_LAYERS
        if (IsMatchingLightLayer(mainLight.layerMask, meshRenderingLayers))
#endif
        {
            globalDirect += StainlessDirectLobe(mainLight, N, Th, Bh, viewWS, f0, diffuseColor, ax, ay, specBoost);
        }

        half3 localDirect = half3(0.0h, 0.0h, 0.0h);
#if defined(_ADDITIONAL_LIGHTS)
        uint pixelLightCount = GetAdditionalLightsCount();

#if USE_CLUSTER_LIGHT_LOOP
        [loop] for (uint dirIndex = 0; dirIndex < min(URP_FP_DIRECTIONAL_LIGHTS_COUNT, MAX_VISIBLE_LIGHTS); dirIndex++)
        {
            uint lightIndex = dirIndex;
            CLUSTER_LIGHT_LOOP_SUBTRACTIVE_LIGHT_CHECK
            Light light = GetAdditionalLight(lightIndex, inputData, inputData.shadowMask, aoFactor);
#ifdef _LIGHT_LAYERS
            if (IsMatchingLightLayer(light.layerMask, meshRenderingLayers))
#endif
            {
                globalDirect += StainlessDirectLobe(light, N, Th, Bh, viewWS, f0, diffuseColor, ax, ay, specBoost);
            }
        }
#endif

        LIGHT_LOOP_BEGIN(pixelLightCount)
            Light light = GetAdditionalLight(lightIndex, inputData, inputData.shadowMask, aoFactor);
#ifdef _LIGHT_LAYERS
            if (IsMatchingLightLayer(light.layerMask, meshRenderingLayers))
#endif
            {
#if USE_CLUSTER_LIGHT_LOOP
                localDirect += StainlessDirectLobe(light, N, Th, Bh, viewWS, f0, diffuseColor, ax, ay, 1.50h);
#else
                int perObjectLightIndex = GetPerObjectLightIndex(lightIndex);
    #if USE_STRUCTURED_BUFFER_FOR_LIGHT_DATA
                bool isPunctual = _AdditionalLightsBuffer[perObjectLightIndex].position.w > 0.5;
    #else
                bool isPunctual = _AdditionalLightsPosition[perObjectLightIndex].w > 0.5;
    #endif
                if (isPunctual) {
                    localDirect += StainlessDirectLobe(light, N, Th, Bh, viewWS, f0, diffuseColor, ax, ay, 1.50h);
                } else {
                    globalDirect += StainlessDirectLobe(light, N, Th, Bh, viewWS, f0, diffuseColor, ax, ay, specBoost);
                }
#endif
            }
        LIGHT_LOOP_END
#endif

        // 3. Station overhead ceiling light & backlit wayfinding sign reflections + train/surface lights.
        half fixture = FixtureReflection(positionWS, viewWS, N, geometricNormal,
            1.0h - roughness, fixtureProfile, surfaceTransparent);
        half3 trainBeam = StationTrainBeamLighting(positionWS, N, viewWS,
            albedo.rgb, 1.0h - roughness, metallic, surfaceTransparent);
        half cabinAo;
        half3 trainCabin = StationTrainCabinLighting(positionWS, N, viewWS,
            albedo.rgb, 1.0h - roughness, metallic, surfaceTransparent, cabinAo);
        trainBeam += trainCabin;
        half3 surfaceLight = StationSurfaceLighting(positionWS, N, viewWS,
            albedo.rgb, 1.0h - roughness, metallic, surfaceTransparent);
        half nightFactor = saturate((half)_StationOutdoorNight);
        half3 indoorRoom = IndoorFixtureNightLight(positionWS, geometricNormal, nightFactor, 1.0h);
        half3 outdoorLamp = SampleStationOutdoorLight(positionWS, geometricNormal);
        half3 nightSum = indoorRoom + outdoorLamp;
        half nightScale = dot(StationNightLightLimit(nightSum, positionWS, geometricNormal), half3(1,1,1)) / max(dot(nightSum, half3(1,1,1)), 1e-4h);
        indoorRoom *= nightScale;
        outdoorLamp *= nightScale;
        half3 roomAndOutdoorMetal = (diffuseColor + f0 * 0.42h) * indoorRoom + (diffuseColor + f0 * 0.32h) * outdoorLamp;

        half3 finalRgb = (indirectDiffuse + indirectSpec + globalDirect * undergroundFill + localDirect + roomAndOutdoorMetal) * cabinAo + trainBeam + surfaceLight;
        finalRgb += fixture * fresnelIBL * half3(1.0h, 0.98h, 0.95h) * 1.75h;
        finalRgb = StainlessHighlightShoulder(finalRgb);
        finalRgb = MixFog(finalRgb, fogFactor);
        result = half4(finalRgb, 1.0h);
    }

    return result;
}

#endif
