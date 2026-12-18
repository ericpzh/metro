// Hide UI cloud sky and distant panorama. Keep the panorama grade in sync with
// game/src/render/scene/systems/SkyPanorama.ts.
// Loaded from `Resources/StationSky` so WebGL and Standalone shader stripping
// never drop the background pass.
Shader "Metro/Station Sky"
{
    Properties
    {
        [NoScaleOffset] _SkyMap("Sky Cubemap", Cube) = "" {}
        _Intensity("Intensity", Range(0.0, 2.0)) = 1.0
        _HasPanorama("Panorama Enabled", Float) = 0
    }

    SubShader
    {
        Tags
        {
            "Queue" = "Background"
            "RenderType" = "Background"
            "RenderPipeline" = "UniversalPipeline"
            "PreviewType" = "Skybox"
        }

        Pass
        {
            Name "StationSky"
            Cull Off
            ZWrite Off
            ZTest LEqual

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SkyVertex
            #pragma fragment SkyFragment

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float _Intensity;
                float _HasPanorama;
                float4 _PanoramaLighting;
                float4 _PanoramaFog;
                float4 _Strip;
                float4 _PanoramaOrthoForward;
                float4 _PanoramaOrthoRight;
                float4 _PanoramaOrthoUp;
                float _ExtendGround;
                float4 _GroundWindow;
            CBUFFER_END

            TEXTURECUBE(_SkyMap);
            SAMPLER(sampler_SkyMap);
            struct Attributes
            {
                float4 positionOS : POSITION;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 directionWS : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings SkyVertex(Attributes input)
            {
                Varyings output;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.directionWS = input.positionOS.xyz;
                return output;
            }

            half3 DistantPanorama(float3 directionWS, float3 originOffsetWS)
            {
                // Convert Unity Y-up to the shared document axes without moving the sky as the camera pans.
                float3 dir = normalize(directionWS.xzy);
                // The distant vertical plane keeps the 0 m line straight in wide views.
                float depth = max(0.00001, dot(normalize(directionWS), _PanoramaOrthoForward.xyz));
                float eyeHeight = _PanoramaOrthoForward.w > 0.5 ? _PanoramaOrthoRight.w : _WorldSpaceCameraPos.y;
                // Grade cells occupy Y = 0 through 1, with the walkable surface at Y = 1.
                float heightAboveGrade = eyeHeight + originOffsetWS.y - 1.0;
                float rise = heightAboveGrade + dir.z * _Strip.w / depth;
                if (rise <= 0.0)
                {
                    if (_ExtendGround > 0.5 && (heightAboveGrade > 0.0 || (_PanoramaOrthoForward.w > 0.5 && eyeHeight > 1.0)) && dir.z < -0.00001)
                    {
                        float rayDistance = heightAboveGrade / -dir.z;
                        float2 intersection = _WorldSpaceCameraPos.xz + originOffsetWS.xz + dir.xy * rayDistance;
                        if (any(intersection < _GroundWindow.xy) || any(intersection >= _GroundWindow.zw))
                        {
                            float3 ground = lerp(float3(0.009, 0.013, 0.021), float3(0.19, 0.20, 0.22), _PanoramaLighting.x);
                            float fog = smoothstep(120.0, _Strip.w, rayDistance * depth);
                            return lerp(ground, _PanoramaFog.rgb, fog);
                        }
                    }
                    return _PanoramaFog.rgb;
                }
                float elevation = atan2(rise, _Strip.w);
                float sunFacing = smoothstep(-0.60, 0.95, dir.x * _PanoramaLighting.z);
                float warmLight = _PanoramaLighting.y * (0.40 + 0.60 * sunFacing);
                float towardHorizon = 1.0 - smoothstep(0.03, 0.55, max(0.0, elevation));
                float3 air = _PanoramaFog.rgb * (1.0 + 0.46 * smoothstep(0.0, 0.16, elevation));
                float3 sky = SAMPLE_TEXTURECUBE(_SkyMap, sampler_SkyMap, directionWS).rgb * lerp(0.015, 1.0, _PanoramaLighting.x);
                sky += float3(0.34, 0.115, 0.035) * warmLight * towardHorizon;
                sky = lerp(air, sky, smoothstep(0.0, 0.48, elevation));

                return sky;
            }

            half4 SkyFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                if (_HasPanorama > 0.5)
                {
                    if (_PanoramaOrthoForward.w > 0.5)
                    {
                        // Parallel rays begin at separate points on the orthographic view plane.
                        float2 viewport = saturate(input.positionCS.xy / _ScaledScreenParams.xy) - 0.5;
                        #if UNITY_UV_STARTS_AT_TOP
                            viewport.y = -viewport.y;
                        #endif
                        float3 originOffset = _PanoramaOrthoRight.xyz * viewport.x + _PanoramaOrthoUp.xyz * viewport.y;
                        return half4(DistantPanorama(_PanoramaOrthoForward.xyz, originOffset), 1.0h);
                    }
                    return half4(DistantPanorama(input.directionWS, float3(0.0, 0.0, 0.0)), 1.0h);
                }
                half3 sky = SAMPLE_TEXTURECUBE(_SkyMap, sampler_SkyMap, input.directionWS).rgb;
                return half4(sky * (half)_Intensity, 1.0h);
            }
            ENDHLSL
        }
    }

    Fallback Off
}
