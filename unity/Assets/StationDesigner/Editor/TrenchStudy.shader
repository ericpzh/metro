Shader "Hidden/Metro/TrenchStudy" {
    Properties { _Fabric("Fabric", Float) = 0
 _Color("Tint", Color) = (1,1,1,1) }
    SubShader {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass {
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float4 _Color;
            float _Fabric;
            struct Input { float4 vertex:POSITION; float3 normal:NORMAL; float4 color:COLOR; float3 rest:TEXCOORD0; };
            struct Output { float4 pos:SV_POSITION; float3 normal:TEXCOORD0; float shade:TEXCOORD1; float3 rest:TEXCOORD2; };
            Output vert(Input v) {
                Output o;
                o.pos=TransformObjectToHClip(v.vertex.xyz);
                o.normal=TransformObjectToWorldNormal(v.normal);
                o.shade=v.color.r; o.rest=v.rest;
                return o;
            }
            float hash(float2 p) {
                float3 q=frac(p.xyx*float3(.1031,.1030,.0973));
                q+=dot(q,q.yzx+33.33);
                return frac((q.x+q.y)*q.z);
            }
            float noise(float2 p) {
                float2 a=floor(p), b=smoothstep(0,1,frac(p));
                return lerp(lerp(hash(a),hash(a+float2(1,0)),b.x),
                    lerp(hash(a+float2(0,1)),hash(a+1),b.x),b.y);
            }
            float4 frag(Output i):SV_Target {
                float3 n=normalize(i.normal);
                if(n.z<0)n=-n;
                float key=saturate(dot(n,normalize(float3(.7,1,.65))));
                float rim=saturate(dot(n,normalize(float3(-.8,.45,-.25))));
                float2 uv=i.rest.xy+i.rest.z*float2(.61,.13);
                float grain=noise(uv*510);
                float denim=step(_Color.r,_Color.b);
                float wash=(noise(uv*float2(70,13))-.5)*.22+(noise(uv*37)-.5)*.14;
                float weave=(noise(uv*float2(300,75))-.5)*.16;
                float detail=1+_Fabric*((grain-.5)*.16+weave*.6+denim*(wash+weave));
                float3 light=.31+.87*key+.41*rim;
                return float4(_Color.rgb*light*i.shade*detail+.046*pow(rim,4),1);
            }
            ENDHLSL
        }
    }
}
