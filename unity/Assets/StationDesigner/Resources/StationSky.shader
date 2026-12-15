// Hide UI cloud sky and distant panorama. Keep the panorama grade in sync with
// game/src/render/scene/systems/SkyPanorama.ts.
// Loaded from `Resources/StationSky` so WebGL and Standalone shader stripping
// never drop the background pass.
Shader "Metro/Station Sky"
{
    Properties
    {
        [NoScaleOffset] _SkyMap("Sky Cubemap", Cube) = "" {}
        [NoScaleOffset] _Roofline("CBD Roofline", 2D) = "black" {}
        [NoScaleOffset] _Panorama("Distant Panorama", 2D) = "black" {}
        [NoScaleOffset] _Detail0("Panorama Detail 0", 2D) = "black" {}
        [NoScaleOffset] _Detail1("Panorama Detail 1", 2D) = "black" {}
        [NoScaleOffset] _Detail2("Panorama Detail 2", 2D) = "black" {}
        _Intensity("Intensity", Range(0.0, 2.0)) = 1.0
        _HasPanorama("Panorama Enabled", Float) = 0
        [HideInInspector] _DetailIds("Active Detail Sectors", Vector) = (-1,-1,-1,-1)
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
                float _PanoramaGrade;
                float4 _PanoramaLighting;
                float4 _PanoramaFog;
                float4 _Strip;
                float4 _DetailIds;
                float4 _PanoramaOrthoForward;
                float4 _PanoramaOrthoRight;
                float4 _PanoramaOrthoUp;
                float _ExtendGround;
                float4 _GroundWindow;
            CBUFFER_END

            TEXTURECUBE(_SkyMap);
            SAMPLER(sampler_SkyMap);
            TEXTURE2D(_Roofline);
            SAMPLER(sampler_Roofline);
            TEXTURE2D(_Panorama);
            SAMPLER(sampler_Panorama);
            TEXTURE2D(_Detail0);
            TEXTURE2D(_Detail1);
            TEXTURE2D(_Detail2);
            SAMPLER(sampler_Detail0);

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

            float3 PanoramaColor(float2 uv)
            {
                float3 baseColor = SAMPLE_TEXTURE2D(_Panorama, sampler_Panorama, uv).rgb;
                float band = (uv.y - 0.3984375) * 4.0;
                if (band <= 0.0 || band >= 1.0) return baseColor;
                float longitude = frac(uv.x) * 8.0;
                float sector = floor(longitude);
                float2 tileUv = (float2(frac(longitude), band) * 4096.0 + 4.0) / 4104.0;
                float3 fine;
                if (sector == _DetailIds.x) fine = SAMPLE_TEXTURE2D(_Detail0, sampler_Detail0, tileUv).rgb;
                else if (sector == _DetailIds.y) fine = SAMPLE_TEXTURE2D(_Detail1, sampler_Detail0, tileUv).rgb;
                else if (sector == _DetailIds.z) fine = SAMPLE_TEXTURE2D(_Detail2, sampler_Detail0, tileUv).rgb;
                else return baseColor;
                return lerp(baseColor, fine, smoothstep(0.0, 0.08, min(band, 1.0 - band)));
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
                float2 ray = dir.xy * (_Strip.w / depth) + originOffsetWS.xz;
                float azimuth = length(ray) > 0.00001 ? atan2(ray.y, ray.x) : 0.0;
                float2 uv = float2(_Strip.x + (azimuth * 0.15915494 + 0.5) * _Strip.y,
                    _PanoramaGrade + elevation * 0.60058469 / _Strip.z);
                float artElevation = (uv.y - 0.5) / 0.60058469;
                float visibility = smoothstep(0.0, 0.032, elevation);
                float haze = 0.70 * exp(-elevation / 0.34);
                float sunFacing = smoothstep(-0.60, 0.95, dir.x * _PanoramaLighting.z);
                float warmLight = _PanoramaLighting.y * (0.40 + 0.60 * sunFacing);
                float atmosphere = smoothstep(-0.02, 0.14, artElevation);
                float towardHorizon = 1.0 - smoothstep(0.03, 0.55, max(0.0, elevation));
                float night = 1.0 - _PanoramaLighting.x;
                float3 air = _PanoramaFog.rgb * (1.0 + 0.46 * smoothstep(0.0, 0.16, elevation));
                float3 sky = SAMPLE_TEXTURECUBE(_SkyMap, sampler_SkyMap, directionWS).rgb * lerp(0.015, 1.0, _PanoramaLighting.x);
                sky += float3(0.34, 0.115, 0.035) * warmLight * towardHorizon;
                sky = lerp(air, sky, smoothstep(0.0, 0.48, elevation));

                // Shared source rows measured from the top of the 8192 x 4096 photos.
                float roof = _PanoramaCity > 1.5 ? 2341.0 : 2010.0;
                float feather = _PanoramaCity > 1.5 ? 9.0 : 64.0;
                if (_PanoramaCity == 1.0) {
                    roof = 2110.0 + SAMPLE_TEXTURE2D(_Roofline, sampler_Roofline, float2(uv.x * 2.0, 0.5)).r * 255.0;
                    feather = 3.0;
                }
                float coverage = smoothstep(roof - feather, roof + feather, (1.0 - uv.y) * 4096.0);
                if (coverage <= 0.0) return sky;
                float3 art = PanoramaColor(uv);
                if (_PanoramaCity == 0.0) {
                    float blend = 0.5 * (1.0 - smoothstep(0.0, 0.012, min(uv.x, 1.0 - uv.x)));
                    if (blend > 0.0) art = lerp(art, PanoramaColor(float2(1.0 - uv.x, uv.y)), blend);
                    coverage *= 1.0 - smoothstep(0.32, 0.52, Luma(art));
                }
                float3 color = art * lerp(float3(0.026, 0.047, 0.084), float3(1.0, 1.0, 1.0), _PanoramaLighting.x);
                color *= lerp(float3(1.0, 1.0, 1.0), float3(1.36, 0.94, 0.66), warmLight * (0.45 + 0.55 * smoothstep(0.10, 0.45, Luma(art))));
                color += float3(0.34, 0.115, 0.035) * warmLight * towardHorizon * lerp(0.09, 0.61, atmosphere);
                color += float3(0.006, 0.012, 0.028) * night * atmosphere;

                if (_PanoramaCity > 0.5 && _PanoramaLighting.w > 0.001)
                {
                    // Match the angular window grid and occupancy in SkyPanorama.ts.
                    const float2 windowUnit = 1.0 / float2(1774.0, 887.0);
                    float3 neighbor = PanoramaColor(uv + windowUnit * float2(2.0, 1.5));
                    float detail = smoothstep(0.022, 0.13, Luma(neighbor) - Luma(art));
                    float2 cell = uv / (windowUnit * float2(3.0, 2.0));
                    float2 edge = abs(frac(cell) - 0.5);
                    float windowShape = (1.0 - smoothstep(0.26, 0.49, edge.x)) * (1.0 - smoothstep(0.19, 0.49, edge.y));
                    float shopBand = step(1.5, _PanoramaCity) * (1.0 - smoothstep(0.012, 0.036, abs(artElevation + 0.132)));
                    float occupied = smoothstep(0.80 - 0.18 * shopBand, 0.95, NoiseCell(floor(cell)));
                    float belowSky = 1.0 - smoothstep(0.20, 0.43, art.b - art.r);
                    float buildings = smoothstep(-0.17, -0.042, artElevation) * (1.0 - smoothstep(0.055, 0.19, artElevation));
                    color += float3(1.0, 0.62, 0.27) * (0.20 * buildings * detail * occupied * windowShape * belowSky * _PanoramaLighting.w);
                }

                return lerp(sky, lerp(air, color, visibility * (1.0 - haze)), coverage);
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
