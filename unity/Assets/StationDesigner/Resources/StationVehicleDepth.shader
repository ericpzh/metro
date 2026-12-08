Shader "Metro/Station Vehicle Depth"
{
    Properties
    {
        [HideInInspector] _BaseMap("Base Map", 2D) = "white" {}
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0,0,0,0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
    }

    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent-1" }
        Pass
        {
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite On
            ColorMask 0

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SectionDepthVertex
            #pragma fragment SectionDepthFragment
            #pragma multi_compile_instancing
            #include "StationSectionDepth.hlsl"
            ENDHLSL
        }
    }
}
