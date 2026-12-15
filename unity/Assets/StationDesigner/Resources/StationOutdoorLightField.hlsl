#ifndef METRO_STATION_OUTDOOR_LIGHT_FIELD
#define METRO_STATION_OUTDOOR_LIGHT_FIELD

TEXTURE2D(_StationOutdoorLightField);
SAMPLER(sampler_StationOutdoorLightField);
// xy = minXZ, zw = 1 / spanXZ
float4 _StationOutdoorLightArea;
// x = gradeNightScale (0 in daylight or when grade hidden, 1 at midnight)
// y = elevNightScale  (0 in daylight or when elevated hidden, 1 at midnight)
// z = elevBaseY       (world Y of elevated street-lamp deck, e.g. 9.0 m on Tanwei)
// w = hasField        (> 0.5 when texture is bound)
float4 _StationOutdoorLightParams;

half3 SampleStationOutdoorLight(float3 positionWS, half3 normalWS)
{
    UNITY_BRANCH
    if (_StationOutdoorLightParams.w < 0.5 ||
        (_StationOutdoorLightParams.x <= 0.001 && _StationOutdoorLightParams.y <= 0.001)) {
        return half3(0.0h, 0.0h, 0.0h);
    }

    float2 uv = (positionWS.xz - _StationOutdoorLightArea.xy) * _StationOutdoorLightArea.zw;
    if (any(uv < 0.0) || any(uv > 1.0)) return half3(0.0h, 0.0h, 0.0h);

    half2 field = SAMPLE_TEXTURE2D_LOD(_StationOutdoorLightField, sampler_StationOutdoorLightField, uv, 0.0).rg;

    // Height-gate grade street lamps to ground/sidewalk/road/plaza level and lower piers,
    // tapering above 2.2 m so concrete exit roofs (~4 m) stay subdued and elevated viaduct
    // concourse decks (y >= 5.4 m) never receive ground bleed.
    half gradeHeight = smoothstep(-0.5h, 0.35h, (half)positionWS.y) * smoothstep(5.4h, 2.2h, (half)positionWS.y);
    half gradeIrr = field.r * gradeHeight * (half)_StationOutdoorLightParams.x;

    // Height-gate elevated street lamps (e.g. elevated viaduct roads) to their own deck band.
    half elevBase = (half)_StationOutdoorLightParams.z;
    half elevHeight = smoothstep(elevBase - 1.0h, elevBase, (half)positionWS.y) *
        smoothstep(elevBase + 5.2h, elevBase + 2.2h, (half)positionWS.y);
    half elevIrr = field.g * elevHeight * (half)_StationOutdoorLightParams.y;

    half totalIrr = gradeIrr + elevIrr;
    // Upward roads/sidewalks/lawns get full irradiance; vertical walls/poles/piers get gentle grazing fill.
    half facing = saturate(normalWS.y * 0.84h + 0.16h);
    // Warm municipal LED streetlight spectrum (linear matching sRGB (1.0, 0.91, 0.77)).
    return half3(1.0h, 0.81h, 0.55h) * (totalIrr * facing);
}

#endif
