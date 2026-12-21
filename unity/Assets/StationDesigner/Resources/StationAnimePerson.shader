// Runtime URP shader for anime passengers and staff in Station Designer.
//
// Reads the painted anime atlas (_Atlas, authored in sRGB with alpha = 0.5
// marking hair pixels on both strands and scalp hairline), supports per-instance
// multi-colour hair recolouring via MaterialPropertyBlock (_RareHair +
// _HairShadow/_HairMid/_HairHighlight), optional modular bag tinting (_TintColor),
// subtle graphic cel shading integrated with station day/night/fixture lighting,
// cutaway section clipping, linear fog, and Ghost/Clear storey translucency.
Shader "Metro/Station Anime Person"
{
    Properties
    {
        [MainTexture] _Atlas("Atlas", 2D) = "white" {}
        [MainColor] _BaseColor("Base Color", Color) = (1,1,1,1)
        _TintColor("Tint Color", Color) = (1,1,1,1)
        _Tone("Tone", Float) = 1
        _RareHair("Dyed Hair", Float) = 0
        _HairShadow("Hair Shadow", Color) = (0.412, 0.275, 0.118, 1)
        _HairMid("Hair Mid", Color) = (0.729, 0.541, 0.259, 1)
        _HairHighlight("Hair Highlight", Color) = (0.949, 0.843, 0.549, 1)
        _OutlineWidth("Outline Width", Float) = 0.00175
        [HideInInspector] _Surface("__surface", Float) = 0
        [HideInInspector] _Blend("__blend", Float) = 0
        [HideInInspector] _SrcBlend("__src", Float) = 1
        [HideInInspector] _DstBlend("__dst", Float) = 0
        [HideInInspector] _ZWrite("__zw", Float) = 1
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0,0,0,0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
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

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            Blend[_SrcBlend][_DstBlend]
            ZWrite[_ZWrite]
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex AnimeVertex
            #pragma fragment AnimeFragment
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            #include "StationSectionClip.hlsl"
            #include "StationFixtureReflection.hlsl"
            #include "StationOutdoorLightField.hlsl"

            float _StationOutdoorNight;

            TEXTURE2D(_Atlas);
            SAMPLER(sampler_Atlas);

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half4 _TintColor;
                half _Tone;
                half _RareHair;
                half4 _HairShadow;
                half4 _HairMid;
                half4 _HairHighlight;
                half _OutlineWidth;
                half _Surface;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                float2 style : TEXCOORD1;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
                half fogFactor : TEXCOORD3;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            inline float3 ApplyAnimeHairDye(float4 pigment)
            {
                float3 c = pigment.rgb;
                float hairMask = saturate(2.0 * (1.0 - pigment.a));
                if (_RareHair > 0.001 && hairMask > 0.001)
                {
                    float pureHair = smoothstep(0.85, 0.98, hairMask);
                    float rawBase = saturate((c.r - 0.044) / 0.111);
                    float baseTone = lerp(0.18, rawBase, pureHair);
                    float glossBand = saturate((c.r - 0.165) / 0.110) * pureHair;
                    float3 dyed = lerp(_HairShadow.rgb, _HairMid.rgb, baseTone);
                    dyed = lerp(dyed, _HairHighlight.rgb, glossBand);
                    float3 inkScalp = float3(0.064, 0.068, 0.102);
                    float3 blended = saturate(c + hairMask * (dyed - inkScalp));
                    c = lerp(c, lerp(blended, dyed, pureHair), _RareHair);
                }
                return c;
            }

            Varyings AnimeVertex(Attributes input)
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
                output.uv = input.uv;
                output.fogFactor = ComputeFogFactor(positions.positionCS.z);
                return output;
            }

            half4 AnimeFragment(Varyings input, FRONT_FACE_TYPE facing : FRONT_FACE_SEMANTIC) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                ClipStationSection(input.positionWS);

                // Atlas textures are authored and stored in sRGB numeric values (linear import),
                // matching TurnaroundPassenger's painted ramp and Editor AnimePassenger.shader.
                float4 pigment = SAMPLE_TEXTURE2D(_Atlas, sampler_Atlas, input.uv);
                float3 srgb = ApplyAnimeHairDye(pigment);
                srgb *= _TintColor.rgb * _Tone;

                half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                normalWS = IS_FRONT_VFACE(facing, normalWS, -normalWS);
                Light mainLight = GetMainLight();
                float key = dot(normalWS, mainLight.direction);

                // Crisp two-step anime cel modulation on top of the painted atlas shading.
                float cel = 0.92 + 0.085 * smoothstep(-0.08, 0.12, key) + 0.035 * smoothstep(0.52, 0.94, key);
                half3 albedo = half3(SRGBToLinear(saturate(srgb * cel)));

                half3 sh = SampleSH(normalWS);
                half allowField = _Surface <= 0.5h ? 1.0h : 0.0h;
                half nightFactor = saturate((half)_StationOutdoorNight);
                half3 indoorRoom = IndoorFixtureNightLight(input.positionWS, normalWS, nightFactor, allowField);
                half3 outdoorLamp = allowField > 0.5h ? SampleStationOutdoorLight(input.positionWS, normalWS) : half3(0.0h, 0.0h, 0.0h);

                // Keep anime colours crisp, warm, and faithful in daylight while tracking dusk/night & station fixtures.
                half wrapKey = saturate((half)key * 0.5h + 0.5h);
                half3 directLight = mainLight.color * (0.58h + 0.42h * wrapKey);
                half3 ambientLight = max(sh, half3(0.28h, 0.28h, 0.30h) * (1.0h - nightFactor));
                half3 sceneLight = min(ambientLight + directLight, half3(1.18h, 1.18h, 1.18h)) + indoorRoom + outdoorLamp;
                half3 lit = albedo * max(sceneLight, half3(0.10h, 0.105h, 0.12h));

                if (_Surface > 0.5h)
                {
                    lit = lerp(lit, half3(0.42h, 0.455h, 0.502h), 0.7h);
                }

                lit = MixFog(lit, input.fogFactor);
                half alpha = _Surface > 0.5h ? _BaseColor.a : 1.0h;
                return half4(lit, alpha);
            }
            ENDHLSL
        }

        Pass
        {
            Name "AnimeOutline"
            Tags { "LightMode" = "SRPDefaultUnlit" }

            Blend[_SrcBlend][_DstBlend]
            ZWrite[_ZWrite]
            Cull Front

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex OutlineVertex
            #pragma fragment OutlineFragment
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            #include "StationSectionClip.hlsl"
            #include "StationFixtureReflection.hlsl"
            #include "StationOutdoorLightField.hlsl"

            float _StationOutdoorNight;

            TEXTURE2D(_Atlas);
            SAMPLER(sampler_Atlas);

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half4 _TintColor;
                half _Tone;
                half _RareHair;
                half4 _HairShadow;
                half4 _HairMid;
                half4 _HairHighlight;
                half _OutlineWidth;
                half _Surface;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                float2 style : TEXCOORD1;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
                half fogFactor : TEXCOORD3;
                half fade : TEXCOORD4;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings OutlineVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);

                float3 worldBase = TransformObjectToWorld(input.positionOS.xyz);
                float dist = distance(_WorldSpaceCameraPos, worldBase);
                // Fade graphic ink outlines cleanly at medium/far station zoom so crowds stay crisp.
                float distFade = 1.0 - smoothstep(14.0, 26.0, dist);
                float active = (_Surface <= 0.5 ? 1.0 : 0.0) * distFade;
                float expand = _OutlineWidth * (1.0 - saturate(input.style.y)) * active;

                float3 expandedOS = input.positionOS.xyz + normalize(input.normalOS) * expand;
                VertexPositionInputs positions = GetVertexPositionInputs(expandedOS);
                output.positionCS = positions.positionCS;
                output.positionWS = positions.positionWS;
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.uv = input.uv;
                output.fogFactor = ComputeFogFactor(positions.positionCS.z);
                output.fade = (half)active;
                return output;
            }

            half4 OutlineFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                if (input.fade <= 0.01h) discard;
                ClipStationSection(input.positionWS);

                float4 pigment = SAMPLE_TEXTURE2D(_Atlas, sampler_Atlas, input.uv);
                float3 c = pigment.rgb;
                float hairMask = saturate(2.0 * (1.0 - pigment.a));
                if (_RareHair > 0.001 && hairMask > 0.001)
                {
                    float pureHair = smoothstep(0.85, 0.98, hairMask);
                    float rawBase = saturate((c.r - 0.044) / 0.111);
                    float baseTone = lerp(0.18, rawBase, pureHair);
                    float3 dyed = lerp(_HairShadow.rgb, _HairMid.rgb, baseTone);
                    c = lerp(c, dyed, hairMask * _RareHair);
                }
                c *= _TintColor.rgb * _Tone;
                float3 inkSrgb = c * float3(0.42, 0.31, 0.37) + float3(0.053, 0.035, 0.068);
                half3 albedo = half3(SRGBToLinear(saturate(inkSrgb)));

                half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                Light mainLight = GetMainLight();
                half3 sh = SampleSH(normalWS);
                half nightFactor = saturate((half)_StationOutdoorNight);
                half3 indoorRoom = IndoorFixtureNightLight(input.positionWS, normalWS, nightFactor, 1.0h);
                half3 outdoorLamp = SampleStationOutdoorLight(input.positionWS, normalWS);
                half3 sceneLight = sh + mainLight.color * 0.65h + indoorRoom + outdoorLamp;
                half3 lit = albedo * max(sceneLight, half3(0.06h, 0.065h, 0.08h));
                lit = MixFog(lit, input.fogFactor);
                return half4(lit, 1.0h);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }

            ZWrite On
            ZTest LEqual
            ColorMask 0
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex ShadowVertex
            #pragma fragment ShadowFragment
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            #include "StationSectionClip.hlsl"

            float3 _LightDirection;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            Varyings ShadowVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                float3 posWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.positionWS = posWS;
                output.positionCS = TransformWorldToHClip(ApplyShadowBias(posWS, normalWS, _LightDirection));
                #if UNITY_REVERSED_Z
                    output.positionCS.z = min(output.positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    output.positionCS.z = max(output.positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                return output;
            }

            half4 ShadowFragment(Varyings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                return 0;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }

            ZWrite On
            ColorMask R
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex DepthVertex
            #pragma fragment DepthFragment
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "StationSectionClip.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            Varyings DepthVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                return output;
            }

            half DepthFragment(Varyings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                return 0;
            }
            ENDHLSL
        }
    }
}
