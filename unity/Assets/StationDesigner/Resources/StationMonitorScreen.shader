// Security-monitor display shader for placed `monitor-wall` (3x4 CCTV wall) and
// `monitor-ceiling` (platform driver monitor) screens.
//
// Composites the captured CCTV RenderTexture atlas (`_BaseMap`) with a crisp static HUD
// overlay (`_HudMap`, carrying `CAM-XX · B2` badges, pane bezels, and standby tiles),
// applies subtle security-monitor scanlines/vignette/cool grade, and respects cutaway
// clipping, linear fog, and Ghost/Clear storey translucency.
Shader "Metro/Station Monitor Screen"
{
    Properties
    {
        [MainTexture] _BaseMap("Feed Atlas", 2D) = "black" {}
        _HudMap("HUD Overlay", 2D) = "black" {}
        [MainColor] _BaseColor("Base Color", Color) = (1,1,1,1)
        _GridDims("Grid Dims (cols, rows, tileW, tileH)", Vector) = (3,4,256,128)
        _TileMask("Populated Tile Mask (low12, _, _, _)", Vector) = (0,0,0,0)
        [Enum(UnityEngine.Rendering.CullMode)] _Cull("Cull", Float) = 2
        [Toggle(_ALPHATEST_ON)] _AlphaClip("Alpha Clip", Float) = 0
        _Cutoff("Alpha Cutoff", Range(0,1)) = 0.5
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
            Name "MonitorScreen"
            Tags { "LightMode" = "UniversalForward" }

            Blend[_SrcBlend][_DstBlend]
            ZWrite[_ZWrite]
            Cull[_Cull]

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex MonitorVertex
            #pragma fragment MonitorFragment
            #pragma multi_compile_fragment _ _ALPHATEST_ON
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "StationSectionClip.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                float4 _GridDims;
                float4 _TileMask;
                half _Cutoff;
                half _Surface;
            CBUFFER_END

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            TEXTURE2D(_HudMap);
            SAMPLER(sampler_HudMap);

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                half3 normalWS : TEXCOORD2;
                half fogFactor : TEXCOORD3;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings MonitorVertex(Attributes input)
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
                output.fogFactor = ComputeFogFactor(positions.positionCS.z);
                return output;
            }

            half4 MonitorFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);

                ClipStationSection(input.positionWS);

                float cols = max(1.0, _GridDims.x);
                float rows = max(1.0, _GridDims.y);
                float2 gridPos = input.uv * float2(cols, rows);
                float2 cellIdx = floor(clamp(gridPos, float2(0.0, 0.0), float2(cols - 0.001, rows - 0.001)));
                float2 tileUv = frac(gridPos);

                // Row 0 is the top row (v near 1.0), matching Three.js MonitorModel layout.
                uint slotIndex = (uint)((rows - 1.0 - cellIdx.y) * cols + cellIdx.x);
                uint maskBits = (uint)_TileMask.x;
                bool populated = ((maskBits >> slotIndex) & 1u) != 0u;

                half3 feedRgb;
                UNITY_BRANCH
                if (populated)
                {
                    half3 raw = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, input.uv).rgb;
                    half luma = dot(raw, half3(0.299h, 0.587h, 0.114h));
                    // Subtle cool security-monitor grade preserving line & signage colour.
                    half3 graded = lerp(raw, half3(luma, luma, luma), 0.16h) * half3(0.96h, 1.02h, 1.05h);

                    // Faint horizontal scanlines and soft per-pane vignette.
                    float linePhase = sin(tileUv.y * max(32.0, _GridDims.w) * 3.14159265);
                    half scan = lerp(0.95h, 1.0h, (half)(linePhase * 0.5 + 0.5));
                    float2 centered = tileUv * 2.0 - 1.0;
                    half vig = saturate(1.0h - 0.14h * (half)dot(centered, centered));
                    feedRgb = graded * scan * vig;
                }
                else
                {
                    // Clean dark standby grid for unassigned or not-yet-captured panes.
                    float2 gridLines = abs(frac(tileUv * float2(8.0, 4.0) + 0.5) - 0.5);
                    float lineMask = 1.0 - smoothstep(0.02, 0.05, min(gridLines.x, gridLines.y));
                    feedRgb = half3(0.028h, 0.045h, 0.062h) + half3(0.022h, 0.038h, 0.044h) * (half)lineMask;
                }

                // Alpha-composite crisp HUD labels, status dot, and bezels over the feed.
                half4 hud = SAMPLE_TEXTURE2D(_HudMap, sampler_HudMap, input.uv);
                half3 rgb = lerp(feedRgb, hud.rgb, hud.a);

                // Subtle oblique glass reflection sheen on the active opaque screen.
                UNITY_BRANCH
                if (_Surface <= 0.5h)
                {
                    half3 viewWS = GetWorldSpaceNormalizeViewDir(input.positionWS);
                    half ndv = saturate(abs(dot(NormalizeNormalPerPixel(input.normalWS), viewWS)));
                    half fresnel = pow(1.0h - ndv, 4.0h);
                    rgb += fresnel * 0.028h * half3(0.84h, 0.94h, 1.0h);
                }

                half4 color = half4(rgb, 1.0h) * _BaseColor;

                #if defined(_ALPHATEST_ON)
                    clip(color.a - _Cutoff);
                #endif

                color.rgb = MixFog(color.rgb, input.fogFactor);
                color.a = _Surface > 0.5h ? color.a : 1.0h;
                return color;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }

            ZWrite On
            ColorMask R
            Cull[_Cull]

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
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings DepthVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                VertexPositionInputs positions = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = positions.positionCS;
                output.positionWS = positions.positionWS;
                return output;
            }

            half DepthFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                ClipStationSection(input.positionWS);
                return input.positionCS.z;
            }
            ENDHLSL
        }
    }

    FallBack "Universal Render Pipeline/Unlit"
}
