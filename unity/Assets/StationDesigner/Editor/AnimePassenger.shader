Shader "Hidden/Metro/AnimePassenger" {
    Properties {
        _Outline ("Outline", Float) = 0
        _Atlas ("Turnaround", 2D) = "white" {}
        _Painted ("Illustrated", Float) = 0
        _RareHair ("Distinct hair", Float) = 0
        _HairShadow ("Hair shadow", Color) = (0.412, 0.275, 0.118, 1)
        _HairMid ("Hair mid", Color) = (0.729, 0.541, 0.259, 1)
        _HairHighlight ("Hair highlight", Color) = (0.949, 0.843, 0.549, 1)
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Int) = 0
    }
    SubShader {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass {
            Cull [_Cull]
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float _Outline, _Painted, _RareHair;
            float4 _HairShadow, _HairMid, _HairHighlight;
            TEXTURE2D(_Atlas);
            SAMPLER(sampler_Atlas);
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            struct Vertex {
                float4 position:POSITION;
                float3 normal:NORMAL;
                float4 color:COLOR;
                float2 style:TEXCOORD1;
                float2 tex:TEXCOORD0;
            };
            struct Pixel {
                float4 position:SV_POSITION;
                float3 normal:TEXCOORD0;
                float4 color:COLOR;
                float2 style:TEXCOORD1;
                float2 ground:TEXCOORD2;
                float2 tex:TEXCOORD3;
            };
            Pixel vert(Vertex v) {
                Pixel o;
                float expand = (_Outline==1 && v.style.x<2.5) ? lerp(.00172,.00184,_Painted) : 0;
                if(_Painted>.5) expand*=1-saturate(v.style.y);
                o.position=TransformObjectToHClip(v.position.xyz+_Outline*expand*v.normal);
                o.normal=TransformObjectToWorldNormal(v.normal);
                o.color=v.color;
                o.style=v.style;
                o.tex=v.tex;
                if(_Outline>2.5) o.position=float4(v.position.xy*2,UNITY_RAW_FAR_CLIP_VALUE,1);
                o.ground=v.position.xy;
                return o;
            }
            float4 frag(Pixel i):SV_Target {
                float3 n=normalize(i.normal);
                float3 c=i.color.rgb;
                float h=i.style.y;
                if(_Painted>.5) {
                    float4 pigment=SAMPLE_TEXTURE2D(_Atlas,sampler_Atlas,i.tex);
                    c=pigment.rgb;
                    float hairMask=saturate(2*(1-pigment.a));
                    if (_RareHair > .001 && hairMask > .001) {
                        float pureHair=smoothstep(.85,.98,hairMask);
                        float rawBase=saturate((c.r-.044)/.111);
                        float baseTone=lerp(.18,rawBase,pureHair);
                        float glossBand=saturate((c.r-.165)/.110)*pureHair;
                        float3 dyed=lerp(_HairShadow.rgb,_HairMid.rgb,baseTone);
                        dyed=lerp(dyed,_HairHighlight.rgb,glossBand);
                        float3 inkScalp=float3(.064,.068,.102);
                        float3 blended=saturate(c+hairMask*(dyed-inkScalp));
                        c=lerp(c,lerp(blended,dyed,pureHair),_RareHair);
                    }
                    if(_Outline>.5) c=c*float3(.42,.31,.37)+float3(.053,.035,.068);
                    else {
                        float key=dot(n,normalize(float3(.46,.73,.56)));
                        c*=.95+.055*smoothstep(-.08,.11,key)+.03*smoothstep(.5,.95,key);
                    }
                } else if(_Outline>2.5) {
                    float2 uv=i.ground;
                    float y=saturate(uv.y+.5);
                    float light=exp(-4*dot(uv,uv));
                    c=lerp(float3(.12,.34,.49),float3(.52,.82,.88),smoothstep(.05,.84,y));
                    c+=float3(.22,.17,.12)*light;
                    c=lerp(c,float3(.10,.27,.42),smoothstep(.75,.98,y));
                    float2 grid=uv*float2(15,21);
                    float2 id=floor(grid);
                    float r=frac(sin(dot(id,float2(34,77)))*7441);
                    float2 p=frac(grid)-.18-.6*frac(r*float2(5,8));
                    c+=step(.74,r)*(.052*exp(-65*dot(p,p))+.24*exp(-1900*dot(p,p)));
                } else if(_Outline>1.5) {
                    float d=dot(i.ground,i.ground);
                    return float4(.068,.108,.18,.42*exp(-50*d)+.26*exp(-155*d));
                } else if(_Outline>.5) {
                    clip(2.5-i.style.x);
                    c=c*float3(.42,.32,.4)+float3(.055,.035,.069);
                    if(i.style.x==1) c=float3(.62,.364,.368);
                } else if(i.style.x<2.5) {
                    // Broad painted washes and one narrow cel edge. Keep the
                    // contours lighter on skin than on wool or dark hair.
                    float l=dot(n,normalize(float3(.52,.73,.65)));
                    float rim=dot(n,normalize(float3(-.89,.42,-.25)));
                    float edge=smoothstep(.04,.085,l);
                    float tone=.71+.18*edge+.11*smoothstep(-.63,.78,l);
                    if (i.style.x<.5) {
                        c=c*tone+float3(.035,.025,.064)*(1-edge);
                        c+=float3(.06,.048,.039)*smoothstep(.58,1,l);
                    } else if(i.style.x<1.5) {
                        float shade=1-smoothstep(-.38,.20,l);
                        c*=1-shade*float3(.09,.21,.19);
                        c*=1-float3(.052,.139,.121)*smoothstep(.538,.68,h)*(1-smoothstep(.68,.74,h));
                        c*=1-float3(.018,.063,.049)*exp(-pow(abs(h-.47)*19,2));
                        c*=1-float3(.018,.096,.084)*smoothstep(1.51,1.565,h);
                        c+=.022*smoothstep(.5,1,l);
                    } else {
                        c*=.79+.23*smoothstep(-.14,.14,l)+.10*l;
                        c+=float3(.036,.028,.066)*smoothstep(1.40,1.64,h);
                    }
                    c+=float3(.105,.113,.13)*smoothstep(.83,.99,rim);
                }
                return float4(SRGBToLinear(saturate(c)),1);
            }
            ENDHLSL
        }
    }
}
