// Procedural GPU-instanced 3D lawn grass blades for Unity 6 URP.
//
// Renders opaque, double-sided tapered grass blades and meadow wildflower blooms rooted on top
// of every visible lawn tile (both 10 cm raised and 4 mm flush slabs). Uses world-space macro
// patch variation and per-blade height/sway hashing so adjacent 1 x 1 m tiles fuse into one
// continuous natural park lawn, blends smoothly to zero height at the far fade distance, and
// honours Station Designer's cutaway plane (`StationSectionClip.hlsl`), hemisphere ambient rig,
// URP directional + local lights, train headlight beams, and horizon fog.
Shader "Metro/Station Grass"
{
    Properties
    {
        [MainColor] _BaseColor("Base Color", Color) = (1,1,1,1)
        _WindStrength("Wind Strength", Range(0, 0.008)) = 0.008
        _WindSpeed("Wind Speed", Range(0, 6)) = 1.65
        _WindFreq("Wind Frequency", Range(0.05, 2)) = 0.38
        _PatchStrength("Macro Patch Variation", Range(0, 0.4)) = 0.14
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
        LOD 200

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            half4 _BaseColor;
            float _WindStrength;
            float _WindSpeed;
            float _WindFreq;
            half _PatchStrength;
            float4 _SectionPlane;
            float _SectionClip;
            float _BackdropHaze;
        CBUFFER_END
        #define STATION_SECTION_CLIP_IN_CBUFFER

        // Global per-camera fade driven by `StationInstancedSurfaceDrawer`:
        // x = fadeStart (m), y = fadeEnd (m), z = isOrtho (0 or 1), w = orthoEffectiveDist (m).
        float4 _StationGrassFade;

        float GrassHash12(float2 p)
        {
            float3 p3 = frac(float3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return frac((p3.x + p3.y) * p3.z);
        }

        float GrassDistanceScale(float3 rootWS)
        {
            float fadeStart = _StationGrassFade.y > 0.01 ? _StationGrassFade.x : 36.0;
            float fadeEnd = _StationGrassFade.y > 0.01 ? _StationGrassFade.y : 52.0;
            float camDist = _StationGrassFade.z > 0.5
                ? _StationGrassFade.w
                : distance(_WorldSpaceCameraPos.xyz, rootWS);
            float t = saturate((fadeEnd - camDist) / max(0.01, fadeEnd - fadeStart));
            return t * t * (3.0 - 2.0 * t);
        }

        float3 DisplaceGrassVertex(
            float3 positionOS,
            float3 uv,
            float2 rootLocalXZ,
            out float3 rootWS)
        {
            rootWS = TransformObjectToWorld(float3(rootLocalXZ.x, 0.0, rootLocalXZ.y));
            float distScale = GrassDistanceScale(rootWS);

            // World-space per-blade height variation breaks up 1 m tile repetition.
            float bladeHash = GrassHash12(floor(rootWS.xz * 18.0 + 0.5));
            float heightScale = lerp(0.84, 1.16, bladeHash) * distScale;

            float3 localPos = positionOS;
            localPos.y *= heightScale;
            // Keep blade lean tucked toward its root as the blade shrinks out in the distance.
            localPos.xz = lerp(rootLocalXZ, localPos.xz, max(0.2, distScale));

            float3 positionWS = TransformObjectToWorld(localPos);

            float tip = saturate(uv.y);
            float bendFactor = tip * tip * clamp(_WindStrength, 0.0, 0.008) * distScale;
            if (bendFactor > 1e-5)
            {
                float t = _Time.y * _WindSpeed;
                float gust = sin(rootWS.x * _WindFreq + rootWS.z * (_WindFreq * 0.65) + t);
                float flutter = sin(rootWS.x * 1.85 - rootWS.z * 1.45 + t * 1.65 + uv.z * 6.2831853);
                float sway = gust * 0.72 + flutter * 0.28;
                positionWS.xz += float2(0.82, 0.57) * (sway * bendFactor);
                positionWS.y -= abs(sway) * bendFactor * 0.16;
            }
            return positionWS;
        }

        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            Cull Off
            ZWrite On

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex StationGrassVertex
            #pragma fragment StationGrassFragment

            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            #pragma multi_compile _ _CLUSTER_LIGHT_LOOP
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "StationSectionClip.hlsl"
            #include "StationOutdoorLightField.hlsl"
            #include "StationTrainBeamLight.hlsl"

            // Driven by `StationRenderRig` (same ambient + hemisphere rig as `StationFinish.shader`).
            half4 _StationAmbient;
            half4 _StationHemiSky;
            half4 _StationHemiGround;
            float4 _StationBackdropFog;
            float _StationBackdropDepthLimit;
            float4 _StationBackdropInner;

            half3 StationGrassAmbient(half3 normalWS)
            {
                half up = 0.5h * (normalWS.y + 1.0h);
                return _StationAmbient.rgb + lerp(_StationHemiGround.rgb, _StationHemiSky.rgb, up);
            }

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float3 uv : TEXCOORD0;
                float2 rootXZ : TEXCOORD1;
                half4 color : COLOR;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                half4 color : COLOR;
                half4 bladeUvFog : TEXCOORD2;
                half patch : TEXCOORD3;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings StationGrassVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);

                float3 rootWS;
                float3 positionWS = DisplaceGrassVertex(input.positionOS.xyz, input.uv, input.rootXZ, rootWS);

                // Low-frequency world-space organic turf patch variation (~5-14 m swells).
                float patchNoise = saturate(
                    0.5
                    + 0.28 * sin(rootWS.x * 0.37 + sin(rootWS.z * 0.29))
                    + 0.22 * cos(rootWS.z * 0.49 - rootWS.x * 0.23));

                output.positionWS = positionWS;
                output.positionCS = TransformWorldToHClip(positionWS);
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.color = input.color;
                output.bladeUvFog = half4(input.uv, ComputeFogFactor(output.positionCS.z));
                output.patch = patchNoise;
                return output;
            }

            half4 StationGrassFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                ClipStationSection(input.positionWS);

                half tip = input.bladeUvFog.y;
                half fogFactor = input.bladeUvFog.w;
                half flowerMask = saturate((input.color.a - 0.7h) * 4.0h);

                half3 albedo = input.color.rgb * _BaseColor.rgb;
                half3 patchTint = lerp(half3(0.79h, 0.90h, 0.91h), half3(1.18h, 1.12h, 0.89h), input.patch);
                albedo *= lerp(half3(1.0h, 1.0h, 1.0h), patchTint, _PatchStrength * (1.0h - flowerMask));

                // A narrow midrib and parallel fibres follow the geometry from root to tip.
                // Filter out the contrast when the blade is too small to resolve.
                float across = input.bladeUvFog.x;
                half fibreFade = (1.0h - flowerMask) * (1.0h - smoothstep(0.08, 0.32, fwidth(across)));
                half midrib = 1.0h - smoothstep(0.025h, 0.17h, abs(across - 0.5h));
                half fibres = cos(across * 25.1327 + input.bladeUvFog.z * 1.6h);
                albedo *= 1.0h + fibreFade * (0.16h * midrib + 0.05h * fibres - 0.06h);

                // Shade the lower part of each blade where it disappears into the turf.
                half rootAo = lerp(0.72h, 1.02h, saturate(tip * 1.5h));
                albedo *= lerp(rootAo, lerp(0.88h, 1.06h, tip), flowerMask);

                // Soft upward bias keeps the folds readable under the station's overhead lighting.
                half3 rawNormal = NormalizeNormalPerPixel(input.normalWS);
                half3 normalWS = normalize(lerp(rawNormal, half3(0.0h, 1.0h, 0.0h), 0.34h));
                half3 viewDirWS = GetWorldSpaceNormalizeViewDir(input.positionWS);

                Light mainLight = GetMainLight();
                half ndl = saturate(dot(normalWS, mainLight.direction) * 0.72h + 0.28h);
                half3 lit = albedo * (StationGrassAmbient(normalWS) + mainLight.color * ndl);

                // Warm backlit translucency through sunlit grass tips.
                half backGlow = pow(saturate(dot(viewDirWS, -mainLight.direction)), 3.0h) * tip * (1.0h - flowerMask * 0.4h);
                lit += albedo * mainLight.color * (backGlow * 0.28h);

                #if defined(_ADDITIONAL_LIGHTS)
                    InputData inputData = (InputData)0;
                    inputData.positionWS = input.positionWS;
                    inputData.normalWS = normalWS;
                    inputData.viewDirectionWS = viewDirWS;
                    inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(input.positionCS);
                    uint pixelLightCount = GetAdditionalLightsCount();
                    #if USE_CLUSTER_LIGHT_LOOP
                        [loop] for (uint dirIndex = 0; dirIndex < min(URP_FP_DIRECTIONAL_LIGHTS_COUNT, MAX_VISIBLE_LIGHTS); dirIndex++)
                        {
                            uint lightIndex = dirIndex;
                            CLUSTER_LIGHT_LOOP_SUBTRACTIVE_LIGHT_CHECK
                            Light addLight = GetAdditionalLight(lightIndex, input.positionWS, half4(1, 1, 1, 1));
                            half addNdl = saturate(dot(normalWS, addLight.direction) * 0.72h + 0.28h);
                            lit += albedo * addLight.color * (addLight.distanceAttenuation * addNdl);
                        }
                    #endif
                    LIGHT_LOOP_BEGIN(pixelLightCount)
                        Light addLight = GetAdditionalLight(lightIndex, input.positionWS, half4(1, 1, 1, 1));
                        half addNdl = saturate(dot(normalWS, addLight.direction) * 0.72h + 0.28h);
                        lit += albedo * addLight.color * (addLight.distanceAttenuation * addNdl);
                    LIGHT_LOOP_END
                #endif

                lit += albedo * SampleStationOutdoorLight(input.positionWS, normalWS);
                lit += StationTrainBeamLighting(input.positionWS, normalWS, viewDirWS, albedo, 0.12h, 0.0h, 0.0h);
                lit = MixFog(lit, fogFactor);
                if (_BackdropHaze > 0.5)
                {
                    float2 outDelta = max(0.0, max(_StationBackdropInner.xy - input.positionWS.xz, input.positionWS.xz - _StationBackdropInner.zw));
                    float outDist = length(outDelta);
                    float depthLimit = max(1.0, _StationBackdropDepthLimit > 0.5 ? _StationBackdropDepthLimit : 440.0);
                    float t = saturate(outDist / depthLimit);
                    float edgeEase = smoothstep(0.0, 18.0, outDist);
                    float backdropHaze = saturate((1.0 - exp(-outDist * 0.0085)) * lerp(0.55, 1.0, edgeEase));
                    backdropHaze = lerp(backdropHaze, 1.0, smoothstep(0.55, 0.96, t));
                    lit = lerp(lit, (half3)_StationBackdropFog.rgb, (half)backdropHaze);
                }
                return half4(lit, 1.0h);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }

            ZWrite On
            ColorMask R
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex GrassDepthVertex
            #pragma fragment GrassDepthFragment
            #pragma multi_compile_instancing

            #include "StationSectionClip.hlsl"
            #include "StationOutdoorLightField.hlsl"

            struct DepthAttributes
            {
                float4 positionOS : POSITION;
                float3 uv : TEXCOORD0;
                float2 rootXZ : TEXCOORD1;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct DepthVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            DepthVaryings GrassDepthVertex(DepthAttributes input)
            {
                DepthVaryings output = (DepthVaryings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);

                float3 rootWS;
                float3 positionWS = DisplaceGrassVertex(input.positionOS.xyz, input.uv, input.rootXZ, rootWS);
                output.positionWS = positionWS;
                output.positionCS = TransformWorldToHClip(positionWS);
                return output;
            }

            half GrassDepthFragment(DepthVaryings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                ClipStationSection(input.positionWS);
                return input.positionCS.z;
            }
            ENDHLSL
        }
    }
}
