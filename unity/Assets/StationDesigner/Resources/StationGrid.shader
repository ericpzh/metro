// Procedural analytically anti-aliased editing grid (1 m minor + 5 m major).
// Matches `GridSystem` (`game/src/render/scene/systems/GridSystem.ts`):
// `#2a3444` at 0.8 minor / 0.85 major alpha, box-filtered with per-axis
// Nyquist and grazing-angle fade so distant foreshortened lines never beat
// into concentric moire waves.
Shader "Metro/Station Grid"
{
    Properties
    {
        [MainColor] _BaseColor("Color", Color) = (0.1647059, 0.2039216, 0.2666667, 0.8)
        _MajorAlpha("Major Alpha", Range(0, 1)) = 0.85
        _MajorStep("Major Step", Float) = 5.0
        _Axis("Build Axis", Vector) = (1, 0, 0, 0)
    }

    SubShader
    {
        Tags
        {
            "RenderType" = "Transparent"
            "RenderPipeline" = "UniversalPipeline"
            "Queue" = "Transparent"
            "IgnoreProjector" = "True"
        }
        LOD 100

        Pass
        {
            Name "StationGrid"
            Tags { "LightMode" = "UniversalForward" }

            Blend SrcAlpha OneMinusSrcAlpha
            ZTest LEqual
            ZWrite Off
            Cull Off
            Offset -1, -1

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex GridVertex
            #pragma fragment GridFragment

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                float _MajorAlpha;
                float _MajorStep;
                float4 _Axis;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            // Exact analytic box-filter integral of a 1-period pulse of width w
            // centered on integers. Shifting by frac(p) keeps float precision
            // intact at large world coordinates.
            float2 GridBoxFilter(float2 p, float2 filterW, float2 w)
            {
                float2 fw = max(filterW, float2(1e-5, 1e-5));
                float2 baseCoord = frac(p) + 0.5 * w;
                float2 a = baseCoord + 0.5 * fw;
                float2 b = baseCoord - 0.5 * fw;
                float2 Fa = w * floor(a) + min(frac(a), w);
                float2 Fb = w * floor(b) + min(frac(b), w);
                return saturate((Fa - Fb) / fw);
            }

            float GridLayer(float2 p, float2 deriv, float targetPx, float worldCap)
            {
                float2 fw = max(deriv, float2(1e-5, 1e-5));
                float2 w = min(float2(worldCap, worldCap), fw * targetPx);
                float2 cov = GridBoxFilter(p, fw * 1.25, w);
                // Fade each axis smoothly to 0 before the 2 px Nyquist limit
                // (deriv = 0.5) so distant foreshortened lines never alias.
                float2 fade = 1.0 - smoothstep(float2(0.10, 0.10), float2(0.34, 0.34), fw);
                cov *= fade;
                return max(cov.x, cov.y);
            }

            Varyings GridVertex(Attributes input)
            {
                Varyings output;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                return output;
            }

            half4 GridFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);

                float2 raw = input.positionWS.xz;
                float2 p = float2(_Axis.x * raw.x + _Axis.y * raw.y, -_Axis.y * raw.x + _Axis.x * raw.y);
                float2 ddxP = ddx(p);
                float2 ddyP = ddy(p);
                float2 deriv1 = float2(
                    length(float2(ddxP.x, ddyP.x)),
                    length(float2(ddxP.y, ddyP.y)));

                float minorCov = GridLayer(p, deriv1, 1.25, 0.032);
                float majorStep = max(1.0, _MajorStep);
                float majorCov = GridLayer(p / majorStep, deriv1 / majorStep, 1.50, 0.042);

                float viewDirUp = unity_OrthoParams.w > 0.5
                    ? UNITY_MATRIX_V[2].y
                    : GetWorldSpaceNormalizeViewDir(input.positionWS).y;
                float grazing = smoothstep(0.03, 0.16, abs(viewDirUp));

                float alpha = max(minorCov * _BaseColor.a, majorCov * _MajorAlpha) * grazing;
                clip(alpha - 0.002);

                return half4(_BaseColor.rgb, (half)alpha);
            }
            ENDHLSL
        }
    }
}
