#include "Packages/com.unity.render-pipelines.universal/Shaders/LitInput.hlsl"
#include "StationSectionClip.hlsl"

struct SectionDepthAttributes
{
    float3 positionOS : POSITION;
    float3 normalOS : NORMAL;
    float2 uv : TEXCOORD0;
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct SectionDepthVaryings
{
    float4 positionCS : SV_POSITION;
    float3 positionWS : TEXCOORD0;
    half3 normalWS : TEXCOORD1;
    float2 uv : TEXCOORD2;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

SectionDepthVaryings SectionDepthVertex(SectionDepthAttributes input)
{
    SectionDepthVaryings output = (SectionDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(input);
    UNITY_TRANSFER_INSTANCE_ID(input, output);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
    output.positionWS = TransformObjectToWorld(input.positionOS);
    output.positionCS = TransformWorldToHClip(output.positionWS);
    output.normalWS = TransformObjectToWorldNormal(input.normalOS);
    output.uv = TRANSFORM_TEX(input.uv, _BaseMap);
    return output;
}

#if defined(STATION_SECTION_DEPTH_NORMALS)
half4 SectionDepthFragment(SectionDepthVaryings input, FRONT_FACE_TYPE facing : FRONT_FACE_SEMANTIC) : SV_Target
#else
half4 SectionDepthFragment(SectionDepthVaryings input) : SV_Target
#endif
{
    UNITY_SETUP_INSTANCE_ID(input);
    UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
    ClipStationSection(input.positionWS);
    #if defined(_ALPHATEST_ON)
        Alpha(SampleAlbedoAlpha(input.uv, TEXTURE2D_ARGS(_BaseMap, sampler_BaseMap)).a, _BaseColor, _Cutoff);
    #endif
    #if defined(STATION_SECTION_DEPTH_NORMALS)
        half3 n = NormalizeNormalPerPixel(input.normalWS);
        return half4(IS_FRONT_VFACE(facing, n, -n), 0);
    #else
        return input.positionCS.z;
    #endif
}
