Shader "Metro/Station City Blocks" {
    Properties {
        _DepthLimit("Depth Limit", Float) = 440
    }
    SubShader {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float4 _PanoramaLighting, _PanoramaFog, _StationBackdropInner;
            float _DepthLimit, _StationBackdropDepthLimit;
            struct Varyings {
                float4 positionCS : SV_POSITION;
                float3 shade : TEXCOORD0;
                float fogFactor : TEXCOORD1;
                float4 surface : TEXCOORD2;
            };
            Varyings Vert(float3 position : POSITION, float3 normal : NORMAL, float4 paint : COLOR) {
                Varyings o;
                float3 world = TransformObjectToWorld(position);
                o.positionCS = TransformWorldToHClip(world);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                float4 phase = _PanoramaLighting;
                o.surface = float4(world.xzy,paint.w);
                if (paint.w==5. && abs(normal.y)>.5) o.surface.w = 0;
                float sun = saturate(dot(TransformObjectToWorldNormal(normal),normalize(float3(phase.z,.92,-.56))));
                float3 direct = lerp(float3(1,1,1),float3(1.3,.78,.49),phase.y);
                float3 tint = float3(.014,.022,.04) + phase.x*(float3(.42,.48,.56)+sun*direct*.68);
                o.shade = paint.rgb*tint*(.65+.35*smoothstep(0.,14.,position.y));
                if (paint.w>0. && paint.w<3.5) o.shade += phase.w*(paint.w>2.5?float3(.125,.095,.065):paint.w>1.5?float3(.33,.34,.29):float3(.54,.32,.13));
                return o;
            }
            float HashCell(float3 p) {
                p = frac(p*.1031);
                p += dot(p,p.yzx+33.33);
                return frac((p.x+p.y)*p.z);
            }
            half4 Frag(Varyings i) : SV_Target {
                float2 outDelta = max(0.0, max(_StationBackdropInner.xy - i.surface.xy, i.surface.xy - _StationBackdropInner.zw));
                float outDist = length(outDelta);
                float3 color = i.shade;
                if (i.surface.w>9.5) {
                    float edgeBlend = smoothstep(0.0, 5.5, outDist);
                    float3 stationGround = lerp(float3(0.009, 0.013, 0.021), float3(0.165, 0.168, 0.184), _PanoramaLighting.x);
                    color *= lerp(1.0, .84+.32*HashCell(floor(i.surface.xyz*12.)), edgeBlend);
                    color = lerp(stationGround, color, edgeBlend);
                } else if (i.surface.w>8.5) {
                    color *= .48+.88*HashCell(floor(i.surface.xyz*17.))+.32*HashCell(floor(i.surface.xyz*4.));
                } else if (i.surface.w>7.5) {
                    color *= .65+.55*HashCell(floor(i.surface.xyz*38.))+.22*HashCell(floor(i.surface.xyz*3.));
                } else if (i.surface.w>6.5) {
                    color *= .74+.55*HashCell(floor(i.surface.xyz*1.2));
                } else if (i.surface.w>5.5) {
                    color *= .84+.32*HashCell(floor(i.surface.xyz*12.));
                } else if (i.surface.w>4.5) {
                    float2 uv = float2((i.surface.x+i.surface.y)/3.1,(i.surface.z-1.)/3.45);
                    float2 mask = 1.-smoothstep(float2(.34,.26),float2(.42,.34),abs(frac(uv)-.5));
                    float room = HashCell(float3(floor(uv),17.));
                    float3 glass = color*float3(.33,.46,.58)*(.65+.55*room);
                    if (room>.78) glass += _PanoramaLighting.w*float3(.39,.25,.12);
                    color = lerp(color,glass,mask.x*mask.y);
                } else if (i.surface.w>3.5) {
                    float leaf = HashCell(floor(i.surface.xyz*8.));
                    clip(leaf-.12);
                    color *= .58+.64*leaf+.36*HashCell(floor(i.surface.xyz*2.));
                }
                color = MixFog(color, i.fogFactor);
                float depthLimit = max(1.0, _DepthLimit > 0.5 ? _DepthLimit : (_StationBackdropDepthLimit > 0.5 ? _StationBackdropDepthLimit : 440.0));
                float t = saturate(outDist / depthLimit);
                float edgeEase = smoothstep(0.0, 18.0, outDist);
                float backdropHaze = saturate((1.0 - exp(-outDist * 0.0085)) * lerp(0.55, 1.0, edgeEase));
                backdropHaze = lerp(backdropHaze, 1.0, smoothstep(0.55, 0.96, t));
                color = lerp(color, _PanoramaFog.rgb, backdropHaze);
                #ifdef UNITY_COLORSPACE_GAMMA
                    color = LinearToSRGB(color);
                #endif
                return half4(color,1);
            }
            ENDHLSL
        }
    }
}
