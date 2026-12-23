using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        static readonly string[] feminine={
            "F01  Silk curtains","F02  Tulip bob","F03  High cascade","F04  Flipped layers",
            "F05  Half-up waves","F06  Side pixie","F07  Low chignon","F08  Princess fringe",
            "F09  Low ponytail","F10  Twin braids"
        };
        static readonly string[] masculine={
            "M01  Side part","M02  Tousled crop","M03  Centre wings","M04  Long sweep",
            "M05  Textured quiff","M06  Wolf cut","M07  Tapered crop","M08  Round crop",
            "M09  Spiky crop","M10  Comma part"
        };
        public static string[] Cuts(Body body)=>body is Body.Man or Body.Boy?masculine:feminine;

        // Atlas coordinates are height in bind space and light across a lock.
        // Sharp value steps and a band of reflected sky, no fibre noise. The
        // base keeps red in [0.044, 0.155] for the dye's shadow-to-mid ramp and
        // the scalp match at light 0.18. The gloss peaks near 0.245, a partial
        // blend toward the dye highlight: a thin core in a feathered halo, not a
        // saturated stripe. Sweep staggers it per lock into short glints.
        const int RampWidth=768,RampHeight=256;
        Vector2Int ramp;
        int cut,hairStart,hairIndices;
        static Color InkHair(float y,float light) {
            float shade=.061f+.039f*light+.037f*SmoothStep(0,1,InverseLerp(.50f,.54f,light))
                +.028f*SmoothStep(0,1,InverseLerp(.78f,.82f,light));
            shade*=1-.24f*SmoothStep(0,1,InverseLerp(92,157,y));
            float dy=Abs(y-79);
            float halo=1-SmoothStep(0,1,InverseLerp(1.6f,5.4f,dy));
            float core=1-SmoothStep(0,1,InverseLerp(.5f,2.2f,dy));
            float gloss=(.4f*halo+.6f*core)*SmoothStep(0,1,InverseLerp(.66f,.80f,light));
            shade+=.096f*gloss;
            return new Color(shade*.94f,shade,shade*1.18f+.022f+gloss*.016f,.5f);
        }
        void Hair() {
            Head();
            if(skipHairStrands) return;
            ramp=PaintPatch(RampWidth,RampHeight,(u,v)=>InkHair(256*u,v));
            hairStart=points.Count;
            hairIndices=indices.Count;
            Style();
        }

        // Base meshes end with the cut. Preserve the body, painted atlas,
        // joint indices and the pose driver's renderer when trying another.
        public void ChangeHair(int style) {
            if(style<0 || style>=Cuts(profile).Length) throw new System.ArgumentOutOfRangeException();
            root.SetPositionAndRotation(Vector3.zero,Quaternion.identity);
            part=Part.Body;
            region=Region.Head;
            int count=points.Count-hairStart;
            points.RemoveRange(hairStart,count);
            weights.RemoveRange(hairStart,count);
            uv.RemoveRange(hairStart,count);
            indices.RemoveRange(hairIndices,indices.Count-hairIndices);
            strandSeams.Clear();
            cut=style;
            Style();
            region=Region.Body;
            body.Clear();
            PublishMesh(body);
        }

        // Control points are relative to the centreline, in the same units
        // as the head loft. Parallel cross sections follow the strand tangent.
        readonly struct Guide {
            public readonly Vector3 p;
            public readonly float width;
            public Guide(float x,float y,float z,float radius=0) {
                p=new Vector3(x+157,y,z);
                width=radius;
            }
        }
        int lockIndex;
        void Sweep(Vector3 across,float round,params Guide[] path) {
            int index=lockIndex++;
            // Sample between guide knots even at crowd detail. A single
            // section per knot makes the crown and ponytail turn in corners.
            int segments=(path.Length-1)*ScaledSub(5,3);
            int around=round>.6f?ScaledSub(32,12):ScaledSub(20,8);
            int start=points.Count;
            float last=-1,w=0;
            Vector3 centre=default,right=default,outward=default;
            Vector3 Surface(float u,float v) {
                if(v!=last) {
                    last=v;
                    float row=v*(path.Length-1);
                    int j=Min(path.Length-2,FloorToInt(row));
                    float t=row-j;
                    var a=path[Max(0,j-1)]; var b=path[j];
                    var c=path[j+1]; var d=path[Min(path.Length-1,j+2)];
                    Vector3 velocity=(c.p-a.p)*.5f;
                    Vector3 q=(a.p-2.5f*b.p+2*c.p-.5f*d.p);
                    Vector3 r=(d.p-a.p)*.5f+1.5f*(b.p-c.p);
                    // Blend toward a cubic B-spline at turns. Use the same
                    // derivative for the section frame so the lock stays round.
                    var k0=(a.p-2*b.p+c.p)*.10f;
                    var k1=(b.p-2*c.p+d.p)*.10f;
                    // Preserve the guide endpoints without breaking tangent
                    // continuity where the first and last spans join.
                    if(j==0) { velocity+=2*k0; q-=k0; k0=Vector3.zero; }
                    if(j==path.Length-2) { q-=k1; k1=Vector3.zero; }
                    centre=b.p+t*(velocity+t*(q+t*r))+Vector3.Lerp(k0,k1,t);
                    Vector3 tangent=(velocity+t*(2*q+3*t*r)+k1-k0).normalized;
                    outward=Vector3.Cross(across,tangent).normalized;
                    right=Vector3.Cross(tangent,outward);
                    w=Max(.025f,b.width+.5f*t*(c.width-a.width+t*(2*a.width-5*b.width+4*c.width-d.width+
                        t*(d.width-a.width+3*(b.width-c.width)))));
                }
                float angle=u*2*PI;
                float side=Sin(angle),face=Cos(angle);
                Vector3 p=centre+w*(right*side+outward*(round*face));
                // Wrap broad locks around the head instead of letting their
                // edges stand off the scalp like flat cards.
                p-=outward*(lockWrap*w*w*side*side);
                p=Press(p);
                float light=.38f+.57f*face-.12f*side+.046f*Sin(2.4f*index);
                if(round>.6f) light=Max(light,.30f-.51f*face+.08f*side);
                float notch=(index%2==0?1:-1)*3.6f*Max(0,1-Abs(side-.28f)*2.4f);
                // Golden-angle steps put neighbouring locks' glints at
                // different heights, wider than the halo, so the band breaks.
                float stagger=5.5f*Sin(2.39996f*index+.9f);
                float height=p.y+2*side+notch+stagger-.0014f*(p.x-157)*(p.x-157);
                if(standaloneHairRamp)
                    coords.Add(new Vector2(Clamp01(height/256),Clamp01(light)));
                else
                    coords.Add(new Vector2((ramp.x+ScaledTex(RampWidth)*Clamp01(height/256))/Size,
                                           (ramp.y+ScaledTex(RampHeight)*Clamp01(light))/Size));
                return p;
            }
            SurfaceGrid(ramp,RampWidth,RampHeight,around,segments,Surface);
            // Smooth the outside of tight turns as well as the centreline.
            // Keep the root, tip and both copies of the UV seam aligned.
            int stride=around+1;
            for(int col=0;col<=around;col++) {
                var previous=points[start+col];
                for(int row=1;row<segments;row++) {
                    int j=start+row*stride+col;
                    var current=points[j];
                    points[j]=.5f*current+.25f*(previous+points[j+stride]);
                    previous=current;
                }
            }
            for(int j=0;j<coords.Count;j++) uv[start+j]=coords[j];
            coords.Clear();
            // Match the normals at the duplicated UV seam of the swept tube.
            for(int row=0;row<=segments;row++) {
                int j=start+row*(around+1);
                float diameter=Vector3.Distance(points[j+around/4],points[j+3*around/4]);
                // The body ink would be wider than the end of a fine strand.
                float line=SmoothStep(0,1,InverseLerp(.0002f,.024f,diameter));
                strandSeams.Add((j,j+around,1-.62f*line));
            }
        }
        readonly System.Collections.Generic.List<(int a,int b,float taper)> strandSeams=new();
        float lockWrap;

        // Tuck hair under the baseball cap, including lifted tufts.
        Vector3 Press(Vector3 p) {
            if(look!=Look.Bomber && !dutyHat && !forceHatCompress) return p;
            float pressure=1-SmoothStep(0,1,InverseLerp(86,109,p.y));
            p.y=Max(p.y,55);
            var radial=new Vector2(p.x-157,p.z);
            radial=Vector2.Lerp(radial,Vector2.ClampMagnitude(radial,Min(55,28+.95f*(p.y-55))),pressure);
            return new Vector3(157+radial.x,p.y,radial.y);
        }

        // A smooth dome of hair under the locks so the crown reads as one
        // mass. The lock roots start beneath it.
        void HairDome(float reach=.62f,float lift=1.3f) {
            Attach("Head");
            int nx=ScaledSub(48,16),ny=ScaledSub(12,5);
            int start=points.Count;
            Vector3 Surface(float u,float v) {
                float a=2*PI*u;
                var p=Press(Scalp(Max(reach*v,.02f),a,lift*(1-.25f*v),0,out var n));
                float light=.72f+.2f*Clamp01(-n.y)+.05f*Cos(a);
                float height=p.y+5.5f*Sin(7*a+1.3f);
                coords.Add(standaloneHairRamp?new Vector2(Clamp01(height/256),Clamp01(light)):
                    new Vector2((ramp.x+ScaledTex(RampWidth)*Clamp01(height/256))/Size,
                                (ramp.y+ScaledTex(RampHeight)*Clamp01(light))/Size));
                return p;
            }
            SurfaceGrid(ramp,RampWidth,RampHeight,nx,ny,Surface);
            for(int j=0;j<coords.Count;j++) uv[start+j]=coords[j];
            coords.Clear();
            for(int row=0;row<=ny;row++) strandSeams.Add((start+row*(nx+1),start+row*(nx+1)+nx,.6f));
        }

        void Fringe()=>bind=p=>Blend("Head","Fringe",SmoothStep(0,1,InverseLerp(78,137,p.y)));
        void Back(int k,float start,float end,float weight) {
            string root="Lock"+k,tip="Tip"+k;
            bind=p=>{
                float u=InverseLerp(start,end,p.y);
                if(weight<1) return Blend("Head",root,weight*SmoothStep(0,1,u));
                return u<.55f?Blend("Head",root,SmoothStep(0,1,u/.55f)):
                    Blend(root,tip,SmoothStep(0,1,(u-.55f)/.45f));
            };
        }

        readonly System.Collections.Generic.List<Vector2> coords=new();

        // Each cut is a stack of thin tapered locks laid over the scalp:
        // a lapped covering layer, a fringe fanning from the parting, face
        // framing locks and the cut's extras. Lock order and jitter are seeded
        // per cut so every rebuild is identical.
        void Style() {
            lockIndex=0;
            bool female=profile is Body.Woman or Body.Girl;
            seed=cut*97+(female?1000:0);
            HairDome();
            if(female) {
                switch(cut) {
                    case 0: // F01 Silk curtains: centre part, long layered fall.
                        Cover(11,2.5f,2.85f,5,1.5f,1,13);
                        Bangs(4,-1.12f,-.16f,0,1.58f,1.36f,1.12f,-.16f,10,5.5f,.1f,0,.6f);
                        Bangs(4,.16f,1.12f,0,1.12f,1.36f,1.58f,.16f,10,5.5f,.1f,0,.6f);
                        SideLocks(1.95f,8.5f,1.5f,5,.9f);
                        break;
                    case 1: // F02 Tulip bob: chin length, ends turned under.
                        Cover(11,1.62f,1.58f,6,-3.5f,.65f,13);
                        Bangs(9,-1.05f,1,.5f,1.08f,1.14f,1.26f,-.24f,8.5f,5.5f);
                        SideLocks(1.62f,8.5f,-3);
                        break;
                    case 2: // F03 High cascade: crown ponytail, long side fringe.
                        Gathered(14,.66f);
                        Tail(70,236,11);
                        Bangs(7,-1.02f,.9f,.55f,1.44f,1.22f,1.05f,-.3f,9,5);
                        SideLocks(1.85f,7.5f,1,4,.8f);
                        break;
                    case 3: // F04 Flipped layers: shoulder length, ends flick out.
                        Cover(11,1.98f,2.05f,6,6,.85f,13);
                        Bangs(9,-1.05f,1.05f,-.3f,1.15f,1.2f,1.32f,.15f,8.5f,5.5f);
                        SideLocks(1.92f,8,5);
                        break;
                    case 4: // F05 Half-up waves: long straight fall, small tie at the back.
                        Cover(11,2.65f,3,5,1,1,13);
                        Bangs(4,-1.1f,-.14f,0,1.5f,1.3f,1.14f,-.2f,9.5f,5,.1f,0,.6f);
                        Bangs(4,.14f,1.1f,0,1.14f,1.3f,1.5f,.2f,9.5f,5,.1f,0,.6f);
                        SideLocks(2,8,1,5,.9f);
                        Bun(0,77,-55,9);
                        break;
                    case 5: // F06 Side pixie: short layers, fringe over one eye.
                        Cover(10,1.42f,1.45f,6,5,.2f,12);
                        Bangs(8,-1,1,-.5f,1,1.2f,1.4f,.25f,9,6,.1f);
                        SideLocks(1.42f,7.5f,4,4,.75f,1);
                        Tuft();
                        break;
                    case 6: // F07 Low chignon: full fringe, long side locks, bun at the nape.
                        Gathered(14,1.42f);
                        Bun(0,132,-52,24);
                        Bangs(10,-1.1f,1.1f,0,1.2f,1.12f,1.2f,0,8,5,.1f);
                        SideLocks(1.9f,8,0,5,.85f);
                        break;
                    case 7: // F08 Princess fringe: blunt bangs, cheek side locks, long back.
                        Cover(12,2.8f,3.05f,5,0,1,13,.05f);
                        Bangs(12,-1.1f,1.1f,0,1.1f,1.08f,1.1f,0,7,5,.02f,.45f);
                        foreach(int s in new[]{-1,1})
                            Strand(s*1.02f,.34f,s*1.08f,1.56f,10.5f,5,0,.8f,.28f,0,.45f);
                        break;
                    case 8: // F09 Low ponytail: side swept fringe, tail at the nape.
                        Gathered(14,1.4f);
                        Tail(125,214,9);
                        Bangs(8,-1,1,.5f,1.2f,1.15f,1.32f,-.2f,8.5f,5);
                        SideLocks(1.75f,7.5f,0,4,.8f);
                        break;
                    case 9: // F10 Twin braids: pointed fringe, braids over the shoulders.
                        Cover(10,1.5f,1.55f,4,0,.3f,12);
                        Bangs(10,-1.1f,1.1f,0,1.12f,1.06f,1.12f,0,8,5,.06f);
                        SideLocks(1.45f,7.5f);
                        Braid(1); Braid(-1);
                        break;
                }
            } else {
                switch(cut) {
                    case 0: // M01 Side part: swept from a left parting.
                        Cover(9,1.27f,1.4f,4,3);
                        Bangs(8,-1,1.05f,-.55f,.95f,1.05f,1.22f,.18f,9.5f,5);
                        SideLocks(1.3f,7.5f,2,4,.75f,1);
                        break;
                    case 1: // M02 Tousled crop: messy fringe, soft sides.
                        Cover(9,1.3f,1.42f,5,3.5f);
                        Bangs(9,-1.05f,1.05f,.15f,1.15f,1.2f,1.12f,.05f,8.5f,5.5f,.12f);
                        SideLocks(1.38f,7.5f,2.5f);
                        break;
                    case 2: // M03 Centre wings: curtain fringe, tufts on top.
                        Cover(9,1.3f,1.4f,5,4.5f);
                        Bangs(4,-1.08f,-.12f,0,1.3f,1.18f,1.02f,-.12f,9.5f,5.5f);
                        Bangs(4,.12f,1.08f,0,1.02f,1.18f,1.3f,.12f,9.5f,5.5f);
                        SideLocks(1.36f,7.5f,4);
                        Tuft();
                        break;
                    case 3: // M04 Long sweep: eye length fringe, flicked sides.
                        Cover(9,1.36f,1.5f,5,4.5f);
                        Bangs(9,-1.05f,1.05f,.12f,1.3f,1.18f,1.33f,.04f,8.5f,5,.12f);
                        SideLocks(1.5f,7.5f,2.5f);
                        Strand(PI,.6f,PI,1.72f,8,3,2.5f);
                        break;
                    case 4: // M05 Textured quiff: tight sides, top brushed up.
                        Cover(11,1.16f,1.28f,1.4f,0,0,11,.06f);
                        Spikes(8,1,.2f,.8f,10,8,6);
                        Spikes(5,.6f,.1f,.62f,9,9,7);
                        break;
                    case 5: // M06 Wolf cut: shaggy layers to the neck.
                        Cover(10,1.62f,1.85f,6,6,.4f);
                        Bangs(9,-1.1f,1,-.45f,1.12f,1.25f,1.35f,.22f,9,6,.12f);
                        SideLocks(1.65f,8,5);
                        break;
                    case 6: // M07 Tapered crop: short swept fringe, cowlick.
                        Cover(9,1.22f,1.32f,3.5f,2.5f);
                        Bangs(7,-.95f,.95f,.5f,1.02f,.98f,.9f,-.22f,9.5f,4.5f);
                        SideLocks(1.25f,7,3,4,.75f,1);
                        Tuft();
                        break;
                    case 7: // M08 Round crop: straight fringe of fine points.
                        Cover(10,1.33f,1.4f,5,1.5f);
                        Bangs(11,-1.15f,1.15f,0,1.15f,1.08f,1.15f,0,7.5f,5,.05f);
                        SideLocks(1.38f,7.5f,1);
                        break;
                    case 8: // M09 Spiky crop: short sides, spiked top.
                        Cover(11,1.08f,1.2f,1.2f,0,0,11,.05f);
                        Spikes(9,.9f*PI,.08f,.46f,7.5f,8,4);
                        Spikes(7,.55f,.15f,.7f,7.5f,6,4.5f);
                        break;
                    case 9: // M10 Comma part: fringe curling in at the centre.
                        Cover(9,1.3f,1.42f,4,2);
                        Bangs(4,-1.05f,-.15f,-.05f,1.28f,1.2f,1.1f,.1f,9,4.5f);
                        Bangs(4,.15f,1.05f,-.05f,1.1f,1.2f,1.28f,-.1f,9,4.5f);
                        SideLocks(1.35f,7.5f,1.5f);
                        break;
                }
            }
        }

        // ---- Scalp frame --------------------------------------------------
        // Skull sections of the head loft: height, half width and depth.
        static readonly float[] skullY={51,53,57,67,79,97,112};
        static readonly float[] skullX={.5f,15.5f,25,36.5f,43,47.5f,47.5f};
        static readonly float[] skullZ={.5f,15,26,38,46,50,49};
        static float SkullRing(float y,float[] v) {
            if(y<=skullY[0]) return v[0];
            for(int i=1;i<skullY.Length;i++)
                if(y<=skullY[i]) return Lerp(v[i-1],v[i],InverseLerp(skullY[i-1],skullY[i],y));
            return v[^1];
        }
        // Head surface at height y and azimuth a (0 faces +z, positive towards
        // +x). Under the occiput the radii stop shrinking so hair clears the neck.
        static Vector3 Skull(float y,float a) {
            float s=Sin(a),c=Cos(a);
            if(y<=112) return new Vector3(157+SkullRing(y,skullX)*s,y,SkullRing(y,skullZ)*c);
            float t=InverseLerp(112,164,Min(y,138)),q=t*t,r=Sqrt(1-q);
            return new Vector3(157+47.5f*r*(1-.14f*q)*s,y,29*q+49*r*(1-.33f*q)*c);
        }
        static Vector3 SkullNormal(float y,float a) {
            y=Max(y,52.5f);
            var across=Skull(y,a+.02f)-Skull(y,a-.02f);
            var down=Skull(y+.8f,a)-Skull(y-.8f,a);
            var n=Vector3.Cross(down,across).normalized;
            var p=Skull(y,a);
            if(Vector3.Dot(n,p-new Vector3(157,Min(y,100),0))<0) n=-n;
            return n;
        }
        // Lock depth along the scalp: 0 at the crown, 1 at the widest section
        // (the temples), then straight down at a matching rate. Negative depths
        // continue over the crown onto the opposite side of the head.
        static float DropY(float d)=>d<=1?104-53*Cos(d*PI/2):104+83*(d-1);
        // A point `off` units above the scalp. Hanging hair falls from the widest
        // section and, past the shoulders, settles behind the back.
        static Vector3 Scalp(float d,float a,float off,float hang,out Vector3 normal) {
            if(d<0) { d=-d; a+=PI; }
            float y=DropY(d);
            var p=Skull(y,a);
            normal=SkullNormal(y,a);
            if(hang>0) {
                float s=Sin(a),c=Cos(a);
                p=Vector3.Lerp(p,new Vector3(157+47.5f*s,y,50*c),hang);
                normal=Vector3.Lerp(normal,new Vector3(s,0,c),hang).normalized;
                if(y>162 && c<.25f) {
                    float fall=hang*Clamp01((y-162)/45);
                    p.x=157+(p.x-157)*(1-.18f*fall);
                    p.z-=hang*(y-162)*.2f;
                }
            }
            return p+normal*off;
        }

        int seed;
        static float Jit(int i) { float v=Sin(i*12.9898f+78.233f)*43758.5453f; return v-Floor(v); }
        float Rand()=>Jit(seed++);
        static float WrapAngle(float a)=>Repeat(a+PI,2*PI)-PI;

        // One lock from (a0,d0) to (a1,d1), `lift` above the scalp. The root
        // starts inside the scalp, the body widens to w and the end comes to a
        // point (tip>0 keeps a blunt end of that fraction). flick lifts the end
        // away from the head and upward; negative values turn it under. bow
        // swings the middle sideways.
        void Strand(float a0,float d0,float a1,float d1,float w,float lift=4,float flick=0,
                    float hang=0,float round=.26f,float bow=0,float tip=0,float ease=0) {
            int n=Clamp(CeilToInt(Abs(d1-d0)/.28f)+2,6,9);
            var path=new Guide[tip>0?n+1:n];
            Vector3 p2=default,p3=default,n2=default;
            for(int i=0;i<n;i++) {
                float t=i/(n-1f);
                float d=Lerp(d0,d1,t);
                // ease>0 holds the parting and curls the end across instead.
                float a=Lerp(a0,a1,ease>0?Pow(t,1+ease):1-(1-t)*(1-t))+bow*Sin(PI*t);
                float h=hang*SmoothStep(0,1,InverseLerp(.85f,1.35f,Abs(d)));
                float shape=t<.22f?.78f*t/.22f:t<.42f?Lerp(.78f,1,(t-.22f)/.2f):
                    Lerp(1,tip,Pow((t-.42f)/.58f,1.25f));
                float off=i==0?-1.5f:lift*(1-.4f*t)+round*w*Max(shape,.35f)+.9f;
                var p=Scalp(d,a,off,h,out var normal);
                float end=t*t*t;
                // Bind space y grows downward: subtracting raises the end.
                p+=normal*(flick*end)+Vector3.down*(Max(0,flick)*.45f*end);
                path[i]=new Guide(p.x-157,p.y,p.z,i==0?0:w*shape);
                if(i==n/2-1) { p2=p; n2=normal; }
                if(i==n/2) p3=p;
            }
            if(tip>0) {
                var last=path[n-1].p;
                var e=last+(last-path[n-2].p).normalized*1.2f;
                path[n]=new Guide(e.x-157,e.y,e.z);
            }
            var across=Vector3.Cross(p3-p2,n2);
            if(across.sqrMagnitude<1e-6f) across=new Vector3(Cos(a0),0,-Sin(a0));
            BindStrand(path[n-1].p,a1);
            lockWrap=1/(2*46f);
            Sweep(across.normalized,round,path);
            lockWrap=0;
        }
        void BindStrand(Vector3 tip,float a) {
            if(Cos(a)>0 && tip.y<200) { Fringe(); return; }
            int k=Clamp(RoundToInt((tip.x-157)/16f)+3,0,6);
            Back(k,108,Max(tip.y,138),tip.y>160?1:.24f);
        }

        // Two lapped layers covering the sides and back from the crown.
        // side and back are tip depths; long cuts fall behind the shoulders.
        void Cover(int n,float side,float back,float lift,float flick=0,float hang=0,float w=12,
                   float jag=.1f,float from=.38f) {
            bool longHair=back>1.9f;
            for(int layer=0;layer<2;layer++) {
                int m=layer==0?n:n-1;
                for(int i=0;i<m;i++) {
                    float u=(i+(layer==0?.5f:1f))/n;
                    float a=Lerp(from*PI,(2-from)*PI,u);
                    float backness=SmoothStep(0,1,InverseLerp(from*PI,PI,Abs(WrapAngle(a))));
                    float len=Lerp(side,back,backness)+(Rand()-.5f)*jag*(layer==0?1:1.6f)-(layer==1?.05f:0);
                    float a1=a+(Rand()-.5f)*.1f;
                    if(longHair) a1=PI+WrapAngle(a1-PI)*.62f;
                    Strand(a+(Rand()-.5f)*.04f,.1f+.1f*Rand(),a1,len,w*(layer==0?1.05f:.8f),
                        lift+layer*2.4f,flick*(layer==0?.55f:1),hang,.24f);
                }
            }
        }

        // Front locks fanning from the parting over the forehead. lenL, lenC and
        // lenR are tip depths at the viewer-left edge, centre and right edge.
        void Bangs(int n,float aL,float aR,float part,float lenL,float lenC,float lenR,
                   float sweep,float w,float lift=5,float jag=.08f,float tip=0,float hang=.35f,
                   float flick=0) {
            float Len(float u)=>lenL*(1-u)*(1-2*u)+4*lenC*u*(1-u)+lenR*u*(2*u-1);
            for(int i=0;i<n;i++) {
                float u=n==1?.5f:i/(n-1f);
                float a1=Lerp(aL,aR,u);
                float len=Len(u)+(Rand()-.5f)*jag;
                // Broad clumps at the edges, a fine wisp every third lock.
                float size=i==0||i==n-1?1.15f:i%3==1?.62f:.92f+.3f*Rand();
                float a0=part+(a1-part)*.3f;
                float d0=.16f+.16f*Abs(a1-part)/PI+.06f*Rand();
                float curl=sweep*(.7f+.6f*Rand())+(tip>0?0:(Rand()-.5f)*.1f);
                Strand(a0,d0,a1+curl,len,w*size,lift+Rand(),flick,hang,.24f,0,tip,.9f);
                // A finer, slightly longer lock behind each gap adds depth.
                if(i<n-1 && tip==0) {
                    float um=(i+.5f)/(n-1),am=Lerp(aL,aR,um);
                    Strand(part+(am-part)*.3f,d0+.05f,am+sweep*.8f,Len(um)+.04f+.06f*Rand(),w*.5f,
                        lift-1.2f,flick,hang,.22f,0,0,.9f);
                }
            }
        }

        // Face framing locks in front of the ears.
        void SideLocks(float len,float w=8,float flick=0,float lift=4,float hang=.75f,int count=2) {
            foreach(int s in new[]{-1,1})
                for(int k=0;k<count;k++)
                    Strand(s*(.92f+.2f*k),.32f+.06f*k,s*(1.08f+.18f*k),len-.1f*k+(Rand()-.5f)*.06f,
                        w*(1-.2f*k),lift+k,flick,hang);
        }

        // Locks rooted near the crown that rise into points towards d1:
        // a quiff at the hairline or spikes over the top.
        void Spikes(int n,float span,float d0,float d1,float w,float rise,float lift=5) {
            for(int i=0;i<n;i++) {
                float u=n==1?.5f:i/(n-1f);
                float a=Lerp(-span,span,u)+(Rand()-.5f)*.12f;
                Strand(a,d0+(Rand()-.5f)*.05f,a*1.06f,d1+(Rand()-.5f)*.07f,w*(.8f+.4f*Rand()),
                    lift,rise*(.8f+.4f*Rand()),0,.24f);
            }
        }

        // Hair combed back from the hairline into a tie at depth tie on the
        // back of the head. Front locks run up under the crown cap.
        void Gathered(int n,float tie,float lift=2.5f) {
            for(int i=0;i<n;i++) {
                float a=Lerp(-PI,PI,(i+.5f)/n)+(Rand()-.5f)*.08f;
                float root=Lerp(.8f,1.3f,SmoothStep(0,1,Abs(a)/PI));
                if(Abs(a)<PI/2-.15f) Strand(a,root,a*.8f,.18f,11,lift,0,0,.24f);
                else Strand(a,root,Sign(a)*(PI-(PI-Abs(a))*.15f),tie,11,lift,0,0,.24f,0,.5f);
            }
        }

        void Tuft() {
            if(look!=Look.Bomber && !dutyHat && !forceHatCompress) Sweep(Vector3.forward,.64f,
                new(-4,58,8),new(0,45,9,5),new(14,33,8,4),new(25,33,9,3),new(33,42,12));
        }

        void Bun(float x,float y,float z,float r) {
            Attach("Head");
            Sweep(Vector3.left,1,new(x,y-r,z),new(x,y-.72f*r,z,.74f*r),
                new(x,y,z,r),new(x,y+.72f*r,z,.74f*r),new(x,y+r,z));
            for(int i=-1;i<=1;i+=2)
                Sweep(Vector3.left,.38f,new(x-i*r*.63f,y+.38f*r,z),
                    new(x-i*r*.75f,y-.47f*r,z-.42f*r,.35f*r),
                    new(x,y-i*r*.31f,z-r,.42f*r),new(x+i*r*.77f,y+.33f*r,z-.46f*r,.32f*r),
                    new(x+i*r*.57f,y+.26f*r,z));
        }
        // A centre ponytail tied at height y: seven fine locks fan from the tie.
        void Tail(float y,float end,float w) {
            float z=y<100?-48:-40;
            Bun(0,y,z,w*1.2f);
            for(int i=0;i<7;i++) {
                float k=i/6f-.5f,h=Rand();
                float tip=end-28*Abs(k)-12*h;
                Back(Clamp(3+RoundToInt(k*4),0,6),Max(y,106),end,1);
                Sweep(Vector3.left,.34f,new(0,y,z),
                    new(5*k,y+2,z-11,w*.62f),
                    new(14*k,y+15,z-20,w),
                    new(20*k,Lerp(y,tip,.5f),z-23+6*k,w*.92f),
                    new(16*k+3*h,Lerp(y,tip,.82f),z-24+8*k,w*.55f),
                    new(10*k+6*(h-.5f),tip,z-21+10*k));
            }
        }
        void Braid(int s) {
            // Bind each crossover to the same chain as its neighbours.
            Back(s>0?6:0,129,233,1);
            for(int i=0;i<7;i++) {
                float t=i%2==0?1:-1,x=s*(38+i*3),y=123+i*13,z=-31-i*5;
                Sweep(Vector3.left,.84f,new(x-6*t,y,z),
                    new(x+2*t,y+9,z-3,12-i*.62f),new(x+6*t,y+16,z-7,10-i*.6f),
                    new(x-4*t,y+26,z-9));
            }
            Sweep(Vector3.left,.74f,new(s*58,211,-66),new(s*60,222,-70,9),new(s*57,234,-72,8),new(s*45,245,-68));
        }
    }
}
