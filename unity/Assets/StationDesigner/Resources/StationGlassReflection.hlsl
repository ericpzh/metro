#ifndef METRO_STATION_GLASS_REFLECTION
#define METRO_STATION_GLASS_REFLECTION

TEXTURE2D(_StationGlassReflection);
SAMPLER(sampler_StationGlassReflection);
TEXTURECUBE(_StationGlassProbe);
SAMPLER(sampler_StationGlassProbe);
float4x4 _StationGlassVP;
float4 _StationGlassPlane;
float4 _StationGlassProbeCenter;
float3 _StationGlassProbeExtents;
float _StationGlassPlaneActive;
float _StationGlassCapture;

float3 GlassReflectionUV(float3 world, float3 normal, float4 plane, float4x4 viewProjection)
{
    float distance = dot(plane, float4(world, 1.0));
    float facing = smoothstep(0.96, 0.997, dot(normal, plane.xyz));
    float coverage = facing * (1.0 - smoothstep(0.10, 0.18, abs(distance)));
    float4 clip = mul(viewProjection, float4(world - plane.xyz * distance, 1.0));
    float2 uv = clip.xy / max(clip.w, 0.0001) * 0.5 + 0.5;
    #if UNITY_UV_STARTS_AT_TOP
        uv.y = 1.0 - uv.y;
    #endif
    float border = min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y));
    return float3(saturate(uv), clip.w > 0.0 ? coverage * smoothstep(0.0, 0.04, border) : 0.0);
}

half4 StationSceneReflection(float3 world, float3 normal, float3 view)
{
    half4 result = 0.0h;
    UNITY_BRANCH
    if (_StationGlassPlaneActive > 0.5) {
        float3 uv = GlassReflectionUV(world, normal, _StationGlassPlane, _StationGlassVP);
        UNITY_BRANCH
        if (uv.z > 0.0)
            result = half4(SAMPLE_TEXTURE2D(_StationGlassReflection, sampler_StationGlassReflection, uv.xy).rgb, uv.z);
    }
    UNITY_BRANCH
    if (_StationGlassProbeCenter.w > 0.5 && result.a < 0.999h) {
        float3 position = world - _StationGlassProbeCenter.xyz;
        float3 edge = _StationGlassProbeExtents - abs(position);
        half weight = smoothstep(0.0, 2.0, min(edge.x, min(edge.y, edge.z))) * (1.0h - result.a) * 0.48h;
        UNITY_BRANCH
        if (weight > 0.0h) {
            float3 direction = reflect(-view, normal);
            float3 side = step(0.0, direction) * 2.0 - 1.0;
            float3 hit = (side * _StationGlassProbeExtents - position) / (side * max(abs(direction), 0.0001));
            float3 lookup = position + min(hit.x, min(hit.y, hit.z)) * direction;
            // Keep the slowly refreshed environment soft. Animated detail comes from the same-frame plane.
            half3 probe = SAMPLE_TEXTURECUBE_LOD(_StationGlassProbe, sampler_StationGlassProbe, lookup, 2.0).rgb;
            result.rgb = (result.rgb * result.a + probe * weight) / (result.a + weight);
            result.a += weight;
        }
    }
    return result;
}

half4 CompositeStationGlass(float3 world, half3 normal, half3 view, half4 albedo, half fixture, half4 optics)
{
    // Store straight alpha for the existing transparent queue. Reflection replaces
    // transmitted light by the angle-dependent Fresnel share of the glass surface.
    half toward = dot(normal, view);
    half4 scene = StationSceneReflection(world, toward >= 0.0h ? normal : -normal, view);
    half grazing = 1.0h - saturate(abs(toward));
    half reflected = min(0.95h, optics.x + optics.y * grazing * grazing * grazing) * scene.a;
    half film = saturate(albedo.a) * (1.0h - reflected);
    half alpha = film + reflected;
    half3 light = film * albedo.rgb * optics.z + reflected * scene.rgb;
    light += fixture * (1.0h - scene.a * 0.55h) * half3(1.0h, 0.98h, 0.94h);
    return half4(light / max(alpha, 0.025h), alpha);
}

#endif
