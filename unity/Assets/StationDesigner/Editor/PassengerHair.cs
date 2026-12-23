using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        static readonly string[] feminine={
            "F01  Silk curtains","F02  Tulip bob","F03  High cascade","F04  Flipped layers",
            "F05  Twin ribbons","F06  Side pixie","F07  Low chignon","F08  Princess fringe",
            "F09  Double buns","F10  Side braid"
        };
        static readonly string[] masculine={
            "M01  Side part","M02  Tousled crop","M03  Centre wings","M04  Long sweep",
            "M05  Brush up","M06  Wolf cut","M07  Topknot","M08  Round crop",
            "M09  Windswept","M10  Tied layers"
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
                // Curve the bangs over the forehead. Pinch the tips into
                // graphic points even where the guide turns sideways.
                if(across==Vector3.right) {
                    float edge=Abs(p.x-157);
                    float surface=Sqrt(Max(0,54*54-edge*edge));
                    p.z=Lerp(p.z,.48f*p.z+.52f*surface,SmoothStep(0,1,InverseLerp(68,98,p.y)));
                }
                // Tuck hair under the baseball cap, including lifted tufts.
                if(look==Look.Bomber || dutyHat || forceHatCompress) {
                    float pressure=1-SmoothStep(0,1,InverseLerp(86,109,p.y));
                    p.y=Max(p.y,55);
                    var radial=new Vector2(p.x-157,p.z);
                    radial=Vector2.Lerp(radial,Vector2.ClampMagnitude(radial,Min(55,28+.95f*(p.y-55))),pressure);
                    p.x=157+radial.x;
                    p.z=radial.y;
                }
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
        void Style() {
            lockIndex=0;
            bool female=profile is Body.Woman or Body.Girl;
            if(female) {
                switch(cut) {
                    case 0: Mantle(228); Curtains(0,1); Temples(169); break;
                    case 1: Mantle(159); Bangs(103,0); Temples(149,-8); break;
                    case 2: Mantle(136); SidePart(-1); Temples(146); Tail(0,70,236); break;
                    case 3: Mantle(194,17); Split(1); Temples(173,22); break;
                    case 4: Mantle(143); Petal(); Temples(139,-8); Tail(-1,91,217); Tail(1,91,217); break;
                    case 5: Mantle(140,5); Slash(1); Temples(124); break;
                    case 6: Mantle(143); Curtains(-9,0); Temples(156,-7); Bun(0,132,-52,26); break;
                    case 7: Mantle(246); Bangs(109,1); Temples(143,-4,true); break;
                    case 8: Mantle(147); Split(-1); Temples(153); Bun(-47,67,-20,23); Bun(47,67,-20,23); break;
                    case 9: Mantle(149); SidePart(1); Temples(139,-6); Braid(); break;
                }
            } else {
                switch(cut) {
                    case 0: Mantle(135,3); SidePart(1); Temples(116,-3); break;
                    case 1: Mantle(142,8); Split(1); Temples(122); break;
                    case 2: Mantle(149,7); Curtains(0,2); Temples(132,-6); break;
                    case 3: Mantle(146); Slash(-1); Temples(130); break;
                    case 4: Crop(124); Brush(); Temples(106,-5); break;
                    case 5: Mantle(176,13); Bangs(106,-1); Temples(139,10); Wings(-1); Wings(1); break;
                    case 6: Mantle(127); Curtains(5,0); Temples(115); Bun(0,57,-43,20); break;
                    case 7: Mantle(138); Bangs(98,1); Temples(116,-5,true); break;
                    case 8: Mantle(143,12); SidePart(-1); Wings(-1); Tuft(); Temples(121); break;
                    case 9: Mantle(143); Petal(); Temples(164); Tail(0,125,214); break;
                }
            }
        }

        // Lapped panels form a continuous nape. Pull their ends apart only
        // below the occiput so animated tips cannot expose the scalp.
        void Mantle(float end,float flare=0) {
            bool longHair=end>154;
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.27f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float x=51*s,z=-52*c;
                float h=Max(138,end)-(longHair?10:5)*t*t+4*Sin(4*i);
                float curl=5*Sin(5*i+.8f);
                Back(i+3,113,h,longHair?1:.24f);
                if(longHair) {
                    float rear=Max(0,end-150)*.22f;
                    float reach=(h-113)*.38f;
                    Sweep(axis,.42f,new(0,51,0),new(24*s,58,-26*c,11),
                        new(44*s,77,-46*c,16),new(x-1,101,z,16),
                        new(x+curl*.46f,110+reach,z-rear*.4f,16),
                        new(x+curl,h-20,z-rear,13),
                        new(x+curl*.6f+s*flare*.38f,h-8,z-rear-c*flare*.4f,7),
                        new(x+curl-6*c+s*flare,h,z-rear-flare*c+4));
                } else {
                    float lift=flare*Max(.1f,Abs(t));
                    Sweep(axis,.44f,new(0,51,0),new(24*s,58,-26*c,11),
                        new(43*s,77,-45*c,15),new(x-1,98,z,16),
                        new(.96f*x,114,.96f*z,14),
                        new(.85f*x+2,h-10,.85f*z,9),
                        new(.73f*x+s*lift+curl,h,.70f*z-c*lift));
                }
            }
            // A second, shorter fall crosses the underlying panel joins.
            // Use the same chain at each anchor so the layers travel together.
            if(longHair && end>180 && cut!=7) {
                for(int i=-2;i<=2;i++) {
                    float a=i*.47f,x=Sin(a),z=-Cos(a);
                    float tip=end-22+10*Sin(2*i+1);
                    Back(i+3,113,end,1);
                    Sweep(new Vector3(z,0,-x),.32f,new(0,52,-2),
                        new(33*x-5,64,33*z,9),new(53*x-6,88,53*z,13),
                        new(55*x+2,116,55*z,14),new(54*x+7,tip-25,56*z-9,13),
                        new(53*x+1,tip-9,56*z-16,7),new(52*x-12,tip,54*z-17));
                }
            }
            // Feathered overhangs sweep around the sides and break up the
            // edge of the nape. Keep them pinned above the jaw.
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,109,end,longHair?1:.23f);
                var axis=Vector3.back*s;
                Sweep(axis,.42f,new(15*s,55,4),new(39*s,69,9,12),
                    new(50*s,91,12,16),new(51*s,109,7,14),
                    new((longHair?52:47)*s,124,-3,10),
                    new((longHair?49:39+flare)*s,longHair?Min(end-4,157):136,-15));
                if(!longHair && flare>0) {
                    Sweep(Vector3.left,.4f,new(0,54,-18),
                        new(24*s,70,-39,12),new(38*s,93,-43,14),
                        new(37*s,114,-41,11),new(29*s,end-5,-41,7),
                        new((32+flare)*s,end+6,-35));
                }
                if(flare>0) {
                    Sweep(axis,.46f,new(30*s,63,-9),new(47*s,81,-8,13),
                        new(53*s,98,-12,13),new((53+flare*.34f)*s,110,-21,8),
                        new((49+flare)*s,115-flare*.6f,-36));
                }
            }
        }

        // Short back and sides. A thin crown shell sinks into the painted
        // scalp above the ears and nape, so the taper reads as a fade.
        void Crop(float end) {
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.27f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float x=51*s,z=-52*c;
                // The rear panels run lowest and the sides clear the ears.
                float h=end-9*t*t+2*Sin(4*i);
                Back(i+3,108,h,.2f);
                Sweep(axis,.34f,new(0,51,0),new(24*s,57,-25*c,10),
                    new(43*s,76,-44*c,13),new(.99f*x,94,.99f*z,12),
                    new(.95f*x,h-12,.95f*z,8),
                    new(.86f*x,h,.86f*z));
            }
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,105,end,.2f);
                Sweep(Vector3.back*s,.34f,new(15*s,55,4),new(38*s,68,8,10),
                    new(48*s,88,9,12),new(48*s,101,4,8),new(44*s,end-12,-6));
            }
        }

        void Temples(float end,float flip=0,bool blunt=false) {
            foreach(int s in new[]{-1,1}) {
                Fringe();
                Vector3 axis=new Vector3(.48f,0,-.88f*s);
                Sweep(axis,.38f,new(10*s,54,6),new(34*s,66,20,11),
                    new(44*s,86,26,15),new(45*s,99,25,14),
                    new(44*s,Lerp(99,end,blunt?.93f:.60f),29,blunt?12:8),
                    new((40+flip)*s,end,blunt?33:38));
                // A swept bridge from crown to temple softens the step
                // between forehead and rear panels in three-quarter view.
                Sweep(axis,.38f,new(2*s,52,4),new(28*s,61,17,10),
                    new(43*s,78,25,13),new(49*s,96,21,10),
                    new(50*s,109,8,6),new(47*s,113,-7));
                if(end>130) Sweep(axis,.34f,new(35*s,73,18),new(48*s,95,19,12),
                    new(49*s,116,17,10),new(44*s,end-4,31));
            }
        }

        void Front(params Guide[] path)=>Sweep(Vector3.right,.42f,path);
        void Curtains(float offset,int lift) {
            Fringe();
            foreach(int s in new[]{-1,1}) {
                Front(new(offset,54,12),new(offset+s*15,62,36,12),
                    new(30*s,78,43,14),new(42*s,93,36,10),new((49+lift*6)*s,99-lift*3,21));
                Front(new(offset,54,19),new(offset+s*8,61-lift*2,39,9),
                    new(offset*.6f+17*s,78,52,12),new(28*s,97,48,11),
                    new(41*s,110,37,6),new((45+lift*4)*s,118-5*lift,27));
                if(lift>0) Front(new(offset,54,21),new(offset+s*9,65,46,7),
                    new(23*s,81,54,9),new(36*s,91,48,7),new((48+lift*3)*s,91-lift,35));
            }
        }
        // Per lock: centre x, width, length offset and tip sway. Wide temple
        // locks curve in to frame the face. Narrow inner wisps lean away from
        // the part and leave forehead gaps between their tips.
        static readonly float[,] airyBangs={
            {-35,14,7,5},{-20,9,-2,-4},{-8,5.5f,-9,-3},{6,5,-6,3},{19,9.5f,0,4},{35,13.5f,9,-5}};
        // Blunt fringes keep a level hem. Varied widths and tapered tips
        // notch it into separate locks instead of one solid wall.
        static readonly float[,] bluntBangs={
            {-35,13,-1,2},{-23,10,1,-1},{-11,8,-2,1},{0,9.5f,1,0},{11,8,-1,-1},{23,10,2,1},{35,13,0,-2}};
        void Bangs(float end,int blunt) {
            Fringe();
            var locks=blunt==1?bluntBangs:airyBangs;
            for(int k=0;k<locks.GetLength(0);k++) {
                float x=locks[k,0],r=locks[k,1],h=end+locks[k,2],sway=locks[k,3];
                float edge=x*x/256,z=55-2.65f*edge;
                var root=new Guide(-5+.1f*x,52,10);
                var crown=new Guide(x*.54f-4,63,36-edge*2,.7f*r+2);
                var brow=new Guide(x*.94f-2,81,z-3,r);
                if(blunt==1) Front(root,crown,brow,new(x+.4f*sway,h-4,z,.86f*r),new(x+sway,h,z-3,3));
                else Front(root,crown,brow,new(x+.3f*sway,h-13,z,.72f*r),new(x+sway,h,z-3));
            }
        }
        void SidePart(int s) {
            Fringe();
            Front(new(-20*s,56,13),new(-31*s,68,33,11),new(-39*s,87,40,12),new(-54*s,105,23));
            Front(new(-21*s,57,22),new(-18*s,67,42,10),new(-27*s,89,52,13),new(-40*s,116,40));
            Front(new(-18*s,56,19),new(-7*s,61,37,15),new(15*s,75,50,18),
                new(34*s,89,43,13),new(51*s,92,27));
            Front(new(-18*s,58,19),new(-10*s,70,47,13),new(6*s,88,56,16),
                new(23*s,99,48,11),new(42*s,109,33));
            Front(new(-15*s,70,40),new(-9*s,89,55,9),new(6*s,110,52));
            Front(new(5*s,68,37),new(24*s,83,46,12),new(35*s,98,43,10),new(39*s,117,34));
        }
        void Split(int s) {
            Fringe();
            foreach(int d in new[]{s,-s}) {
                Front(new(0,52,14),new(22*d,65,36,14),new(37*d,86,41,15),
                    new(43*d,100,35,9),new(38*d,121,38));
                Front(new(1,53,16),new(10*d,65,41,13),new(18*d,84,53,15),
                    new(24*d,99,52,11),new(35*d,110,45));
            }
            Front(new(0,54,20),new(-3*s,69,47,10),new(1*s,88,59,13),
                new(4*s,103,58,8),new(-4*s,122,53));
            Front(new(0,79,53),new(-9*s,96,56,8),new(-18*s,113,53));
        }
        void Petal() {
            Curtains(0,0);
            Front(new(0,54,16),new(-5,67,44,12),new(-3,91,56,16),
                new(4,109,55,11),new(13,114,53));
            Front(new(0,61,32),new(10,78,53,10),new(13,91,54,9),new(15,106,51));
        }
        void Slash(int s) {
            Fringe();
            Front(new(-27*s,60,16),new(-38*s,79,34,14),new(-41*s,96,36,11),new(-48*s,113,23));
            Front(new(-23*s,57,12),new(1,59,31,14),new(28*s,76,44,18),
                new(43*s,98,37,13),new(48*s,129,24));
            Front(new(-24*s,58,18),new(-15*s,70,45,14),new(8*s,88,56,21),
                new(25*s,110,49,17),new(27*s,130,44));
            Front(new(-22*s,62,24),new(-20*s,84,51,12),new(-11*s,101,56,11),new(11*s,118,55));
        }
        void Brush() {
            Fringe();
            for(int i=-2;i<=2;i++) {
                float x=17*i,z=44-2*i*i;
                Sweep(Vector3.left,.68f,new(x,84,z),new(x-2,69,z+6,13),
                    new(x+7,52+i*i*3,z-9,14),new(x+16,51+i*i*4,6,11),new(x+19,66,-23));
            }
        }
        void Wings(int s) {
            Fringe();
            for(int i=0;i<2;i++) {
                float h=81+22*i;
                Sweep(Vector3.back*s,.54f,new(23*s,h-21,12),new(43*s,h-9,14,14),
                    new(53*s,h+6,8,12),new(65*s,h+7,-6,6),new(72*s,h,-18));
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
        void Tail(int s,float y,float end) {
            float x=43*s,z=s==0?-48:-28;
            Bun(x,y,z,s==0?15:11);
            for(int i=-1;i<=1;i++) {
                float off=10*i,w=s==0?15:11;
                Back(Clamp(3+s*2+i,0,6),Max(y,106),end,1);
                Sweep(Vector3.left,.69f,new(x,y,z),
                    new(x+11*s+off*.41f,y-4,z-16,w*.67f),
                    new(x+19*s+off,y+13,z-28,w),
                    new(x+23*s+off,Lerp(y,end,.55f),z-28+6*i,w*.98f),
                    new(x+14*s+off,end-28,z-39+5*i,w*.74f),
                    new(x+25*s+off,end-15*Abs(i),z-29+8*i));
                if(i==0) Sweep(Vector3.left,.44f,new(x,y,z),
                    new(x+11*s,y-3,z-22,8),new(x+21*s,y+18,z-39,11),
                    new(x+27*s+6,Lerp(y,end,.58f),z-42,12),
                    new(x+17*s+3,end-26,z-48,9),new(x+25*s-11,end-10,z-40));
            }
        }
        void Braid() {
            // Bind each crossover to the same chain as its neighbours.
            Back(6,129,233,1);
            for(int i=0;i<7;i++) {
                float s=i%2==0?1:-1,x=38+i*3,y=123+i*13,z=-31-i*5;
                Sweep(Vector3.left,.84f,new(x-6*s,y,z),
                    new(x+2*s,y+9,z-3,12-i*.62f),new(x+6*s,y+16,z-7,10-i*.6f),
                    new(x-4*s,y+26,z-9));
            }
            Sweep(Vector3.left,.74f,new(58,211,-66),new(60,222,-70,9),new(57,234,-72,8),new(45,245,-68));
        }
    }
}
