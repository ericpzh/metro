// Automatic station staff uniform shader for Unity 6 URP (`StationStaffView`).
//
// Mirrors `game/src/render/staffUniforms.ts` (`uniformInk`) using bind-pose
// positions stored in TEXCOORD1 (Three.js staff bind axes: x=forward, y=lateral,
// z=height) and palette region IDs stored in TEXCOORD2.x (0=skin, 1=top,
// 2=bottom, 3=trim, 4=zip) on the cloned single-submesh staff rig.
// Supports URP main+ambient lighting, cutaway section clipping, linear fog,
// and Ghost/Clear storey translucency.
Shader "Metro/Station Staff Uniform"
{
    Properties
    {
        [MainColor] _BaseColor("Base Color", Color) = (1,1,1,1)
        _StaffShirt("Staff Shirt", Color) = (0.835, 0.882, 0.922, 1)
        _StaffTrousers("Staff Trousers", Color) = (0.141, 0.180, 0.251, 1)
        _StaffAccent("Staff Accent", Color) = (0.137, 0.204, 0.278, 1)
        _StaffTrim("Staff Trim", Color) = (0.137, 0.204, 0.278, 1)
        _StaffHat("Staff Hat", Color) = (0.176, 0.173, 0.169, 1)
        _StaffStyle("Staff Style (cut, mark, extra, hat)", Vector) = (0,0,0,0)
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
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            Blend[_SrcBlend][_DstBlend]
            ZWrite[_ZWrite]
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex StaffVertex
            #pragma fragment StaffFragment
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "StationSectionClip.hlsl"
            #include "StationFixtureReflection.hlsl"
            #include "StationOutdoorLightField.hlsl"
            float _StationOutdoorNight;

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half4 _StaffShirt;
                half4 _StaffTrousers;
                half4 _StaffAccent;
                half4 _StaffTrim;
                half4 _StaffHat;
                float4 _StaffStyle;
                half _Surface;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 color : COLOR;
                float3 bindPos : TEXCOORD1;
                float2 regionInfo : TEXCOORD2;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                float3 bindPos : TEXCOORD2;
                half4 baseInk : TEXCOORD3;
                float region : TEXCOORD4;
                half fogFactor : TEXCOORD5;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            inline float StaffMod(float a, float b)
            {
                return a - b * floor(a / b);
            }

            inline bool StaffTie(float3 p)
            {
                return p.x > 0.015 && abs(p.y) < 0.022 && p.z > 1.08 && p.z < 1.48;
            }

            inline bool StaffMark(float kind, float3 p)
            {
                bool front = p.x > 0.015;
                float side = abs(p.y);
                int k = (int)(kind + 0.5);
                if (k == 1 || k == 14) return StaffTie(p);
                if (k == 2) return front && p.z > 1.27 && p.z < 1.45 && abs(p.y + (1.41 - p.z) * 0.48) < 0.052;
                if (k == 3) return p.z > 1.38 && p.z < 1.49 && side > 0.14;
                if (k == 4) return front && p.y > 0.09 && p.y < 0.16 && p.z > 1.28 && p.z < 1.32;
                if (k == 5) return p.y > 0.23 && p.z > 1.14 && p.z < 1.24;
                if (k == 15) return side > 0.23 && p.z > 1.14 && p.z < 1.22;
                if (k == 6) return side > 0.28 && p.z > 0.985 && p.z < 1.14 && StaffMod(p.z, 0.047) < 0.015;
                if (k == 7) return (p.z > 1.15 && p.z < 1.24) || (p.z > 1.29 && p.z < 1.46 && side > 0.11 && side < 0.16);
                if (k == 8) return (side < 0.195 && p.z > 1.005 && p.z < 1.042) ||
                    (p.z > 1.27 && p.z < 1.31 && side < 0.19) || (side > 0.25 && p.z > 1.105 && p.z < 1.13);
                if (k == 9) return (p.z > 1.34 && side < 0.145) || (side > 0.265 && p.z > 1.02 && p.z < 1.115);
                if (k == 10) return p.z > 1.29 && p.z < 1.35;
                if (k == 11) return (p.z > 1.31 && p.z < 1.336) || (front && side < 0.014 && p.z > 0.82 && p.z < 1.32);
                if (k == 12) return front && p.z > 1.13 && p.z < 1.47 &&
                    (abs(side - 0.34 * (p.z - 1.13)) < 0.015 || (side < 0.034 && p.z < 1.19));
                return false;
            }

            inline half3 StaffHeadInk(float3 p, half3 hair)
            {
                int hat = (int)(_StaffStyle.w + 0.5);
                if (hat == 3 && p.z > 1.55)
                    return _StaffHat.rgb * (p.z < 1.605 ? 0.76h : (abs(p.y) < 0.031 ? 1.12h : 1.0h));
                if (hat == 1 && p.z > 1.58)
                    return (p.z < 1.614 && p.x > 0.02) ? _StaffHat.rgb * 0.46h : _StaffHat.rgb * (p.z < 1.63 ? 0.73h : 1.0h);
                if (hat == 2 && p.z > 1.60)
                    return _StaffHat.rgb * (p.x > 0.085 && p.z < 1.635 ? 0.51h : 1.0h);
                if (hat == 4 && p.z > 1.585 && p.z < 1.632)
                    return _StaffHat.rgb;
                return hair;
            }

            inline half3 StaffJacketInk(float3 p, half3 shirt)
            {
                float side = abs(p.y);
                bool front = p.x > 0.015;
                int cut = (int)(_StaffStyle.x + 0.5);
                bool blazer = cut == 2;
                bool vest = cut == 1 || cut == 6;
                bool apron = cut == 4 || cut == 5;

                if (cut == 5 && StaffMod(p.z, 0.093) < 0.033) shirt = _StaffTrim.rgb;
                if (apron && front)
                {
                    float edge = 0.19 - 0.17 * max(p.z - 0.85, 0.0);
                    if ((p.z > 0.73 && p.z < 1.29 && side < edge) || (p.z > 1.26 && p.z < 1.42 && abs(side - 0.108) < 0.018))
                        return _StaffAccent.rgb;
                }
                if (vest && side < 0.205 && p.z > 0.73 && p.z < 1.40 && (!front || p.z < 1.14 + side * 1.7))
                    return _StaffAccent.rgb;
                if (cut == 7 && p.z > 1.17)
                    return _StaffAccent.rgb;
                if ((blazer || cut == 3) && front)
                {
                    if (p.z > 1.19 && p.z < 1.43 && abs(side - (p.z - 1.15) * 0.36) < 0.022)
                        return _StaffTrim.rgb;
                    float row = StaffMod(p.z - 0.885, 0.13);
                    float button = blazer ? side : abs(side - 0.067);
                    if (p.z > 0.89 && p.z < 1.21 && length(float2(button, row - 0.05)) < 0.018)
                        return _StaffAccent.rgb;
                }
                return shirt;
            }

            inline half3 UniformInk(half3 ink, float region, float3 p)
            {
                // Regions on soft-male-commuter-none: 0=skin, 1=top, 2=bottom, 3=trim(hair/collar), 4=zip
                bool trim = abs(region - 3.0) < 0.25;
                bool shirt = abs(region - 1.0) < 0.25 || trim || abs(region - 4.0) < 0.25;
                int cut = (int)(_StaffStyle.x + 0.5);
                int mark = (int)(_StaffStyle.y + 0.5);
                int extra = (int)(_StaffStyle.z + 0.5);

                if (p.z > 1.50) return StaffHeadInk(p, trim ? half3(0.026h, 0.025h, 0.024h) : ink);
                if (mark == 13 && abs(p.y) > 0.21 && p.z > 0.60 && p.z < 0.98) return _StaffAccent.rgb;
                if (shirt)
                {
                    if (StaffMark(_StaffStyle.z, p))
                    {
                        if (extra == 14 && StaffMod(p.z + p.y, 0.079) < 0.031) return _StaffAccent.rgb;
                        return _StaffTrim.rgb;
                    }
                    if (StaffMark(_StaffStyle.y, p))
                    {
                        if (mark == 14 && StaffMod(p.z + p.y, 0.079) < 0.031) return _StaffTrim.rgb;
                        if (cut == 6 && mark == 8) return _StaffTrim.rgb;
                        return _StaffAccent.rgb;
                    }
                    return StaffJacketInk(p, _StaffShirt.rgb);
                }
                if (abs(region - 2.0) < 0.25) return _StaffTrousers.rgb;
                return ink;
            }

            Varyings StaffVertex(Attributes input)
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
                output.bindPos = input.bindPos;
                output.baseInk = half4(input.color);
                output.region = input.regionInfo.x;
                output.fogFactor = ComputeFogFactor(positions.positionCS.z);
                return output;
            }

            half4 StaffFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);
                ClipStationSection(input.positionWS);

                half3 albedo = UniformInk(input.baseInk.rgb, input.region, input.bindPos);

                // Match Unity passenger URP PBR matte shading (roughness ~0.86) with soft fill.
                half3 normalWS = NormalizeNormalPerPixel(input.normalWS);
                Light mainLight = GetMainLight();
                half ndl = saturate(dot(normalWS, mainLight.direction));
                half3 sh = SampleSH(normalWS);
                half allowField = _Surface <= 0.5h ? 1.0h : 0.0h;
                half nightFactor = saturate((half)_StationOutdoorNight);
                half3 indoorRoom = IndoorFixtureNightLight(input.positionWS, normalWS, nightFactor, allowField);
                half3 outdoorLamp = allowField > 0.5h ? SampleStationOutdoorLight(input.positionWS, normalWS) : half3(0.0h, 0.0h, 0.0h);
                half3 lit = albedo * (sh + mainLight.color * ndl * 0.85h + indoorRoom + outdoorLamp);

                if (_Surface > 0.5h)
                {
                    lit = lerp(lit, half3(0.42h, 0.455h, 0.502h), 0.7h);
                }

                lit = MixFog(lit, input.fogFactor);
                half alpha = _Surface > 0.5h ? _BaseColor.a : 1.0h;
                return half4(lit, alpha);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }

            ZWrite On
            ZTest LEqual
            ColorMask 0
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex ShadowVertex
            #pragma fragment ShadowFragment
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            #include "StationSectionClip.hlsl"

            float3 _LightDirection;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            Varyings ShadowVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                float3 posWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.positionWS = posWS;
                output.positionCS = TransformWorldToHClip(ApplyShadowBias(posWS, normalWS, _LightDirection));
                #if UNITY_REVERSED_Z
                    output.positionCS.z = min(output.positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    output.positionCS.z = max(output.positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                return output;
            }

            half4 ShadowFragment(Varyings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                return 0;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }

            ZWrite On
            ColorMask R
            Cull Back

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
            };

            Varyings DepthVertex(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                return output;
            }

            half DepthFragment(Varyings input) : SV_Target
            {
                ClipStationSection(input.positionWS);
                return input.positionCS.z;
            }
            ENDHLSL
        }
    }
}
