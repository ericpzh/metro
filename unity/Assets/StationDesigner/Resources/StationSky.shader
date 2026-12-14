// Hide UI cloud sky and distant panorama. Keep the panorama grade in sync with
// game/src/render/scene/systems/SkyPanorama.ts.
// Loaded from `Resources/StationSky` so WebGL and Standalone shader stripping
// never drop the background pass.
Shader "Metro/Station Sky"
{
    Properties
    {
        [NoScaleOffset] _SkyMap("Sky Cubemap", Cube) = "" {}
        [NoScaleOffset] _Panorama("Distant Panorama", 2D) = "black" {}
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
                float _PanoramaCity;
                float4 _PanoramaLighting;
                float4 _PanoramaFog;
            CBUFFER_END

            TEXTURECUBE(_SkyMap);
            SAMPLER(sampler_SkyMap);
            TEXTURE2D(_Panorama);
            SAMPLER(sampler_Panorama);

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

            float Luma(float3 color)
            {
                return dot(color, float3(0.2126, 0.7152, 0.0722));
            }

            float NoiseCell(float2 cell)
            {
                float3 p = frac(float3(cell.x, cell.y, cell.x) * 0.1031);
                p += dot(p, p.yzx + 33.33);
                return frac((p.x + p.y) * p.z);
            }

            half3 DistantPanorama(float3 directionWS)
            {
                // Convert Unity Y-up to the shared document axes without moving the sky as the camera pans.
                float3 dir = normalize(directionWS.xzy);
                float elevation = asin(clamp(dir.z, -1.0, 1.0));
                float2 uv = float2(atan2(dir.y, dir.x) * 0.15915494 + 0.5, 0.5 + elevation * 0.60058469);
                float3 art = SAMPLE_TEXTURE2D(_Panorama, sampler_Panorama, uv).rgb;
                float blend = 0.5 * (1.0 - smoothstep(0.0, 0.012, min(uv.x, 1.0 - uv.x)));
                float3 oppositeEdge = SAMPLE_TEXTURE2D(_Panorama, sampler_Panorama, float2(1.0 - uv.x, uv.y)).rgb;
                art = lerp(art, oppositeEdge, blend);
                art = lerp(art, float3(0.19, 0.38, 0.67), smoothstep(0.49, 0.82, elevation));

                float groundFade = smoothstep(-0.23, -0.119, elevation);
                float sunFacing = smoothstep(-0.60, 0.95, dir.x * _PanoramaLighting.z);
                float warmLight = _PanoramaLighting.y * (0.40 + 0.60 * sunFacing);
                float atmosphere = smoothstep(-0.02, 0.14, elevation);
                float towardHorizon = 1.0 - smoothstep(0.03, 0.55, max(0.0, elevation));
                float night = 1.0 - _PanoramaLighting.x;
                float3 color = art * lerp(float3(0.026, 0.047, 0.084), float3(1.0, 1.0, 1.0), _PanoramaLighting.x);
                color *= lerp(float3(1.0, 1.0, 1.0), float3(1.36, 0.94, 0.66), warmLight * (0.45 + 0.55 * smoothstep(0.10, 0.45, Luma(art))));
                color += float3(0.34, 0.115, 0.035) * warmLight * towardHorizon * lerp(0.09, 0.61, atmosphere);
                color += float3(0.006, 0.012, 0.028) * night * atmosphere;

                if (_PanoramaCity > 0.5 && _PanoramaLighting.w > 0.001)
                {
                    // Match the angular window grid and occupancy in SkyPanorama.ts.
                    const float2 windowUnit = 1.0 / float2(1774.0, 887.0);
                    float3 neighbor = SAMPLE_TEXTURE2D(_Panorama, sampler_Panorama, uv + windowUnit * float2(2.0, 1.5)).rgb;
                    float detail = smoothstep(0.022, 0.13, Luma(neighbor) - Luma(art));
                    float2 cell = uv / (windowUnit * float2(3.0, 2.0));
                    float2 edge = abs(frac(cell) - 0.5);
                    float windowShape = (1.0 - smoothstep(0.26, 0.49, edge.x)) * (1.0 - smoothstep(0.19, 0.49, edge.y));
                    float shopBand = step(1.5, _PanoramaCity) * (1.0 - smoothstep(0.012, 0.036, abs(elevation + 0.132)));
                    float occupied = smoothstep(0.80 - 0.18 * shopBand, 0.95, NoiseCell(floor(cell)));
                    float belowSky = 1.0 - smoothstep(0.20, 0.43, art.b - art.r);
                    float buildings = smoothstep(-0.17, -0.042, elevation) * (1.0 - smoothstep(0.055, 0.19, elevation));
                    color += float3(1.0, 0.62, 0.27) * (0.20 * buildings * detail * occupied * windowShape * belowSky * _PanoramaLighting.w);
                }

                return lerp(_PanoramaFog.rgb, color, groundFade);
            }

            half4 SkyFragment(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                if (_HasPanorama > 0.5)
                {
                    // Orthographic view rays are parallel even when projected onto the skybox cube.
                    float3 direction = unity_OrthoParams.w > 0.5 ? -UNITY_MATRIX_V[2].xyz : input.directionWS;
                    return half4(DistantPanorama(direction), 1.0h);
                }
                half3 sky = SAMPLE_TEXTURECUBE(_SkyMap, sampler_SkyMap, input.directionWS).rgb;
                return half4(sky * (half)_Intensity, 1.0h);
            }
            ENDHLSL
        }
    }

    Fallback Off
}
