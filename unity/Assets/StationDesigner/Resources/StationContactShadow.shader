Shader "Metro/Station Contact Shadow"
{
    Properties
    {
        [MainTexture] _BaseMap("Base Map", 2D) = "white" {}
        [MainColor] _BaseColor("Base Color", Color) = (0.02, 0.03, 0.05, 0.94)
        // x: min indoor shadow scale in unlit underground areas
        // y: min outdoor shadow scale when directional sunlight is dim
        // z: 0 = contact AO pass, 1 = directional cast shadow pass
        // w: distance-fog attenuation weight (0..1)
        _LightResponse("Light Response", Vector) = (0.42, 0.52, 0, 1)
        [HideInInspector] _Surface("Surface", Float) = 1
        [HideInInspector] _Cull("Cull", Float) = 2
        [HideInInspector] _SrcBlend("Source Blend", Float) = 5
        [HideInInspector] _DstBlend("Destination Blend", Float) = 10
        [HideInInspector] _ZWrite("Depth Write", Float) = 0
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0, 0, 0, 0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
    }

    SubShader
    {
        Tags
        {
            "RenderPipeline" = "UniversalPipeline"
            "RenderType" = "Transparent"
            "Queue" = "Transparent+2"
        }

        Pass
        {
            Name "ContactShadow"
            Tags { "LightMode" = "UniversalForward" }
            Cull [_Cull]
            Blend [_SrcBlend] [_DstBlend]
            ZWrite [_ZWrite]

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex ContactShadowVertex
            #pragma fragment ContactShadowFragment
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "StationSectionClip.hlsl"
            #include "StationFixtureReflection.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                float4 _LightResponse;
            CBUFFER_END

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            struct ContactShadowAttributes
            {
                float3 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct ContactShadowVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float2 uv : TEXCOORD1;
                half fogFactor : TEXCOORD2;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            ContactShadowVaryings ContactShadowVertex(ContactShadowAttributes input)
            {
                ContactShadowVaryings output = (ContactShadowVaryings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionWS = TransformObjectToWorld(input.positionOS);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                output.uv = TRANSFORM_TEX(input.uv, _BaseMap);
                output.fogFactor = ComputeFogFactor(output.positionCS.z);
                return output;
            }

            half4 ContactShadowFragment(ContactShadowVaryings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                ClipStationSection(input.positionWS);

                half mask = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, input.uv).a;
                half alpha = mask * _BaseColor.a;

                half minIndoor = (half)_LightResponse.x;
                half minOutdoor = (half)_LightResponse.y;
                half isCast = (half)_LightResponse.z;

                half sunLuma = saturate(dot(_MainLightColor.rgb, half3(0.2126h, 0.7152h, 0.0722h)) / 0.42h);

                half lightScale = 1.0h;
                UNITY_BRANCH
                if (_StationAllFixtureParams.w > 0.5)
                {
                    half indoorLight = saturate(SampleAllStoreyIndoorLight(input.positionWS, float3(0.0, 1.0, 0.0)) * 1.15h);
                    if (IsUndergroundFixturePoint(input.positionWS, float3(0.0, 1.0, 0.0)))
                    {
                        half curve = isCast > 0.5h ? (indoorLight * indoorLight) : indoorLight;
                        lightScale = lerp(minIndoor, 1.0h, curve);
                    }
                    else
                    {
                        half outdoorLight = max(sunLuma, indoorLight);
                        lightScale = lerp(minOutdoor, 1.0h, outdoorLight);
                    }
                }
                else
                {
                    half3 field = FixtureLightField(input.positionWS.xz);
                    half indoorLight = saturate(field.r + field.b * 0.35h);
                    if (_StationFixtureBand.w >= 0.5 &&
                        IsUndergroundFixturePoint(input.positionWS, float3(0.0, 1.0, 0.0)) &&
                        InFixtureBand(input.positionWS, float3(0.0, 1.0, 0.0)))
                    {
                        half trenchDim = lerp(1.0h, 0.65h, field.g * (1.0h - indoorLight));
                        half curve = isCast > 0.5h ? (indoorLight * indoorLight) : indoorLight;
                        lightScale = lerp(minIndoor, 1.0h, curve) * trenchDim;
                    }
                    else
                    {
                        half outdoorLight = max(sunLuma, indoorLight);
                        lightScale = lerp(minOutdoor, 1.0h, outdoorLight);
                    }
                }

                half fogVis = MixFogColor(half3(1.0h, 1.0h, 1.0h), half3(0.0h, 0.0h, 0.0h), input.fogFactor).r;
                half fogScale = lerp(1.0h, saturate(fogVis), (half)_LightResponse.w);

                alpha *= lightScale * fogScale;
                return half4(_BaseColor.rgb, saturate(alpha));
            }
            ENDHLSL
        }
    }
}
