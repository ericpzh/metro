// Blit shader for offline Unity demo-video capture: resolves MSAA 3D RenderTexture
// and optionally alpha-composites the straight-alpha sRGB WebView2 React UI texture
// (top-down SharedFrameBuffer scanlines, Y-flipped) into an sRGB output RenderTexture.
Shader "Hidden/Metro/VideoUiComposite"
{
    Properties
    {
        _MainTex("Scene", 2D) = "black" {}
        _UiTex("UI Overlay", 2D) = "black" {}
        _CompositeUi("Composite UI", Float) = 0
    }

    SubShader
    {
        Tags
        {
            "RenderType" = "Opaque"
            "RenderPipeline" = "UniversalPipeline"
        }

        ZTest Always
        ZWrite Off
        Cull Off

        Pass
        {
            Name "VideoUiComposite"

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);
            TEXTURE2D(_UiTex);
            SAMPLER(sampler_UiTex);
            float _CompositeUi;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
            };

            Varyings Vert(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.uv = input.uv;
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                half4 scene = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uv);
                if (_CompositeUi > 0.5h)
                {
                    // SharedFrameBuffer writes top-down scanlines; flip Y to align with scene UV.
                    float2 uiUv = float2(input.uv.x, 1.0 - input.uv.y);
                    half4 ui = SAMPLE_TEXTURE2D(_UiTex, sampler_UiTex, uiUv);
                    half3 rgb = lerp(scene.rgb, ui.rgb, ui.a);
                    return half4(rgb, 1.0h);
                }
                return half4(scene.rgb, 1.0h);
            }
            ENDHLSL
        }
    }
}
