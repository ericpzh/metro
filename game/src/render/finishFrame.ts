/** Fitted faces have metre UVs and a horizontal tangent. A zero tangent
 * keeps the stock projection on ordinary faces in the same material batch. */
export const finishFrame = /* glsl */ `
#ifdef STATION_PLAN
attribute vec2 finishAxis;
void applyFinishFrame(inout vec3 plane, inout vec3 across, inout vec3 up) {
  if (dot(finishAxis,finishAxis)<0.5) return;
  across=vec3(finishAxis,0.0);
  up=abs(plane.z)<0.5 ? vec3(0.0,0.0,1.0) : vec3(-finishAxis.y,finishAxis.x,0.0);
  plane.xy=uv;
}
#else
#define applyFinishFrame(plane,across,up)
#endif
`
