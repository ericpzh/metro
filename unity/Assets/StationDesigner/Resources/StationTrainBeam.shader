// Additive volumetric light beam cone shader for train headlights and taillights.
//
// Renders smooth, edge-feathered volumetric searchlight cones without requiring a
// camera depth texture (which standalone Windows desktop disables for performance),
// while supporting cutaway clipping (`_SectionPlane`), linear fog, and Ghost/Clear
// storey suppression (`_Surface > 0.5`).
Shader "Metro/Station Train Beam"
{
    Properties
    {
        [HDR] _BeamColor("Beam Color", Color) = (1,0.97,0.90,0.42)
        _BeamParams("Beam Params (edgeExp, axialFalloff, headOnBoost, unused)", Vector) = (1.65,2.4,0.85,0)
        [HideInInspector] _Surface("__surface", Float) = 0
        [HideInInspector] _Blend("__blend", Float) = 0
        [HideInInspector] _SrcBlend("__src", Float) = 1
        [HideInInspector] _DstBlend("__dst", Float) = 1
        [HideInInspector] _ZWrite("__zw", Float) = 0
        [HideInInspector] _SectionPlane("Section Plane", Vector) = (0,0,0,0)
        [HideInInspector] _SectionClip("Section Clip", Float) = 0
    }

    SubShader
    {
        Tags
        {
            "RenderType" = "Transparent"
            "RenderPipeline" = "UniversalPipeline"
            "Queue" = "Transparent+8"
            "IgnoreProjector" = "True"
        }
        LOD 100

        Pass
        {
            Name "TrainBeam"
            Tags { "LightMode" = "UniversalForward" }

            Blend One One
            ZWrite Off
            ZTest LEqual
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex TrainBeamVertex
            #pragma fragment TrainBeamFragment
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "StationSectionClip.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _BeamColor;
                float4 _BeamParams;
                half _Surface;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                half3 normalWS : TEXCOORD2;
                half3 beamDirWS : TEXCOORD3;
                half fogFactor : TEXCOORD4;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings TrainBeamVertex(Attributes input)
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
                output.beamDirWS = (half3)SafeNormalize(TransformObjectToWorldDir(float3(0.0, 0.0, 1.0)));
                output.uv = input.uv;
                output.fogFactor = ComputeFogFactor(positions.positionCS.z);
                return output;
            }

            half4 TrainBeamFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(input);

                ClipStationSection(input.positionWS);
                if (_Surface > 0.5h) return half4(0.0h, 0.0h, 0.0h, 0.0h);

                half u = saturate((half)input.uv.y);
                // Smooth axial ramp so light emerges naturally out of the lamp lens with no collar.
                half entry = smoothstep(0.0h, 0.14h, u);
                half tail = 1.0h - u;
                half axial = (tail * tail * tail) / (1.0h + u * (half)_BeamParams.y);

                half3 viewWS = GetWorldSpaceNormalizeViewDir(input.positionWS);
                half3 nrmWS = NormalizeNormalPerPixel(input.normalWS);
                half3 dirWS = SafeNormalize(input.beamDirWS);

                // View-angle-invariant Gaussian cross-section: project both view and cone normal
                // into the plane perpendicular to the beam axis so `crossNdv` is always 1.0 along
                // the visual beam centerline and 0.0 at its visual silhouette from any camera angle
                // (oblique, oncoming, or broadside), with C^2 zero-slope vanishing before the edge.
                half3 viewPerp = viewWS - dirWS * dot(viewWS, dirWS);
                half perpLen = length(viewPerp);
                half3 nrmPerp = nrmWS - dirWS * dot(nrmWS, dirWS);
                half nrmPerpLen = max(length(nrmPerp), 1e-4h);
                half crossNdv = perpLen > 1e-3h
                    ? saturate(dot(nrmPerp / nrmPerpLen, viewPerp / perpLen))
                    : 1.0h;

                half r2 = saturate(1.0h - crossNdv * crossNdv);
                half rim = smoothstep(0.0h, 0.56h, crossNdv);
                half edge = exp(-r2 * (half)_BeamParams.x) * (rim * rim);

                // Taper the volumetric cone smoothly when looking almost straight down the barrel
                // so the optical headlight flare takes over with zero geometric ring artifact.
                half barrelFade = smoothstep(0.08h, 0.28h, perpLen);

                half oncoming = saturate(dot(viewWS, -dirWS));
                half headOnBoost = 1.0h + (half)_BeamParams.z * (oncoming * oncoming);
                half camDist = (half)length(_WorldSpaceCameraPos - input.positionWS);
                half nearFade = smoothstep(0.45h, 2.2h, camDist);

                half intensity = _BeamColor.a * entry * axial * edge * barrelFade * headOnBoost * nearFade;
                half3 color = _BeamColor.rgb * intensity;
                color = MixFogColor(color, half3(0.0h, 0.0h, 0.0h), input.fogFactor);
                return half4(color, 0.0h);
            }
            ENDHLSL
        }
    }
}
