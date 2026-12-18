Shader "Hidden/Metro/ContactStudy" {
    SubShader {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent" }
        Pass {
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            struct Output { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; };
            Output vert(float4 p:POSITION,float2 uv:TEXCOORD0) {
                Output o;
                o.pos=TransformObjectToHClip(p.xyz);
                o.uv=uv-.5;
                return o;
            }
            float4 frag(Output i):SV_Target {
                float d=dot(i.uv,i.uv);
                return float4(.055,.036,.03,.32*exp(-23*d)+.24*exp(-110*d));
            }
            ENDHLSL
        }
    }
}
