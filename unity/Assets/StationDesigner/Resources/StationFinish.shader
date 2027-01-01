// The station's finish shader — URP Lit's lighting for the cell surfaces, with the two
// inputs URP Lit ignores: the mesher's per-vertex ambient occlusion and the source's
// "no environment reflections" rule.
//
// Plan 13 §2. `game/src/render/materials.ts` builds every finish as a
// `MeshStandardMaterial` with `vertexColors: true`; `chunkMesher.ts` writes the source's
// AO into the vertex colour (walls 0.4–1, tops 0.45–1, the hard-coded bottoms 0.6).
// `StationCellView` uploads that same channel (`mesh.colors`), but URP/Lit never reads
// `COLOR`, so every surface rendered with no occlusion — the flat, white slabs in the
// playtest. This shader multiplies the albedo by the vertex colour and then runs URP's
// own `UniversalFragmentPBR`, so lighting, additional lights, shadows-off and fog behave
// exactly like the rest of the pipeline.
//
// Properties are the ones `StationFinishLibrary.CreateMaterial` writes, so a material
// built by the library is valid here without a second code path:
//   _BaseMap (sRGB, Repeat, scale from the finish recipe), _BaseColor (white, or a painted tint),
//   _Smoothness (1 - roughness), _Metallic, _Cull (0 for the double-sided ceiling family).
//
// The source has no environment map and no tone mapping; `_ENVIRONMENTREFLECTIONS_OFF` is
// enabled on every finish material by the library so a metallic finish shows its direct
// highlight and not the Unity skybox. Glass (lift/PSD/balustrade) does not use this
// shader — see `StationGlass`.
Shader "Metro/Station Finish"
{
    Properties
    {
        [MainTexture] _BaseMap("Base Map", 2D) = "white" {}
        [MainColor] _BaseColor("Base Color", Color) = (1,1,1,1)
        [NoScaleOffset] _FinishSurface("Finish Surface (RG slopes, B roughness)", 2D) = "gray" {}
        [HideInInspector] _FinishRelief("Finish Relief", Vector) = (0,0,0,0)
        [HideInInspector] _FixtureReflection("Fixture Reflection", Vector) = (0,0,0,0)
        [HideInInspector] _GlassOptics("Glass Optics", Vector) = (0,0,0,0)
        [HideInInspector] _StainlessParams("Stainless Params", Vector) = (0,0,0,0)
        [HideInInspector] _ShowcaseLight("Showcase Light", Vector) = (0,0,0,0)
        _Smoothness("Smoothness", Range(0,1)) = 0.22
        _Metallic("Metallic", Range(0,1)) = 0
        [HideInInspector] _VertexColorWeight("Vertex Color Weight", Float) = 1
        [Enum(UnityEngine.Rendering.CullMode)] _Cull("Cull", Float) = 2
        [Toggle(_ALPHATEST_ON)] _AlphaClip("Alpha Clip", Float) = 0
        _Cutoff("Alpha Cutoff", Range(0,1)) = 0.5
        [HideInInspector] _Surface("__surface", Float) = 0
        [HideInInspector] _Blend("__blend", Float) = 0
        [HideInInspector] _SrcBlend("__src", Float) = 1
        [HideInInspector] _DstBlend("__dst", Float) = 0
        [HideInInspector] _ZWrite("__zw", Float) = 1
        [HideInInspector] _OffsetFactor("Offset Factor", Float) = 0
        [HideInInspector] _OffsetUnits("Offset Units", Float) = 0
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0,0,0,0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
        [HideInInspector] _BackdropHaze("Backdrop Haze", Float) = 0
    }

    SubShader
    {
        Tags
        {
            "RenderType" = "Opaque"
            "RenderPipeline" = "UniversalPipeline"
            "Queue" = "Geometry"
        }
        LOD 300

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            Blend[_SrcBlend][_DstBlend]
            ZWrite[_ZWrite]
            Cull[_Cull]
            Offset[_OffsetFactor], [_OffsetUnits]

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex StationFinishVertex
            #pragma fragment StationFinishFragment

            // Material keywords: the vertex colour is always on (it is the AO channel).
            // `multi_compile` (not `shader_feature`) because every finish material is
            // built at runtime, so no build-time material references these variants and
            // `shader_feature` would strip them out of the player.
            #pragma multi_compile_fragment _ _ALPHATEST_ON
            #pragma multi_compile_fragment _ _ENVIRONMENTREFLECTIONS_OFF
            #pragma multi_compile_local_fragment _ _STATION_SURFACE_MAP
            #pragma multi_compile_local _ _STATION_PLAN

            // Universal Pipeline keywords. The station's rig is one key + one fill
            // directional and no shadow maps (the source sets `shadowMap.enabled = false`),
            // so the shadow keywords are deliberately absent: `GetMainLight` then returns
            // full attenuation and the variants are not compiled at all.
            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            #pragma multi_compile _ _CLUSTER_LIGHT_LOOP
            #pragma multi_compile_fragment _ _LIGHT_COOKIES
            #pragma multi_compile_fog
            #pragma multi_compile_instancing
            #pragma instancing_options renderinglayer

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                half _Smoothness;
                half _Metallic;
                half _VertexColorWeight;
                half _Cutoff;
                half _Surface;
                float4 _FinishRelief;
                float4 _FixtureReflection;
                float4 _GlassOptics;
                float4 _StainlessParams;
                float4 _ShowcaseLight;
                float4 _SectionPlane;
                float _SectionClip;
                float _BackdropHaze;
            CBUFFER_END
            #define STATION_SECTION_CLIP_IN_CBUFFER
            #include "StationSectionClip.hlsl"
            #include "StationFinishRelief.hlsl"
            #include "StationFixtureReflection.hlsl"
            #include "StationGlassReflection.hlsl"
            #include "StationTrainBeamLight.hlsl"
            #include "StationSurfaceLight.hlsl"
            #include "StationOutdoorLightField.hlsl"

            float4 _StationBackdropFog;
            float _StationBackdropDepthLimit;
            float4 _StationBackdropInner;

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            TEXTURE2D(_FinishSurface);
            SAMPLER(sampler_FinishSurface);

            #include "StationStainless.hlsl"

            #if defined(_STATION_SURFACE_MAP)
            float3 FinishSurfaceNormal(float3 positionWS, float2 uv, float3 normalWS, half2 slopes)
            {
                // Cell chunks and converted section materials need no mesh tangents.
                // The signed UV Jacobian keeps mirrored and slope-mapped faces oriented.
                float3 dx = ddx(positionWS);
                float3 dy = ddy(positionWS);
                float2 uvX = ddx(uv);
                float2 uvY = ddy(uv);
                float orientation = sign(uvX.x * uvY.y - uvX.y * uvY.x);
                float3 tangent = SafeNormalize(dx * uvY.y - dy * uvX.y) * orientation;
                float3 bitangent = SafeNormalize(dy * uvX.x - dx * uvY.x) * orientation;
                return normalize(normalWS + slopes.x * tangent + slopes.y * bitangent);
            }
            #endif

            // Ambient is passed explicitly by `StationRenderRig` instead of read from the
            // SH probe: the source's rig is exactly "ambient + hemisphere", so the shader
            // can evaluate it per pixel from three colours and needs no baked probe (a
            // build with no lightmaps is the normal case for this station).
            half4 _StationAmbient;
            half4 _StationHemiSky;
            half4 _StationHemiGround;

            half3 StationAmbientIrradiance(half3 normalWS)
            {
                half up = 0.5h * (normalWS.y + 1.0h);
                return _StationAmbient.rgb + lerp(_StationHemiGround.rgb, _StationHemiSky.rgb, up);
            }

            // Analytical + probe architectural reflection for polished metro marble tiles.
            // Matches Web `evaluateMarbleReflection` (Fresnel curve, parallax ceiling strips/
            // downlights, bevel glints, lippage stepping across joints, zero reflection in grout).
            half3 EvaluateMarbleEnvironmentReflection(float3 positionWS, half3 geometricNormal,
                half3 viewWS, float2 tileTilt, half smoothness, half tileSpecMask,
                half tileBevelMask, half tileAoMask, float2 finishAxis)
            {
                if (tileSpecMask <= 0.002h) return half3(0.0h, 0.0h, 0.0h);

                float3 acrossWS = abs(geometricNormal.y) < 0.1 && abs(geometricNormal.x) > abs(geometricNormal.z)
                    ? float3(0.0, 0.0, 1.0) : float3(1.0, 0.0, 0.0);
                float3 upWS = abs(geometricNormal.y) < 0.1
                    ? float3(0.0, 1.0, 0.0) : float3(0.0, 0.0, 1.0);
                if (dot(finishAxis, finishAxis) >= 0.5) {
                    acrossWS = SafeNormalize(TransformObjectToWorldDir(float3(finishAxis.x, 0.0, finishAxis.y), false));
                    upWS = SafeNormalize(TransformObjectToWorldDir(
                        abs(geometricNormal.y) < 0.1 ? float3(0.0, 1.0, 0.0) : float3(-finishAxis.y, 0.0, finishAxis.x), false));
                }
                float3 reflN = SafeNormalize((float3)geometricNormal + acrossWS * (tileTilt.x * 1.45) + upWS * (tileTilt.y * 1.45));
                float3 R = reflect(-viewWS, reflN);

                float ndotv = max(0.0, dot(reflN, viewWS));
                float grazing = 1.0 - ndotv;
                float fresnel = 0.028 + 0.54 * pow(grazing, 3.2);
                float roughness = 1.0 - (float)smoothness;
                float polish = clamp(1.0 - (roughness - 0.14) * 2.2, 0.15, 1.0);

                float upH = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
                float horz = 1.0 - abs(R.y);
                half3 env = lerp(
                    half3(0.14h, 0.15h, 0.17h),
                    lerp(half3(0.42h, 0.45h, 0.49h), half3(0.62h, 0.65h, 0.69h), (half)pow(upH, 0.75)),
                    (half)smoothstep(0.12, 0.88, upH));
                env += half3(0.18h, 0.19h, 0.21h) * (half)pow(horz, 2.8);

                // Blend the real station cubemap probe when present so nearby walls/signs reflect naturally.
                UNITY_BRANCH
                if (_StationGlassProbeCenter.w > 0.5) {
                    float3 localPos = positionWS - _StationGlassProbeCenter.xyz;
                    float3 edge = _StationGlassProbeExtents - abs(localPos);
                    half probeW = (half)smoothstep(0.0, 2.0, min(edge.x, min(edge.y, edge.z))) * 0.72h;
                    if (probeW > 0.001h) {
                        float3 side = step(0.0, R) * 2.0 - 1.0;
                        float3 hit = (side * _StationGlassProbeExtents - localPos) / (side * max(abs(R), 0.0001));
                        float3 lookup = localPos + min(hit.x, min(hit.y, hit.z)) * R;
                        half lod = lerp(2.2h, 0.5h, (half)polish);
                        half3 probeCol = SAMPLE_TEXTURECUBE_LOD(_StationGlassProbe, sampler_StationGlassProbe, lookup, lod).rgb;
                        env = lerp(env, probeCol, probeW);
                    }
                }

                // Broad overhead softbox & fill sheen matching Web (no synthetic floating dots).
                // Real placed ceiling fixtures reflect sharply via FixtureReflection above.
                float3 softboxDir = normalize(float3(0.42, 0.69, 0.58));
                float broadLobe = pow(max(0.0, dot(R, softboxDir)), 10.0) * (0.28 + 0.45 * polish);
                float tightLobe = pow(max(0.0, dot(R, softboxDir)), 48.0) * (0.42 * polish);
                float3 fillDir = normalize(float3(-0.55, 0.70, -0.45));
                float fillLobe = pow(max(0.0, dot(R, fillDir)), 14.0) * (0.16 + 0.22 * polish);

                float bevelGlint = (float)tileBevelMask * (0.22 + 0.58 * grazing);
                half3 reflection = env * (half)(0.48 + 0.28 * polish) + half3(1.0h, 0.99h, 0.97h) * (half)(broadLobe + tightLobe + fillLobe);
                half strength = (half)((fresnel * (0.65 + 0.35 * polish) + bevelGlint * 0.24) * (float)tileSpecMask * lerp(0.75, 1.0, (float)tileAoMask));
                return reflection * strength;
            }

            // Evaluate URP PBR while keeping local point/spot light sources (rail signals,
            // switchboard indicator bulbs, monitors, TVs, kiosks, traffic lights) uncrushed
            // by the underground sun/ambient darkening factor (`undergroundFill`).
            half4 StationFinishPBR(InputData inputData, SurfaceData surfaceData, half undergroundFill, half localSmoothness)
            {
                BRDFData brdfData;
                InitializeBRDFData(surfaceData, brdfData);

                BRDFData brdfDataClearCoat = CreateClearCoatBRDFData(surfaceData, brdfData);
                half4 shadowMask = CalculateShadowMask(inputData);
                AmbientOcclusionFactor aoFactor = CreateAmbientOcclusionFactor(inputData, surfaceData);
                uint meshRenderingLayers = GetMeshRenderingLayer();

                Light mainLight = GetMainLight(inputData, shadowMask, aoFactor);
                MixRealtimeAndBakedGI(mainLight, inputData.normalWS, inputData.bakedGI);

                half3 globalLight = GlobalIllumination(brdfData, brdfDataClearCoat, surfaceData.clearCoatMask,
                    inputData.bakedGI, aoFactor.indirectAmbientOcclusion, inputData.positionWS,
                    inputData.normalWS, inputData.viewDirectionWS, inputData.normalizedScreenSpaceUV);

            #ifdef _LIGHT_LAYERS
                if (IsMatchingLightLayer(mainLight.layerMask, meshRenderingLayers))
            #endif
                {
                    globalLight += LightingPhysicallyBased(brdfData, brdfDataClearCoat, mainLight,
                        inputData.normalWS, inputData.viewDirectionWS, surfaceData.clearCoatMask, false);
                }

                half3 localLight = half3(0.0h, 0.0h, 0.0h);

            #if defined(_ADDITIONAL_LIGHTS)
                uint pixelLightCount = GetAdditionalLightsCount();

            #if USE_CLUSTER_LIGHT_LOOP
                [loop] for (uint dirIndex = 0; dirIndex < min(URP_FP_DIRECTIONAL_LIGHTS_COUNT, MAX_VISIBLE_LIGHTS); dirIndex++)
                {
                    uint lightIndex = dirIndex;
                    CLUSTER_LIGHT_LOOP_SUBTRACTIVE_LIGHT_CHECK
                    Light light = GetAdditionalLight(lightIndex, inputData, shadowMask, aoFactor);
            #ifdef _LIGHT_LAYERS
                    if (IsMatchingLightLayer(light.layerMask, meshRenderingLayers))
            #endif
                    {
                        globalLight += LightingPhysicallyBased(brdfData, brdfDataClearCoat, light,
                            inputData.normalWS, inputData.viewDirectionWS, surfaceData.clearCoatMask, false);
                    }
                }
            #endif

                SurfaceData localSurface = surfaceData;
                localSurface.smoothness = localSmoothness;
                BRDFData localBrdf;
                InitializeBRDFData(localSurface, localBrdf);

                LIGHT_LOOP_BEGIN(pixelLightCount)
                    Light light = GetAdditionalLight(lightIndex, inputData, shadowMask, aoFactor);
            #ifdef _LIGHT_LAYERS
                    if (IsMatchingLightLayer(light.layerMask, meshRenderingLayers))
            #endif
                    {
            #if USE_CLUSTER_LIGHT_LOOP
                        localLight += LightingPhysicallyBased(localBrdf, brdfDataClearCoat, light,
                            inputData.normalWS, inputData.viewDirectionWS, surfaceData.clearCoatMask, false);
            #else
                        int perObjectLightIndex = GetPerObjectLightIndex(lightIndex);
                #if USE_STRUCTURED_BUFFER_FOR_LIGHT_DATA
                        bool isPunctual = _AdditionalLightsBuffer[perObjectLightIndex].position.w > 0.5;
                #else
                        bool isPunctual = _AdditionalLightsPosition[perObjectLightIndex].w > 0.5;
                #endif
                        if (isPunctual) {
                            localLight += LightingPhysicallyBased(localBrdf, brdfDataClearCoat, light,
                                inputData.normalWS, inputData.viewDirectionWS, surfaceData.clearCoatMask, false);
                        } else {
                            globalLight += LightingPhysicallyBased(brdfData, brdfDataClearCoat, light,
                                inputData.normalWS, inputData.viewDirectionWS, surfaceData.clearCoatMask, false);
                        }
            #endif
                    }
                LIGHT_LOOP_END
            #endif

            #if defined(_ADDITIONAL_LIGHTS_VERTEX)
                globalLight += inputData.vertexLighting * brdfData.diffuse;
            #endif

                half3 finalRgb = globalLight * undergroundFill + localLight + surfaceData.emission;
                return half4(finalRgb, surfaceData.alpha);
            }

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                #if defined(_STATION_PLAN)
                float2 finishAxis : TEXCOORD1;
                #endif
                half4 color : COLOR;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                half3 normalWS : TEXCOORD2;
                half4 color : COLOR;
                half fogFactor : TEXCOORD3;
                #if defined(_STATION_PLAN)
                float2 finishAxis : TEXCOORD4;
                float2 rawUv : TEXCOORD5;
                #endif
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings StationFinishVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);

                VertexPositionInputs positions = GetVertexPositionInputs(input.positionOS.xyz);
                VertexNormalInputs normals = GetVertexNormalInputs(input.normalOS);

                output.positionCS = positions.positionCS;
                output.positionWS = positions.positionWS;
                output.normalWS = normals.normalWS;
                output.uv = TRANSFORM_TEX(input.uv, _BaseMap);
                output.color = input.color;
                output.fogFactor = ComputeFogFactor(positions.positionCS.z);
                #if defined(_STATION_PLAN)
                output.finishAxis = input.finishAxis;
                output.rawUv = input.uv;
                #endif
                return output;
            }

            half4 StationFinishFragment(Varyings input, FRONT_FACE_TYPE facing : FRONT_FACE_SEMANTIC) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);

                ClipStationSection(input.positionWS);
                // _StationGlassCapture == 1: glass/probe/CCTV capture — clip transparent glazing, keep mirrors opaque.
                // _StationGlassCapture == 2: mirror planar capture — clip only mirrors on the active mirror plane.
                if (_StationGlassCapture > 0.5 && _StationGlassCapture < 1.5 && _GlassOptics.w > 0.5 && _GlassOptics.w < 1.5)
                    clip(-1.0);
                if (_StationGlassCapture > 1.5 && _GlassOptics.w > 1.5 &&
                    abs(dot(_StationMirrorPlane, float4(input.positionWS, 1.0))) < 0.04)
                    clip(-1.0);
                half3 geometricNormal = NormalizeNormalPerPixel(input.normalWS);
                geometricNormal = IS_FRONT_VFACE(facing, geometricNormal, -geometricNormal);

                UNITY_BRANCH
                if (_StainlessParams.x > 0.5) {
                    half vertexAo = lerp(1.0h, input.color.r, _VertexColorWeight);
                    return EvaluateStationStainless(
                        input.positionWS,
                        geometricNormal,
                        input.uv,
                        _BaseColor,
                        vertexAo,
                        _Smoothness,
                        _Metallic,
                        _StainlessParams,
                        _FixtureReflection,
                        _Surface,
                        input.positionCS,
                        input.fogFactor,
                        StationAmbientIrradiance(geometricNormal));
                }

                bool bakedJoints = HasBakedFinishJoints(geometricNormal, _FinishRelief);
                half4 albedo;
                UNITY_BRANCH
                if (bakedJoints) {
                    albedo = SAMPLE_TEXTURE2D_GRAD(_BaseMap, sampler_BaseMap,
                        FinishFaceUV(input.uv, _FinishRelief.y), ddx(input.uv), ddy(input.uv));
                } else {
                    albedo = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, input.uv);
                }
                albedo *= _BaseColor;
                // The mesher's AO, exactly as the source's `vertexColors: true` applies it.
                albedo.rgb *= lerp(1.0h, input.color.rgb, _VertexColorWeight);

                #if defined(_ALPHATEST_ON)
                    clip(albedo.a - _Cutoff);
                #endif

                SurfaceData surface = (SurfaceData)0;
                surface.albedo = albedo.rgb;
                surface.alpha = albedo.a;
                surface.metallic = _Metallic;
                surface.smoothness = _Smoothness;
                surface.occlusion = 1.0h;
                surface.normalTS = half3(0.0h, 0.0h, 1.0h);
                surface.specular = half3(0.0h, 0.0h, 0.0h);
                surface.clearCoatMask = 0.0h;
                surface.clearCoatSmoothness = 0.0h;

                InputData lighting = (InputData)0;
                lighting.positionWS = input.positionWS;
                lighting.normalWS = geometricNormal;
                #if defined(_STATION_SURFACE_MAP)
                    if (!bakedJoints && _FinishRelief.x != CERAMIC_TILE_RELIEF) {
                        half3 finish = SAMPLE_TEXTURE2D(_FinishSurface, sampler_FinishSurface, input.uv).rgb;
                        half2 slopes = (finish.rg * 255.0h - 128.0h) / 127.0h;
                        lighting.normalWS = FinishSurfaceNormal(input.positionWS, input.uv, lighting.normalWS, slopes);
                        surface.smoothness = 1.0h - finish.b;
                    }
                #endif
                if (bakedJoints && _FinishRelief.x == 5.0) surface.smoothness = 0.66h;
                lighting.viewDirectionWS = GetWorldSpaceNormalizeViewDir(input.positionWS);
                bool isMarble = _FinishRelief.x == MARBLE_RELIEF;
                half marbleSpecMask = 1.0h;
                half marbleBevelMask = 0.0h;
                half marbleAoMask = 1.0h;
                float2 marbleTilt = float2(0.0, 0.0);
                #if defined(_STATION_PLAN)
                float2 planFinishAxis = input.finishAxis;
                float2 planRawUv = input.rawUv;
                #else
                float2 planFinishAxis = float2(0.0, 0.0);
                float2 planRawUv = float2(0.0, 0.0);
                #endif
                if (isMarble) {
                    ApplyMarbleTileRelief(input.positionWS, lighting.viewDirectionWS, geometricNormal,
                        _FinishRelief, planFinishAxis, planRawUv,
                        surface, lighting.normalWS, marbleSpecMask, marbleBevelMask, marbleAoMask, marbleTilt);
                } else {
                    ApplyFinishRelief(input.positionWS, lighting.viewDirectionWS, geometricNormal, _FinishRelief,
                        _BaseColor.rgb * lerp(1.0h, input.color.rgb, _VertexColorWeight), bakedJoints,
                        planFinishAxis, planRawUv, surface, lighting.normalWS);
                }
                lighting.shadowCoord = 0.0;
                lighting.fogCoord = input.fogFactor;
                lighting.vertexLighting = half3(0.0h, 0.0h, 0.0h);
                lighting.bakedGI = StationAmbientIrradiance(lighting.normalWS);
                lighting.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(input.positionCS);
                lighting.shadowMask = half4(0.0h, 0.0h, 0.0h, 0.0h);

                half fixture = FixtureReflection(input.positionWS, lighting.viewDirectionWS, lighting.normalWS,
                    geometricNormal, surface.smoothness, _FixtureReflection, _Surface, isMarble ? 0.65 : 0.055);
                if (isMarble) fixture *= marbleSpecMask;
                UNITY_BRANCH
                if (_GlassOptics.w > 1.5) {
                    half4 mirrorCol = CompositeStationMirror(input.positionWS, geometricNormal, lighting.viewDirectionWS,
                        albedo, fixture, _GlassOptics, lighting.bakedGI);
                    mirrorCol.rgb = MixFog(mirrorCol.rgb, lighting.fogCoord);
                    return mirrorCol;
                }
                UNITY_BRANCH
                if (_GlassOptics.w > 0.5) {
                    half4 glass = CompositeStationGlass(input.positionWS, geometricNormal, lighting.viewDirectionWS,
                        albedo, fixture, _GlassOptics, _ShowcaseLight);
                    glass.rgb += StationTrainBeamGlassGlint(input.positionWS, geometricNormal, lighting.viewDirectionWS);
                    glass.rgb = MixFog(glass.rgb, lighting.fogCoord);
                    return glass;
                }
                half beamSmoothness = surface.smoothness;
                // Underground enamel and glass take their sharp highlights from the fixtures.
                // Broad station lights still contribute diffuse fill to the finish.
                if (_FixtureReflection.z > 1.5) {
                    half fillSmoothness = IsUndergroundFixturePoint(input.positionWS, geometricNormal) ? 0.25h : 0.72h;
                    surface.smoothness = min(surface.smoothness, fillSmoothness);
                }
                half undergroundFill = UndergroundFixtureLight(input.positionWS, geometricNormal, _Surface);
                UNITY_BRANCH
                if (_Surface <= 0.5h && _ShowcaseLight.w > 0.01h) {
                    half fillBoost = lerp(1.22h, 0.78h, undergroundFill);
                    surface.emission = (_ShowcaseLight.w > 0.5h ? surface.albedo : half3(1.0h, 1.0h, 1.0h))
                        * (half3)_ShowcaseLight.rgb * fillBoost;
                }
                half localSmoothness = min(beamSmoothness, 0.56h);
                half4 color = StationFinishPBR(lighting, surface, undergroundFill, localSmoothness);
                color.rgb += StationTrainBeamLighting(input.positionWS, lighting.normalWS, lighting.viewDirectionWS,
                    surface.albedo, beamSmoothness, surface.metallic, _Surface);
                half trainCabinAo;
                half3 trainCabinLight = StationTrainCabinLighting(input.positionWS, lighting.normalWS, lighting.viewDirectionWS,
                    surface.albedo, beamSmoothness, surface.metallic, _Surface, trainCabinAo);
                color.rgb = color.rgb * trainCabinAo + trainCabinLight;
                color.rgb += StationSurfaceLighting(input.positionWS, lighting.normalWS, lighting.viewDirectionWS,
                    surface.albedo, beamSmoothness, surface.metallic, _Surface);
                half allowFieldLight = (_Surface <= 0.5h || _BaseColor.a > 0.95h) ? 1.0h : 0.0h;
                if (allowFieldLight > 0.5h) {
                    half nightFactor = saturate((half)_StationOutdoorNight);
                    half3 indoorRoom = IndoorFixtureNightLight(input.positionWS, lighting.normalWS, nightFactor, allowFieldLight);
                    half3 outdoorLamp = SampleStationOutdoorLight(input.positionWS, lighting.normalWS);
                    color.rgb += surface.albedo * lerp(1.0h, 0.35h, surface.metallic) * StationNightLightLimit(indoorRoom + outdoorLamp, input.positionWS, lighting.normalWS);
                }
                if (_Surface <= 0.5h && _ShowcaseLight.w > 0.01h) {
                    half3 over = max(color.rgb - 0.76h, half3(0.0h, 0.0h, 0.0h));
                    color.rgb = min(color.rgb, 0.76h) + over / (1.0h + over * 2.2h);
                }
                if (_FixtureReflection.z > 2.5 && _FixtureReflection.z < 3.5) fixture /= max(surface.alpha, 0.23h);
                color.rgb += fixture * half3(1.0h, 0.98h, 0.94h);
                if (isMarble && _Surface <= 0.5h) {
                    color.rgb += EvaluateMarbleEnvironmentReflection(input.positionWS, geometricNormal,
                        lighting.viewDirectionWS, marbleTilt, surface.smoothness,
                        marbleSpecMask, marbleBevelMask, marbleAoMask, planFinishAxis);
                }
                color.rgb = MixFog(color.rgb, lighting.fogCoord);
                if (_BackdropHaze > 0.5)
                {
                    float2 outDelta = max(0.0, max(_StationBackdropInner.xy - input.positionWS.xz, input.positionWS.xz - _StationBackdropInner.zw));
                    float outDist = length(outDelta);
                    float depthLimit = max(1.0, _StationBackdropDepthLimit > 0.5 ? _StationBackdropDepthLimit : 440.0);
                    float t = saturate(outDist / depthLimit);
                    float edgeEase = smoothstep(0.0, 18.0, outDist);
                    float backdropHaze = saturate((1.0 - exp(-outDist * 0.0085)) * lerp(0.55, 1.0, edgeEase));
                    backdropHaze = lerp(backdropHaze, 1.0, smoothstep(0.55, 0.96, t));
                    color.rgb = lerp(color.rgb, (half3)_StationBackdropFog.rgb, (half)backdropHaze);
                }
                // Opaque surfaces write alpha 1; a ghosted (storey-cutaway) clone keeps
                // its alpha so the transparent blend reads. This is URP Lit's
                // `OutputAlpha`, driven by the `_Surface` the ghost palette writes.
                color.a = _Surface > 0.5h ? color.a : 1.0h;
                return color;
            }
            ENDHLSL
        }

        // The depth and depth-normal passes keep the finish surfaces inside the screen
        // space occlusion / depth consumers the PC renderer already runs.
        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R
            Cull[_Cull]
            Offset[_OffsetFactor], [_OffsetUnits]

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex DepthVertex
            #pragma fragment DepthFragment
            #pragma multi_compile_fragment _ _ALPHATEST_ON
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                half _Smoothness;
                half _Metallic;
                half _VertexColorWeight;
                half _Cutoff;
                half _Surface;
                float4 _FinishRelief;
                float4 _FixtureReflection;
                float4 _GlassOptics;
                float4 _StainlessParams;
                float4 _ShowcaseLight;
                float4 _SectionPlane;
                float _SectionClip;
                float _BackdropHaze;
            CBUFFER_END
            #define STATION_SECTION_CLIP_IN_CBUFFER
            #include "StationSectionClip.hlsl"

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            struct DepthAttributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct DepthVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            DepthVaryings DepthVertex(DepthAttributes input)
            {
                DepthVaryings output = (DepthVaryings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                output.uv = TRANSFORM_TEX(input.uv, _BaseMap);
                return output;
            }

            half4 DepthFragment(DepthVaryings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                #if defined(_ALPHATEST_ON)
                    half alpha = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, input.uv).a * _BaseColor.a;
                    clip(alpha - _Cutoff);
                #endif
                return 0;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }
            ZWrite On
            Cull[_Cull]
            Offset[_OffsetFactor], [_OffsetUnits]

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex NormalsVertex
            #pragma fragment NormalsFragment
            #pragma multi_compile_fragment _ _ALPHATEST_ON
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                half _Smoothness;
                half _Metallic;
                half _VertexColorWeight;
                half _Cutoff;
                half _Surface;
                float4 _FinishRelief;
                float4 _FixtureReflection;
                float4 _GlassOptics;
                float4 _StainlessParams;
                float4 _ShowcaseLight;
                float4 _SectionPlane;
                float _SectionClip;
                float _BackdropHaze;
            CBUFFER_END
            #define STATION_SECTION_CLIP_IN_CBUFFER
            #include "StationSectionClip.hlsl"

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            struct NormalAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct NormalVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 normalWS : TEXCOORD0;
                float2 uv : TEXCOORD1;
                float3 positionWS : TEXCOORD2;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            NormalVaryings NormalsVertex(NormalAttributes input)
            {
                NormalVaryings output = (NormalVaryings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.uv = TRANSFORM_TEX(input.uv, _BaseMap);
                return output;
            }

            half4 NormalsFragment(NormalVaryings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                #if defined(_ALPHATEST_ON)
                    half alpha = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, input.uv).a * _BaseColor.a;
                    clip(alpha - _Cutoff);
                #endif
                return half4(NormalizeNormalPerPixel(input.normalWS), 0.0);
            }
            ENDHLSL
        }
    }

    FallBack "Universal Render Pipeline/Lit"
}
