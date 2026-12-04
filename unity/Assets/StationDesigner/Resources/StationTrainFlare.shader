// Camera-facing additive lens flare & optical bloom billboard for train cab lamps.
//
// Provides blazing headlight glare and intense crimson taillight bloom directly over
// each cab lamp cluster without enabling global URP Bloom, gated to the lamp's outward
// hemisphere and respecting cutaway clipping, linear fog, and Ghost/Clear translucency.
Shader "Metro/Station Train Flare"
{
    Properties
    {
        [HDR] _FlareColor("Flare Color", Color) = (1,0.97,0.90,1.0)
        _FlareParams("Flare Params (coreSharpness, streakSharpness, streakStrength, cameraOffset)", Vector) = (22.0,15.0,0.34,0.06)
        [HideInInspector] _Surface("__surface", Float) = 0
        [HideInInspector] _Blend("__blend", Float) = 0
        [HideInInspector] _SrcBlend("__src", Float) = 1
        [HideInInspector] _DstBlend("__dst", Float) = 1
        [HideInInspector] _ZWrite("__zw", Float) = 0
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0,0,0,0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
    }

    SubShader
    {
        Tags
        {
            "RenderType" = "Transparent"
            "RenderPipeline" = "UniversalPipeline"
            "Queue" = "Transparent+12"
            "IgnoreProjector" = "True"
        }
        LOD 100

        Pass
        {
            Name "TrainFlare"
            Tags { "LightMode" = "UniversalForward" }

            Blend One One
            ZWrite Off
            ZTest LEqual
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex TrainFlareVertex
            #pragma fragment TrainFlareFragment
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "StationSectionClip.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _FlareColor;
                float4 _FlareParams;
                half _Surface;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                half facing : TEXCOORD2;
                half fogFactor : TEXCOORD3;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings TrainFlareVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);

                float3 centerWS = TransformObjectToWorld(float3(0.0, 0.0, 0.0));
                float3 lampDirWS = SafeNormalize(TransformObjectToWorldDir(float3(0.0, 0.0, 1.0)));
                float3 viewDirWS = GetWorldSpaceNormalizeViewDir(centerWS);

                // Extract world XY billboard extents from the transform columns.
                float scaleX = length(float3(UNITY_MATRIX_M[0][0], UNITY_MATRIX_M[1][0], UNITY_MATRIX_M[2][0]));
                float scaleY = length(float3(UNITY_MATRIX_M[0][1], UNITY_MATRIX_M[1][1], UNITY_MATRIX_M[2][1]));

                float3 camRight = UNITY_MATRIX_V[0].xyz;
                float3 camUp = UNITY_MATRIX_V[1].xyz;

                // Push subtly forward along the lamp normal and toward the viewer so the flare
                // clears curved cab housings cleanly without clipping.
                float3 anchorWS = centerWS + lampDirWS * 0.035 + viewDirWS * _FlareParams.w;
                float3 posWS = anchorWS + camRight * (input.positionOS.x * scaleX) + camUp * (input.positionOS.y * scaleY);

                // Gate glare to the lamp's outward hemisphere, ramping brighter head-on.
                half ndv = (half)dot(viewDirWS, lampDirWS);
                half hemi = smoothstep(-0.12h, 0.35h, ndv);
                half boost = 0.65h + 0.55h * saturate(ndv) * saturate(ndv);

                output.positionWS = posWS;
                output.positionCS = TransformWorldToHClip(posWS);
                output.uv = input.uv;
                output.facing = hemi * boost;
                output.fogFactor = ComputeFogFactor(output.positionCS.z);
                return output;
            }

            half4 TrainFlareFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);

                ClipStationSection(input.positionWS);
                if (_Surface > 0.5h || input.facing <= 0.001h) return half4(0.0h, 0.0h, 0.0h, 0.0h);

                half2 p = (half2)input.uv * 2.0h - 1.0h;
                half r2 = dot(p, p);
                if (r2 >= 1.0h) return half4(0.0h, 0.0h, 0.0h, 0.0h);

                half edgeMask = smoothstep(1.0h, 0.14h, r2);
                half core = exp(-r2 * (half)_FlareParams.x);
                half halo = exp(-r2 * 4.8h) * 0.56h + exp(-r2 * 1.65h) * 0.22h;
                half streak = exp(-abs(p.y) * (half)_FlareParams.y - abs(p.x) * 2.1h) * (half)_FlareParams.z;

                // Intense center saturates slightly toward warm white even on crimson taillights.
                half3 tint = lerp(_FlareColor.rgb, half3(1.0h, 0.985h, 0.95h), saturate(core * 0.78h));
                half3 color = tint * ((core * 1.55h + halo + streak) * edgeMask * input.facing * _FlareColor.a);
                color = MixFogColor(color, half3(0.0h, 0.0h, 0.0h), input.fogFactor);
                return half4(color, 0.0h);
            }
            ENDHLSL
        }
    }
}
