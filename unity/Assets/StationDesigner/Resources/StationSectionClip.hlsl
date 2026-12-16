#ifndef METRO_STATION_SECTION_CLIP
#define METRO_STATION_SECTION_CLIP

#ifndef STATION_SECTION_CLIP_IN_CBUFFER
float4 _SectionPlane;
float _SectionClip;
#endif

void ClipStationSection(float3 positionWS)
{
    if (_SectionClip > 0.5)
        clip(-dot(_SectionPlane, float4(positionWS, 1.0)));
}

#endif
