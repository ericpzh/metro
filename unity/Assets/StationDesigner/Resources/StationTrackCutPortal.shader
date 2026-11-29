Shader "Metro/Station Track Cut Portal"
{
    Properties
    {
        [HideInInspector] _ZWrite("Depth Write", Float) = 0
        [HideInInspector] _ZTest("Depth Test", Float) = 4
        [HideInInspector] _StencilRef("Stencil Ref", Float) = 64
        [HideInInspector] _StencilComp("Stencil Comp", Float) = 8
        [HideInInspector] _StencilPass("Stencil Pass", Float) = 2
        [HideInInspector] _PushToFar("Push To Far", Float) = 0
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0,0,0,0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
    }

    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent" }

        Pass
        {
            Name "PortalCut"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ColorMask 0
            ZWrite [_ZWrite]
            ZTest [_ZTest]
            Stencil
            {
                Ref [_StencilRef]
                ReadMask 64
                WriteMask 64
                Comp [_StencilComp]
                Pass [_StencilPass]
                Fail Keep
                ZFail Keep
            }

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex PortalVertex
            #pragma fragment PortalFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "StationSectionClip.hlsl"

            float _PushToFar;

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
            };

            Varyings PortalVertex(Attributes input)
            {
                Varyings output;
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                float4 clip = TransformWorldToHClip(output.positionWS);
                if (_PushToFar > 0.5)
                {
                    #if defined(UNITY_REVERSED_Z)
                        clip.z = clip.w * 0.000001;
                    #else
                        clip.z = clip.w * 0.999999;
                    #endif
                }
                output.positionCS = clip;
                return output;
            }

            half4 PortalFragment(Varyings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                return 0;
            }
            ENDHLSL
        }
    }
}
