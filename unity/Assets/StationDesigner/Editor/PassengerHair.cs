using System;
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
        // Preserves base c.r in [0.044, 0.155] (inkScalp match at light=0.18, y=85) and
        // feathered gloss glint in [0.165, 0.255] so both black hair and all 6 dyed shades
        // show crisp sculpted strand separation with a broken silky shimmer (no plastic band).
        const int RampWidth=768,RampHeight=256;
        Vector2Int ramp;
        int cut,hairStart,hairIndices;
        static Color InkHair(float y,float light) {
            float shade=.061f+.039f*light
                +.037f*SmoothStep(0,1,InverseLerp(.40f,.54f,light))
                +.028f*SmoothStep(0,1,InverseLerp(.70f,.84f,light));
            shade*=1-.20f*SmoothStep(0,1,InverseLerp(102,185,y));
            shade*=.92f+.08f*SmoothStep(0,1,InverseLerp(40,62,y));
            float dy=Abs(y-72f);
            float softHalo=1-SmoothStep(0,1,InverseLerp(1.8f,6.2f,dy));
            float coreGlint=1-SmoothStep(0,1,InverseLerp(.6f,2.4f,dy));
            float gloss=(.38f*softHalo+.62f*coreGlint)*SmoothStep(0,1,InverseLerp(.62f,.84f,light));
            shade+=.092f*gloss;
            return new Color(shade*.94f,shade,shade*1.19f+.022f+gloss*.028f,.5f);
        }
        void Hair() {
            Head();
            if(skipHairStrands) return;
            ramp=PaintPatch(RampWidth,RampHeight,(u,v)=>InkHair(256*u,v));
            hairStart=points.Count;
            hairIndices=indices.Count;
            Style();
        }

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

        // Control points are relative to the centreline (x=0 -> 157).
        // NOTE on front-view handedness: +x appears on VIEWER-RIGHT, -x appears on VIEWER-LEFT.
        readonly struct Guide {
            public readonly Vector3 p;
            public readonly float width;
            public Guide(float x,float y,float z,float radius=0) {
                p=new Vector3(x+157,y,z);
                width=radius;
            }
        }
        int lockIndex;
        float lockDepth;
        float lockHaloBias;

        // Minimum safe front-face Z clearance so lifted bangs never clip inside the forehead/nose.
        static float FaceFrontZ(float dx,float y) {
            float adx=Abs(dx);
            float rx,rz,zOff=0;
            if(y<=112) {
                float u=SmoothStep(0,1,InverseLerp(51,97,y));
                rx=Lerp(14f,47.8f,u);
                rz=Lerp(14f,50.2f,u);
            } else {
                float t=Clamp01((y-112)/52f),q=t*t;
                float rad=Sqrt(Max(0,1-q));
                rx=47.8f*rad;
                rz=49.5f*rad*(1-.30f*q);
                zOff=29f*q;
            }
            if(adx>=rx) return 0;
            return zOff+rz*Sqrt(Max(0,1-(adx/rx)*(adx/rx)));
        }

        Vector3 ApplyHatCompress(Vector3 p) {
            if(look==Look.Bomber || dutyHat || forceHatCompress) {
                float pressure=1-SmoothStep(0,1,InverseLerp(86,109,p.y));
                p.y=Max(p.y,55);
                var radial=new Vector2(p.x-157,p.z);
                radial=Vector2.Lerp(radial,Vector2.ClampMagnitude(radial,Min(55,28+.95f*(p.y-55))),pressure);
                p.x=157+radial.x;
                p.z=radial.y;
            }
            return p;
        }

        void Sweep(Vector3 across,float round,params Guide[] path) {
            int index=lockIndex++;
            float depthShade=lockDepth;
            float haloBias=lockHaloBias;
            // Sample >= 3 sections per span and >= 8 around each lock (>= 12 on round locks).
            int segments=(path.Length-1)*ScaledSub(5,3);
            int around=round>.6f?ScaledSub(32,12):ScaledSub(20,8);
            int start=points.Count;
            float last=-1,w=0;
            Vector3 centre=default,right=default,outward=default;
            bool roundTube=round>=.64f;
            float hash=Repeat(index*.6180339f+.17f,1f);
            float stagger=(hash-.5f)*10.5f+haloBias;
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
                    var k0=(a.p-2*b.p+c.p)*.10f;
                    var k1=(b.p-2*c.p+d.p)*.10f;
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
                float thick=roundTube?round:(face>=0?round:round*.56f);
                float ridge=roundTube?1f:(1f-.18f*side*side);
                Vector3 p=centre+w*(right*side+outward*(thick*face*ridge));
                // Keep front bangs cleanly outside the forehead without crushing sculpted crown/wave lift!
                if(across==Vector3.right && p.y>56 && p.y<148 && p.z>8) {
                    float minZ=FaceFrontZ(p.x-157,p.y)+2.2f;
                    if(p.z<minZ) p.z=minZ;
                }
                p=ApplyHatCompress(p);
                // Crisp anime lock-groove contrast (brighter convex lock centers, darker strand edges)
                // plus soft tip translucency lift so even black hair shows every sculpted layer clearly.
                float rootDepth=.84f+.16f*SmoothStep(0,1,InverseLerp(0f,.18f,v));
                float tipLift=.08f*SmoothStep(0,1,InverseLerp(.68f,1f,v));
                float groove=roundTube?0f:.22f*side*side;
                float light=(.45f+.52f*face-.08f*side-groove+tipLift+.036f*Sin(2.7f*index+.6f))*rootDepth;
                if(round>.6f) light=Max(light,.32f-.46f*face+.08f*side);
                light*=1f-.28f*depthShade;
                float dx=p.x-157;
                float slant=(index%2==0?1:-1)*3.2f*side;
                float notch=(index%2==0?1:-1)*3.5f*Max(0,1-Abs(side-.24f)*2.6f);
                float height=p.y+slant+notch+stagger-.0020f*dx*dx+depthShade*15f;
                if(standaloneHairRamp)
                    coords.Add(new Vector2(Clamp01(height/256),Clamp01(light)));
                else
                    coords.Add(new Vector2((ramp.x+ScaledTex(RampWidth)*Clamp01(height/256))/Size,
                                           (ramp.y+ScaledTex(RampHeight)*Clamp01(light))/Size));
                return p;
            }
            SurfaceGrid(ramp,RampWidth,RampHeight,around,segments,Surface);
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
            for(int row=0;row<=segments;row++) {
                int j=start+row*(around+1);
                float diameter=Vector3.Distance(points[j+around/4],points[j+3*around/4]);
                float line=SmoothStep(0,1,InverseLerp(.0002f,.024f,diameter));
                strandSeams.Add((j,j+around,1-.62f*line));
            }
        }

        // True flat curved anime bangs sheet with razor-sharp analytical V-notches (F08, F10).
        // Outward-wound closed thin shell: u in [0,0.5] front face (-X -> +X), [0.5,1] inner back face (+X -> -X).
        void BangsSheet(float topY,float halfX,float[] slitCenters,float[] slitWidths,float[] slitDepths,float baseEndY,float archEdge) {
            Fringe();
            int nx=ScaledSub(64,28);
            if(nx%2==1) nx++;
            int ny=ScaledSub(18,7);
            int start=points.Count;
            Vector3 Surface(float u,float v) {
                bool front=u<=.5f;
                float s=front?Lerp(-1f,1f,u*2f):Lerp(1f,-1f,(u-.5f)*2f);
                float x=s*halfX;
                // Compute razor-clean bottom hem with narrow triangular V-notches!
                float yBot=baseEndY+archEdge*s*s;
                for(int k=0;k<slitCenters.Length;k++) {
                    float d=Abs(x-slitCenters[k])/slitWidths[k];
                    if(d<1f) yBot-=slitDepths[k]*(1f-d);
                }
                // Smooth seamless dome-to-forehead arch starting right at crown top (z=0 -> z=54.5).
                float y=Lerp(topY,yBot,v);
                float edge=x*x;
                float dome=Sin(Min(1f,v*1.85f)*PI*.5f);
                float zFront=(55.2f-edge*.0102f)*dome;
                float xCurve=x*Lerp(.16f,1f,SmoothStep(0,1,InverseLerp(0f,.46f,v)));
                // Watertight tapered razor edge at both sides (|s|->1) and bottom hem (v->1).
                float edgePinch=SmoothStep(0,1,InverseLerp(1f,.86f,Abs(s)));
                float hemPinch=SmoothStep(0,1,InverseLerp(1f,.88f,v))*SmoothStep(0,1,InverseLerp(0f,.12f,v));
                float thick=front?0f:-3.2f*edgePinch*hemPinch;
                float z=zFront+thick;
                Vector3 p=new Vector3(157f+xCurve,y,z);
                if(front && p.y>56 && p.y<145) {
                    float minZ=FaceFrontZ(p.x-157,p.y)+2.2f;
                    if(p.z<minZ) p.z=minZ;
                }
                p=ApplyHatCompress(p);
                // Subtle vertical hair-strand shading grooves & staggered silky halo across the sheet!
                float strandWave=Sin(s*24f)*.055f+Sin(s*47f+1.2f)*.030f;
                float slitShade=0f;
                for(int k=0;k<slitCenters.Length;k++) {
                    float d=Abs(x-slitCenters[k])/(slitWidths[k]*1.7f);
                    if(d<1f) slitShade+=.12f*(1f-d);
                }
                float tipLift=.10f*SmoothStep(0,1,InverseLerp(.70f,1f,v));
                float light=(front?.82f:.34f)+strandWave-slitShade+tipLift;
                light*=.86f+.14f*SmoothStep(0,1,InverseLerp(0f,.20f,v));
                float haloWave=4.2f*Sin(s*9.5f)+2.4f*Cos(s*19f);
                float height=p.y+haloWave-.0022f*xCurve*xCurve+(front?0f:16f);
                if(standaloneHairRamp)
                    coords.Add(new Vector2(Clamp01(height/256),Clamp01(light)));
                else
                    coords.Add(new Vector2((ramp.x+ScaledTex(RampWidth)*Clamp01(height/256))/Size,
                                           (ramp.y+ScaledTex(RampHeight)*Clamp01(light))/Size));
                return p;
            }
            SurfaceGrid(ramp,RampWidth,RampHeight,nx,ny,Surface);
            for(int j=0;j<coords.Count;j++) uv[start+j]=coords[j];
            coords.Clear();
            // Taper outline smoothly along the razor bottom fringe edge so it stays crisp and fine.
            for(int row=0;row<=ny;row++) {
                int j=start+row*(nx+1);
                float taper=row==ny?.72f:row==ny-1?.55f:.38f;
                strandSeams.Add((j,j+nx,taper));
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
            lockDepth=0;
            lockHaloBias=0;
            bool female=profile is Body.Woman or Body.Girl;
            if(female) {
                switch(cut) {
                    case 0: // F01 Silk curtains (Ref: A Study in Bloom Long Hair)
                        FullLongBack(246,topY:38,sideW:60,wave:12f,flare:18f);
                        F01_StudyInBloomFront();
                        break;
                    case 1: // F02 Tulip bob (Ref: Unfussed)
                        F02_UnfussedBob();
                        break;
                    case 2: // F03 High cascade (Ref: Boundless Resolve Long Hair)
                        CrownCap(142,topY:40,sideW:55,flare:0,tight:true);
                        F03_BoundlessResolvePonytail();
                        break;
                    case 3: // F04 Flipped layers (Ref: Orange Passion Mid-length Hair)
                        F04_OrangePassionLob();
                        break;
                    case 4: // F05 Half-up waves (Ref: Polyphonic Variations Long Hair)
                        FullLongBack(244,topY:38,sideW:59,wave:4f,flare:16f);
                        F05_PolyphonicHalfUp();
                        break;
                    case 5: // F06 Side pixie (Ref: Fervent Fighter Short Hair)
                        F06_FerventFighterPixie();
                        break;
                    case 6: // F07 Low chignon (Ref: Fireflies of Hope Long Hair)
                        CrownCap(146,topY:39,sideW:57,flare:2,tight:false);
                        F07_FirefliesSideChignon();
                        break;
                    case 7: // F08 Princess fringe (Ref: Long Hair With Bangs)
                        FullLongBack(248,topY:39,sideW:58,wave:1.2f,flare:6f);
                        F08_LongHairWithBangs();
                        break;
                    case 8: // F09 Low ponytail (Ref: Gentle Ponytail)
                        CrownCap(146,topY:39,sideW:57,flare:0,tight:false);
                        F09_GentlePonytail();
                        break;
                    case 9: // F10 Side braid (Ref: Autumn Veins Long Hair — twin front-draping braids!)
                        CrownCap(148,topY:39,sideW:57,flare:0,tight:false);
                        F10_AutumnVeinsBraids();
                        break;
                }
            } else {
                switch(cut) {
                    case 0: // M01 Side part (Ref: Side Part)
                        CrownCap(152,topY:39,sideW:56,flare:5,tight:false);
                        M01_SidePart();
                        break;
                    case 1: // M02 Tousled crop (Ref: Everyday Short Hair)
                        CrownCap(152,topY:38,sideW:56,flare:4,tight:false);
                        M02_EverydayShort();
                        break;
                    case 2: // M03 Centre wings (Ref: Offbeat District Short Hair)
                        CrownCap(156,topY:35,sideW:60,flare:9,tight:false);
                        M03_OffbeatDistrict();
                        break;
                    case 3: // M04 Long sweep (Ref: Boundless Resolve Short Hair)
                        CrownCap(164,topY:38,sideW:58,flare:14,tight:false);
                        M04_BoundlessResolveShort();
                        break;
                    case 4: // M05 Textured quiff (Ref: Hedgehog)
                        TightFade(138,topY:47,sideW:49.5f);
                        M05_HedgehogQuiff();
                        break;
                    case 5: // M06 Wolf cut (Ref: Wildpeak Echoes Short Hair)
                        M06_WildpeakWolf();
                        break;
                    case 6: // M07 Tapered crop (Ref: Grounded)
                        CrownCap(148,topY:37,sideW:57,flare:5,tight:false);
                        M07_GroundedCrop();
                        break;
                    case 7: // M08 Round crop (Ref: White Flash Short Hair)
                        CrownCap(160,topY:38,sideW:58,flare:6,tight:false);
                        M08_WhiteFlashShort();
                        break;
                    case 8: // M09 Spiky crop (Ref: Spikey Hair)
                        TightFade(136,topY:46,sideW:49f);
                        M09_SpikeyCrew();
                        break;
                    case 9: // M10 Comma part (Ref: Sun-Veiled Stealth Short Hair)
                        CrownCap(154,topY:36,sideW:59,flare:7,tight:false);
                        M10_SunVeiledStealth();
                        break;
                }
            }
        }

        void Front(float round,params Guide[] path)=>Sweep(Vector3.right,round,path);

        // =====================================================================
        // Voluminous Anime Crown & Back Shells (true anime crown lift y=35..40!)
        // =====================================================================

        // Close-cropped angular fade undercut (M05 Hedgehog, M09 Spikey Hair).
        void TightFade(float napeEnd,float topY,float sideW) {
            Attach("Head");
            lockDepth=.48f;
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.22f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float h=napeEnd-12*t*t;
                Sweep(axis,.28f,
                    new(0,topY,-2),
                    new(25*s,topY+8,-26*c,11),
                    new((sideW-6)*s,75,-45*c,13.5f),
                    new(sideW*s,97,-50*c,13.5f),
                    new((sideW-2)*s,115,-47*c,11.5f),
                    new((sideW-9)*s,h-8,-39*c,7.5f),
                    new((sideW-18)*s,h,-29*c,1.2f));
            }
            // Crisp tapered sideburns down in front of the ears
            foreach(int s in new[]{-1,1}) {
                var axis=Vector3.back*s;
                Sweep(axis,.26f,
                    new(18*s,topY+6,4),
                    new((sideW-8)*s,70,12,9.5f),
                    new(sideW*s,90,14,11.5f),
                    new(sideW*s,108,10,8.8f),
                    new((sideW-3)*s,122,4,4.2f),
                    new((sideW-6)*s,131,0));
            }
            lockDepth=0;
        }

        // Voluminous anime short-to-medium crown + layered nape (used by M01-M04, M07-M08, M10, F03, F07, F09, F10).
        void CrownCap(float end,float topY,float sideW,float flare,bool tight) {
            float wBase=tight?14.5f:16.0f;
            float backZ=sideW-1.5f;
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.27f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float x=sideW*s,z=-backZ*c;
                float h=Max(140,end)-6*t*t+3*Sin(3.5f*i);
                float lift=flare*Max(.18f,Abs(t));
                Back(i+3,116,h,.26f);
                lockDepth=Abs(i)%2==1?.30f:0f;
                Sweep(axis,.36f,
                    new(0,topY,0),
                    new(28*s,topY+10,-28*c,12.5f),
                    new((sideW-7)*s,72,-(backZ-7)*c,wBase),
                    new(x,97,z,wBase+.8f),
                    new(.98f*x,118,.97f*z,14.5f),
                    new(.90f*x+s*lift*.4f,h-12,.88f*z-c*lift*.3f,10.0f),
                    new(.78f*x+s*lift,h,.76f*z-c*lift,1.5f));
            }
            lockDepth=0;
            // Side crown volume wrapping around temples so front view has real fluffy anime width!
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,112,end,.24f);
                var axis=Vector3.back*s;
                Sweep(axis,.34f,
                    new(14*s,topY+4,5),
                    new((sideW-14)*s,topY+20,10,12.5f),
                    new(sideW*s,88,11,15.0f),
                    new((sideW+1)*s,112,4,13.5f),
                    new((sideW-2+flare*.35f)*s,132,-6,9.0f),
                    new((sideW-8+flare*.9f)*s,Min(end,148),-16));
                if(end>148 || flare>5) {
                    // Visible tapered nape wisps framing the sides of the neck from front view!
                    Sweep(axis,.30f,
                        new(30*s,68,-10),
                        new((sideW-2)*s,96,-12,11.5f),
                        new((sideW+1)*s,122,-18,10.5f),
                        new((sideW-1+flare*.55f)*s,end-10,-22,6.5f),
                        new((sideW-6+flare*1.1f)*s,end+4,-18));
                }
            }
        }

        // Wide billowing long back hair framing BOTH sides of the neck & shoulders cleanly (F01, F05, F08).
        void FullLongBack(float end,float topY,float sideW,float wave,float flare) {
            // 1. Wide continuous inner curtain
            lockDepth=.54f;
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.28f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float x=sideW*s,z=-(sideW-1)*c;
                float h=end-6*t*t+3*Sin(3.5f*i);
                float rear=Max(0,end-152)*.18f;
                float reach=(h-114)*.40f;
                float w1=wave*Sin(2.0f*i+.5f);
                Back(i+3,113,h,1);
                Sweep(axis,.36f,
                    new(0,topY,0),
                    new(28*s,topY+11,-28*c,12.5f),
                    new((sideW-6)*s,72,-(sideW-7)*c,16.0f),
                    new(x,100,z,16.5f),
                    new(x+w1*.4f+s*flare*.25f,112+reach,z-rear*.38f,16.0f),
                    new(x+w1+s*flare*.65f,h-22,z-rear,13.5f),
                    new(x+w1*.5f+s*flare*.90f,h-7,z-rear-c*flare*.35f,8.5f),
                    new(x+w1*.2f+s*flare,h,z-rear-c*flare*.6f,2.8f));
            }
            // 2. Sculpted outer hero wave ribbons
            lockDepth=0;
            for(int i=-2;i<=2;i++) {
                float a=i*.48f,s=Sin(a),c=-Cos(a);
                float tip=end-10+6*Sin(2.3f*i+1.0f);
                float wv=wave*(i%2==0?1f:-1f);
                Back(i+3,113,end,1);
                Sweep(new Vector3(c,0,-s),.30f,
                    new(0,topY+1,-2),
                    new(34*s,topY+16,34*c,10.0f),
                    new((sideW-2)*s,86,(sideW-1)*c,13.5f),
                    new(sideW*s+wv*.35f,122,sideW*c-3,13.5f),
                    new((sideW+flare*.35f)*s-wv*.45f,Lerp(122,tip,.56f),(sideW+3)*c-10,12.0f),
                    new((sideW+flare*.75f)*s+wv*.55f,tip-14,(sideW+4)*c-15,7.0f),
                    new((sideW+flare*.95f)*s+wv*.2f,tip,(sideW+2)*c-14));
            }
            // 3. Wide front-visible side curtain behind the neck/collarbone!
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,110,end,1);
                var axis=Vector3.back*s;
                Sweep(axis,.32f,
                    new(14*s,topY+4,5),
                    new((sideW-12)*s,topY+22,10,12.5f),
                    new(sideW*s,92,9,15.0f),
                    new((sideW+3)*s,126,2,14.5f),
                    new((sideW+5+flare*.4f)*s,164,-5,13.5f),
                    new((sideW+7+flare*.8f)*s,end-22,-10,9.5f),
                    new((sideW+8+flare)*s,end-4,-10));
            }
        }

        // =====================================================================
        // MALE HAIRSTYLES (M01 - M10) — Matched 1:1 to Silhouette & Parting Refs
        // =====================================================================

        // M01 — Ref: Side Part (part on viewer-right +x, lush wave sweeping left with temple wing!)
        void M01_SidePart() {
            Fringe();
            // Short side (viewer-right, +x) sweeping cleanly back off the forehead with a soft cheek tip
            Front(.28f,
                new(16,40,12),
                new(34,54,33,11.5f),
                new(49,78,39,12.5f),
                new(55,102,30,8.5f),
                new(53,124,18));
            Front(.26f,
                new(17,42,19),
                new(26,61,44,8.2f),
                new(38,83,47,8.5f),
                new(47,104,38,5.0f),
                new(51,119,28));
            // Wide sweeping side (sweeping from viewer-right +15 across forehead toward viewer-left -x!)
            // Elevated billowy wave arch rising to y=39, dipping gently across brow, flicking OUTWARD at temple!
            Front(.30f,
                new(14,39,13),
                new(-4,48,37,13.0f),
                new(-28,67,48,14.5f),
                new(-48,89,42,12.0f),
                new(-58,108,30,7.5f),
                new(-64,120,20));
            Front(.27f,
                new(13,43,20),
                new(-2,59,48,10.0f),
                new(-21,79,53,11.0f),
                new(-39,97,46,8.0f),
                new(-52,113,34,4.2f),
                new(-59,122,26));
            // Delicate inner forehead-skimming wave creating the curved arch above the brow
            Front(.24f,
                new(6,52,32),
                new(-10,73,53,7.2f),
                new(-26,90,51,6.5f),
                new(-40,104,44));
            // Soft outer cheek/temple bridge on both sides
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.45f,0,-.89f*s);
                Sweep(axis,.28f,
                    new(18*s,44,8),
                    new(44*s,68,20,10.5f),
                    new(54*s,95,21,11.0f),
                    new(52*s,116,22,6.5f),
                    new((s<0?-58:52),130,24));
            }
        }

        // M02 — Ref: Everyday Short Hair (long razor-pointed diagonal layered bangs sweeping viewer-left -> right!)
        void M02_EverydayShort() {
            Fringe();
            // 7 sleek curved scythe-shaped strands ALL sweeping smoothly viewer-left -> viewer-right (+x) with razor points!
            float[] xTop={-38,-28,-17,-6,6,19,32};
            float[] xTip={-46,-26,-8,10,24,39,50};
            float[] yTip={124,116,120,117,119,116,122};
            float[] ws={10.5f,10.0f,11.0f,10.5f,10.5f,10.0f,10.5f};
            for(int i=0;i<xTop.Length;i++) {
                float xt=xTop[i],xb=xTip[i],yb=yTip[i],w=ws[i];
                float xm=Lerp(xt,xb,.48f);
                float edge=xm*xm*.0018f;
                float zM=54.5f-edge*3.4f;
                Front(.26f,
                    new(-14+i*3.5f,38.5f,10),
                    new(Lerp(xt,xm,.4f),54,37-edge*4,w*.88f),
                    new(xm,79,zM,w),
                    new(Lerp(xm,xb,.68f),yb-14,zM-.5f,w*.62f),
                    new(xb,yb,zM-3.5f));
            }
            // Extra fine diagonal foreground wisp sweeping cleanly across the center brow
            Front(.22f,
                new(-14,42,18),
                new(-6,68,52,6.2f),
                new(6,96,54,5.5f),
                new(19,117,51));
            // Sleek tapered ear-framing side tufts
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.45f,0,-.89f*s);
                Sweep(axis,.28f,
                    new(18*s,43,8),
                    new(45*s,68,20,10.5f),
                    new(55*s,95,22,11.0f),
                    new(52*s,118,24,6.5f),
                    new(46*s,135,28));
            }
        }

        // M03 — Ref: Offbeat District Short Hair (big fluffy M-arch crown + airy comma bangs + playful side wings!)
        void M03_OffbeatDistrict() {
            Fringe();
            foreach(int s in new[]{-1,1}) {
                // Tall bouncy M-arch outer wing rising to y=34, flaring dramatically past the temple!
                Front(.30f,
                    new(0,41,12),
                    new(17*s,37,35,12.5f),
                    new(36*s,58,47,14.0f),
                    new(52*s,86,41,11.5f),
                    new(62*s,109,28,7.0f),
                    new(68*s,118,16));
                // Dramatic curved comma bang arching high then curving INWARD down to eye level (y=114)!
                Front(.27f,
                    new(s*2,42,18),
                    new(14*s,46,44,10.0f),
                    new(27*s,72,54,11.0f),
                    new(30*s,98,53,8.0f),
                    new(19*s,115,50));
                // Playful wispy inner feather framing the airy forehead diamond
                Front(.23f,
                    new(s*3,49,28),
                    new(11*s,71,53,5.8f),
                    new(14*s,93,54,5.2f),
                    new(8*s,108,52));
                // Fluffy outward-flicked ear wing & tousled crown tuft
                var axis=new Vector3(.42f,0,-.91f*s);
                Sweep(axis,.28f,
                    new(16*s,37,6),
                    new(44*s,60,18,11.5f),
                    new(58*s,89,18,11.5f),
                    new(62*s,112,18,7.0f),
                    new(69*s,124,14));
                Sweep(axis,.25f,
                    new(38*s,72,22),
                    new(52*s,99,24,8.0f),
                    new(52*s,122,26,5.2f),
                    new(45*s,138,30));
            }
        }

        // M04 — Ref: Boundless Resolve Short Hair (wide outward-flared bell curtains at jaw level!)
        void M04_BoundlessResolveShort() {
            Fringe();
            foreach(int s in new[]{-1,1}) {
                // Iconic wide sweeping bell/wing curtain curving smoothly OUTWARD past the cheek to x=±64!
                Front(.30f,
                    new(0,41,12),
                    new(18*s,48,35,12.5f),
                    new(38*s,74,45,14.5f),
                    new(53*s,104,38,12.5f),
                    new(62*s,126,28,8.5f),
                    new(69*s,138,18));
                // Inner softer curtain framing the outer brow and flaring softly outward at cheekbone
                Front(.26f,
                    new(s*2,42,18),
                    new(14*s,55,44,9.8f),
                    new(28*s,81,52,11.0f),
                    new(40*s,108,45,8.5f),
                    new(50*s,128,36,5.0f),
                    new(58*s,140,28));
                // Delicate nose-bridge center wisp (asymmetric like ref)
                if(s==1) {
                    Front(.22f,
                        new(1,47,26),
                        new(5,72,53,6.2f),
                        new(6,98,54,5.4f),
                        new(1,116,52));
                } else {
                    Front(.22f,
                        new(-3,48,26),
                        new(-12,73,53,5.8f),
                        new(-16,96,53,5.0f),
                        new(-11,110,51));
                }
                // Flared lower cheek-to-nape wing giving the bold A-line male bob silhouette!
                var axis=new Vector3(.40f,0,-.92f*s);
                Sweep(axis,.28f,
                    new(22*s,46,6),
                    new(47*s,74,14,11.5f),
                    new(57*s,104,12,11.5f),
                    new(61*s,128,12,8.0f),
                    new(68*s,146,8));
            }
        }

        // M05 — Ref: Hedgehog (tall jagged asymmetric spiky swept-up quiff over crisp tight fade!)
        void M05_HedgehogQuiff() {
            Fringe();
            // Core spiky lifted crown body tapering smoothly into the back crown (no round bump!)
            float[] xs={-28,-17,-6,5,16,27};
            float[] topY={46,37,33,34,39,47};
            float[] backY={50,45,42,43,46,51};
            float[] ws={9.0f,10.0f,10.5f,10.2f,9.8f,8.8f};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],edge=x*x*.0026f;
                float zF=46.5f-edge*4.5f;
                Sweep(Vector3.left,.40f,
                    new(x*.92f,83-edge*1.8f,zF),
                    new(x*.96f,63,zF+3.5f,ws[i]*.82f),
                    new(x*.92f,topY[i]+5,zF-7,ws[i]),
                    new(x*.84f,backY[i],4-edge*2.5f,ws[i]*.90f),
                    new(x*.72f,backY[i]+9,-24,ws[i]*.72f),
                    new(x*.56f,69,-42,ws[i]*.42f),
                    new(x*.42f,82,-48));
            }
            // 7 tall crisp jagged upward-pointing spikes rising to y=28..42 (signature Hedgehog silhouette!)
            float[] sxs={-27,-18,-9,0,9,18,26};
            float[] sy={43,35,30,28,31,36,44};
            float[] sw={6.2f,6.8f,7.2f,7.4f,7.0f,6.6f,6.0f};
            float[] lean={-3,-1.5f,1,2.5f,3,2,4};
            for(int i=0;i<sxs.Length;i++) {
                float x=sxs[i],z=44.5f-x*x*.0095f;
                Sweep(Vector3.left,.34f,
                    new(x*.96f,81,z),
                    new(x+lean[i]*.4f,60,z+5.5f,sw[i]),
                    new(x+lean[i]*.8f,sy[i]+8,z+2.0f,sw[i]*.68f),
                    new(x+lean[i],sy[i],z-5.0f));
            }
            // Secondary mid-crown jagged spikes for rich 3/4 & side profile!
            float[] cxs={-16,-5,6,17};
            float[] cys={38,32,33,39};
            for(int i=0;i<cxs.Length;i++) {
                float x=cxs[i];
                Sweep(Vector3.left,.34f,
                    new(x*.90f,62,22-x*x*.008f),
                    new(x*.92f,46,16-x*x*.008f,6.5f),
                    new(x*.95f+2,cys[i],6-x*x*.008f));
            }
        }

        // M06 — Ref: Wildpeak Echoes Short Hair (wide lush shaggy wolf cut + long eye-covering bangs + flared wolf wings!)
        void M06_WildpeakWolf() {
            // 1. Wide lush shaggy wolf back framing both sides of the neck cleanly in front view!
            lockDepth=.48f;
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.26f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float h=182-12*t*t+4*Sin(3*i);
                Back(i+3,115,h,.70f);
                Sweep(axis,.35f,
                    new(0,38,0),
                    new(28*s,49,-28*c,12.5f),
                    new(51*s,74,-50*c,16.0f),
                    new(58*s,100,-56*c,16.5f),
                    new(56*s,128,-52*c,15.0f),
                    new(55*s+s*8,h-16,-51*c-6,12.0f),
                    new(60*s+s*14,h,-53*c-10,3.2f));
            }
            lockDepth=0;
            // Feathered lighter outer wolf layers
            for(int i=-2;i<=2;i++) {
                float t=i/2f,a=.95f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float h=178-8*t*t+5*Sin(2.7f*i);
                Back(Clamp(i+3,0,6),116,h,.72f);
                Sweep(axis,.28f,
                    new(26*s,64,-32*c),
                    new(52*s,98,-52*c,11.5f),
                    new(54*s,128,-51*c,10.5f),
                    new(56*s+s*8,h-12,-52*c-6,6.5f),
                    new(62*s+s*14,h,-54*c-10));
            }
            // Wide outward-flaring shaggy cheek & jaw wings (iconic Wildpeak silhouette!)
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,114,168,.55f);
                var axis=Vector3.back*s;
                Sweep(axis,.32f,
                    new(16*s,42,5),
                    new(48*s,68,8,13.0f),
                    new(60*s,98,4,14.0f),
                    new(63*s,128,-2,12.0f),
                    new(68*s,150,-8,7.5f),
                    new(74*s,166,-12));
                var fax=new Vector3(.42f,0,-.91f*s);
                Fringe();
                Sweep(fax,.28f,
                    new(22*s,45,10),
                    new(50*s,76,20,11.5f),
                    new(58*s,110,20,10.5f),
                    new(55*s,138,24,6.5f),
                    new(48*s,156,30));
            }
            // Long shaggy eye-covering layered bangs with crisp sharp pointed tips (y=118..126!)
            Fringe();
            float[] xs={-38,-25,-12,0,12,25,38};
            float[] ws={10.5f,10.0f,10.8f,10.2f,10.8f,10.0f,10.5f};
            float[] hs={124,119,126,122,127,118,125};
            float[] dr={-6,5,-4,6,-5,5,7};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],edge=x*x*.0018f;
                float z=54.5f-edge*3.3f;
                Front(.26f,
                    new(x*.12f,39,11),
                    new(x*.58f,56,37-edge*4.5f,ws[i]*.88f),
                    new(x*.94f,82,z-1.5f,ws[i]),
                    new(x+dr[i]*.5f,hs[i]-15,z,ws[i]*.62f),
                    new(x+dr[i],hs[i],z-3.5f));
            }
        }

        // M07 — Ref: Grounded (fluffy tousled crown + angled soft pointed bangs + playful right ear-flick!)
        void M07_GroundedCrop() {
            Fringe();
            // Fluffy angled layered bangs sweeping gently viewer-right -> viewer-left (-x) with crisp pointed tips!
            float[] xTop={-34,-20,-6,8,22,35};
            float[] xTip={-44,-26,-11,4,17,32};
            float[] yTip={114,108,113,109,112,107};
            float[] ws={10.2f,11.0f,11.2f,10.8f,10.8f,10.2f};
            for(int i=0;i<xTop.Length;i++) {
                float xt=xTop[i],xb=xTip[i],yb=yTip[i],w=ws[i];
                float xm=Lerp(xt,xb,.45f),edge=xm*xm*.0018f;
                float zM=54.2f-edge*3.3f;
                Front(.27f,
                    new(xt*.20f,37.5f,11),
                    new(Lerp(xt,xm,.45f),53,37-edge*4,w*.88f),
                    new(xm,78,zM,w),
                    new(Lerp(xm,xb,.65f),yb-12,zM-.5f,w*.62f),
                    new(xb,yb,zM-3.5f));
            }
            // Fluffy crown top tuft adding tousled height
            Front(.26f,
                new(6,36,8),
                new(-14,45,30,10.5f),
                new(-34,63,38,9.5f),
                new(-48,80,32));
            // Clean tapered cheek/ear locks + signature playful outward cowlick flick on viewer-right (+x)!
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.45f,0,-.89f*s);
                Sweep(axis,.28f,
                    new(18*s,42,8),
                    new(45*s,67,20,10.5f),
                    new(55*s,94,21,10.8f),
                    new(52*s,116,23,6.2f),
                    new(46*s,130,27));
            }
            // Signature playful outward ear-flick on viewer-right (+x) matching Grounded ref!
            Sweep(Vector3.back,.28f,
                new(34,64,-4),
                new(53,88,-4,9.5f),
                new(60,106,-8,7.5f),
                new(68,114,-10));
        }

        // M08 — Ref: White Flash Short Hair (long silky razor-pointed straight-wispy bangs + layered cheek/nape!)
        void M08_WhiteFlashShort() {
            Fringe();
            // 8 sleek long tapered razor-pointed bangs reaching eye level (y=114..122) with airy V-slits!
            float[] xs={-38,-27,-16,-5,5,16,27,38};
            float[] ws={9.8f,9.2f,9.6f,8.8f,9.4f,9.0f,9.5f,9.8f};
            float[] hs={124,117,122,115,121,116,120,125};
            float[] dr={-4,2,-2,3,-2,2,-2,4};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],edge=x*x*.0018f;
                float z=54.5f-edge*3.3f;
                Front(.25f,
                    new(x*.12f,38.5f,11),
                    new(x*.56f,55,37-edge*4.5f,ws[i]*.86f),
                    new(x*.93f,81,z-1.5f,ws[i]),
                    new(x+dr[i]*.4f,hs[i]-15,z,ws[i]*.58f),
                    new(x+dr[i],hs[i],z-3.5f));
            }
            // Long sleek tapered cheek-framing locks hugging the face down to jaw (y=148)
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.45f,0,-.89f*s);
                Sweep(axis,.28f,
                    new(18*s,43,8),
                    new(45*s,68,20,11.0f),
                    new(56*s,97,21,11.5f),
                    new(54*s,126,23,7.5f),
                    new(46*s,148,29));
            }
        }

        // M09 — Ref: Spikey Hair (clean flat-topped angular crew/buzz fade with short crisp spiky top edge!)
        void M09_SpikeyCrew() {
            Attach("Head");
            // Sleek flat-topped angular crew dome hugging tightly (y=44..47, square-ish crisp forehead corners!)
            lockDepth=.22f;
            for(int i=-2;i<=2;i++) {
                float x=16*i,edge=i*i;
                Sweep(Vector3.left,.30f,
                    new(x*.82f,81-edge*.8f,44.5f-edge*3.2f),
                    new(x*.88f,63-edge*.5f,37-edge*2.8f,10.5f),
                    new(x*.88f,46.5f+edge*.7f,12-edge*1.8f,11.2f),
                    new(x*.80f,48.5f+edge*.9f,-18,10.5f),
                    new(x*.60f,65,-41,6.5f),
                    new(x*.46f,80,-47));
            }
            lockDepth=0;
            // Crisp row of short jagged crew-cut spikes across the flat top edge (y=41..46 — low & athletic!)
            float[] xs={-30,-21,-12,-3,6,15,24,31};
            float[] tipsY={50,45,42.5f,41.5f,42f,43.5f,46,51};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],z=43.5f-x*x*.009f;
                float lean=(i%2==0?1.8f:-1.8f);
                Sweep(Vector3.left,.34f,
                    new(x*.92f,78,z),
                    new(x*.96f,58,z+2.8f,5.2f),
                    new(x+lean,tipsY[i],z-1.5f));
            }
            // Subtle short mid-crown spikes keeping the flat angular silhouette crisp in 3/4 and side view
            float[] cxs={-18,-6,6,18};
            for(int i=0;i<cxs.Length;i++) {
                float x=cxs[i];
                Sweep(Vector3.left,.32f,
                    new(x*.90f,58,18-x*x*.008f),
                    new(x*.92f,48,12-x*x*.008f,5.2f),
                    new(x*.94f,42.5f+Abs(x)*.16f,2-x*x*.008f));
            }
        }

        // M10 — Ref: Sun-Veiled Stealth Short Hair (fluffy high M-arch dome + delicate split comma bangs + ear wings!)
        void M10_SunVeiledStealth() {
            Fringe();
            foreach(int s in new[]{-1,1}) {
                // High fluffy arched dome framing the neat center forehead keyhole
                Front(.28f,
                    new(s*1.5f,40,14),
                    new(14*s,46,42,9.8f),
                    new(23*s,73,53,10.8f),
                    new(22*s,97,53,7.6f),
                    new(12*s,113,50));
                // Mid layered diagonal comma ribbon
                Front(.27f,
                    new(s*2,39,12),
                    new(22*s,51,38,10.8f),
                    new(37*s,78,46,11.5f),
                    new(40*s,101,42,7.8f),
                    new(32*s,117,37));
                // Outer brow/temple curtain flaring slightly past the ear
                Front(.27f,
                    new(s*4,40,10),
                    new(30*s,56,31,11.0f),
                    new(48*s,81,36,11.5f),
                    new(54*s,105,30,7.2f),
                    new(57*s,122,22));
                // Delicate inner keyhole wisp
                Front(.22f,
                    new(s*2,50,28),
                    new(8*s,74,53,5.0f),
                    new(9*s,95,54,4.4f),
                    new(5*s,109,52));
                // Fluffy side ear-framing locks
                var axis=new Vector3(.44f,0,-.90f*s);
                Sweep(axis,.28f,
                    new(20*s,43,7),
                    new(47*s,68,18,11.0f),
                    new(57*s,95,18,11.0f),
                    new(56*s,120,20,6.8f),
                    new(50*s,138,26));
            }
        }

        // =====================================================================
        // FEMALE HAIRSTYLES (F01 - F10) — Matched 1:1 to Silhouette & Parting Refs
        // =====================================================================

        // F01 — Ref: A Study in Bloom Long Hair (billowy M-arch curtain + lush S-waves draping over both shoulders!)
        void F01_StudyInBloomFront() {
            Fringe();
            foreach(int s in new[]{-1,1}) {
                float off=s==1?2f:-2f;
                // Tall billowy S-wave curtain arching high above forehead (y=37), billowing at cheek, then curving gracefully!
                Front(.30f,
                    new(off,42,13),
                    new(off+18*s,41,36,12.5f),
                    new(37*s,67,47,14.0f),
                    new(52*s,102,40,12.0f),
                    new(50*s,136,34,9.5f),
                    new(45*s,166,34,5.5f),
                    new(54*s,190,32));
                // Inner delicate S-curling cheekbone wave opening a heart-shaped forehead arch
                Front(.25f,
                    new(off+s*2,44,18),
                    new(off+14*s,55,43,8.2f),
                    new(29*s,82,50,9.0f),
                    new(41*s,110,44,7.5f),
                    new(42*s,138,39,5.0f),
                    new(37*s,158,37));
                // Lush cascading S-wave locks draping FORWARD over the shoulders & collarbones!
                Back(3+3*s,116,240,.88f);
                var axis=new Vector3(.35f,0,-.94f*s);
                Sweep(axis,.34f,
                    new(16*s,41,6),
                    new(43*s,65,16,12.5f),
                    new(57*s,98,17,14.0f),
                    new(60*s,134,11,13.5f),
                    new(54*s,168,18,12.5f),
                    new(66*s,202,22,10.0f),
                    new(58*s,228,26,5.5f),
                    new(70*s,244,24));
                Sweep(axis,.28f,
                    new(36*s,76,18),
                    new(53*s,114,20,9.5f),
                    new(51*s,154,23,9.0f),
                    new(60*s,192,26,7.0f),
                    new(54*s,222,29));
            }
        }

        // F02 — Ref: Unfussed (sleek rounded glossy tulip bob curving inward under chin + curved feathery bangs!)
        void F02_UnfussedBob() {
            // Smooth full glossy dome bob back
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.26f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float x=58*s,z=-57*c;
                float h=166-4*t*t;
                Back(i+3,115,h,.34f);
                lockDepth=Abs(i)%2==1?.22f:0f;
                Sweep(axis,.36f,
                    new(0,38,0),
                    new(29*s,48,-29*c,13.0f),
                    new(51*s,73,-50*c,16.5f),
                    new(x,100,z,17.0f),
                    new(x*1.03f,128,z*1.01f,16.0f),
                    new(x*.92f,h-12,z*.88f,13.0f),
                    new(x*.76f,h,z*.72f,5.5f));
            }
            lockDepth=0;
            // Curved tulip-petal cheek sheets hugging smoothly inward around the jawline to sharp tapered chin tips!
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,112,166,.34f);
                var bax=Vector3.back*s;
                Sweep(bax,.34f,
                    new(14*s,42,5),
                    new(45*s,64,10,13.0f),
                    new(59*s,93,10,16.0f),
                    new(61*s,124,6,15.0f),
                    new(54*s,148,10,11.5f),
                    new(43*s,167,20,3.2f));
                Fringe();
                var fax=new Vector3(.42f,0,-.91f*s);
                Sweep(fax,.30f,
                    new(12*s,41,8),
                    new(42*s,62,21,12.0f),
                    new(56*s,91,25,14.0f),
                    new(57*s,122,24,13.0f),
                    new(49*s,148,28,9.0f),
                    new(37*s,168,36));
            }
            // Curved feathery wispy bangs arching gently across brow with ONE off-center parting slit (ZERO blunt shelf!)
            Fringe();
            float[] xs={-36,-22,-8,6,21,35};
            float[] ws={10.5f,10.5f,10.0f,10.2f,10.5f,10.5f};
            float[] hs={113,106,109,107,108,114};
            float[] dr={-5,-4,-3,4,4,5};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],edge=x*x*.0018f;
                float z=54.2f-edge*3.3f;
                Front(.25f,
                    new(x*.12f,38.5f,11),
                    new(x*.56f,55,37-edge*4.4f,ws[i]*.86f),
                    new(x*.93f,80,z-1.5f,ws[i]),
                    new(x+dr[i]*.4f,hs[i]-12,z,ws[i]*.62f),
                    new(x+dr[i],hs[i],z-3.5f));
            }
        }

        // F03 — Ref: Boundless Resolve Long Hair (towering high ponytail visible from front + dramatic sweeping bang!)
        void F03_BoundlessResolvePonytail() {
            Fringe();
            // Dramatic asymmetric diagonal bang sweeping from viewer-right (+18) down-left across the eye/brow!
            // Short right side tucked smoothly back
            Front(.27f,
                new(18,41,13),
                new(34,56,34,11.0f),
                new(48,80,39,12.0f),
                new(53,106,32,7.5f),
                new(49,134,26));
            Front(.25f,
                new(18,44,19),
                new(26,64,45,7.5f),
                new(38,89,47,8.0f),
                new(45,116,40,4.8f),
                new(46,144,33));
            // Bold sweeping main diagonal scythe bang sweeping across the forehead down to y=126!
            Front(.29f,
                new(17,40,14),
                new(1,50,39,13.5f),
                new(-20,72,50,15.0f),
                new(-39,96,44,11.5f),
                new(-49,118,33,6.8f),
                new(-50,142,26));
            Front(.27f,
                new(15,44,20),
                new(1,62,48,10.5f),
                new(-14,88,54,11.5f),
                new(-22,110,51,7.8f),
                new(-11,126,48));
            Front(.24f,
                new(10,52,32),
                new(-2,76,54,7.2f),
                new(-11,102,54,6.2f),
                new(-2,122,51));
            // Slender cheek-framing side tendrils hanging gracefully past the jaw
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.45f,0,-.89f*s);
                Sweep(axis,.26f,
                    new(20*s,46,9),
                    new(46*s,74,20,10.0f),
                    new(53*s,106,21,9.0f),
                    new(48*s,138,26,5.5f),
                    new(41*s,164,33));
            }
            // TOWERING HIGH VOLUMINOUS PONYTAIL (crown arch rises to y=20..36 — unmistakably visible from FRONT!)
            float py=42,pz=-36;
            HairTie(0,py,pz,14.5f);
            // Voluminous lifted braided/twisted crown puff rising HIGH above the skull (y=19..42)!
            Back(3,96,244,1);
            lockDepth=.38f;
            Sweep(Vector3.left,.54f,
                new(0,py+2,pz),
                new(0,22,pz-8,14.5f),
                new(0,28,pz-24,18.0f),
                new(0,66,pz-34,18.0f),
                new(0,136,pz-32,16.5f),
                new(0,204,pz-38,11.5f),
                new(0,242,pz-28));
            lockDepth=0;
            // 4 lush cascading ribbons arching high up to y=20..26 before flowing down past the shoulders!
            float[] offs={-16,-5.5f,5.5f,16};
            float[] ws={11.0f,13.0f,13.0f,11.0f};
            float[] tips={226,246,240,222};
            for(int i=0;i<offs.Length;i++) {
                float off=offs[i],w=ws[i],tip=tips[i];
                float sway=i%2==0?5:-5;
                Back(Clamp(2+i,0,6),96,246,1);
                Sweep(Vector3.left,.38f,
                    new(off*.2f,py,pz),
                    new(off*.55f,21+Abs(off)*.28f,pz-12,w*.88f),
                    new(off*1.05f,44,pz-32-Abs(off)*.12f,w*1.08f),
                    new(off*1.20f+sway,116,pz-37+Abs(off)*.18f,w*1.05f),
                    new(off*1.00f-sway*.7f,tip-34,pz-42+Abs(off)*.14f,w*.72f),
                    new(off*1.12f+sway*.5f,tip,pz-32+Abs(off)*.22f));
            }
            // Flowing side wisp peeking softly past the viewer-right (+x) side of the neck (signature detail!)
            Back(5,112,216,1);
            Sweep(Vector3.left,.30f,
                new(14,56,pz-26),
                new(38,108,-36,9.5f),
                new(47,156,-22,8.5f),
                new(46,192,-6,5.5f),
                new(52,214,4));
        }

        // F04 — Ref: Orange Passion Mid-length Hair (asymmetric sleek side sweep + smooth outward-flared A-line collarbone lob!)
        void F04_OrangePassionLob() {
            // 1. Sleek continuous A-line collarbone lob flaring cleanly OUTWARD at the neck/shoulders!
            lockDepth=.44f;
            for(int i=-3;i<=3;i++) {
                float t=i/3f,a=1.26f*t,s=Sin(a),c=Cos(a);
                var axis=new Vector3(-c,0,-s);
                float x=56*s,z=-56*c;
                float h=194-4*t*t;
                Back(i+3,114,h,.86f);
                Sweep(axis,.36f,
                    new(0,39,0),
                    new(28*s,49,-28*c,12.5f),
                    new(50*s,73,-50*c,16.0f),
                    new(x,100,z,16.5f),
                    new(x*.98f,134,z*.97f,16.0f),
                    new(x*1.06f+s*11,h-14,z-c*9,14.0f),
                    new(x*1.15f+s*17,h,z-c*14,6.5f));
            }
            lockDepth=0;
            for(int i=-2;i<=2;i++) {
                float a=i*.47f,s=Sin(a),c=-Cos(a);
                float tip=190+2*Sin(2*i);
                Back(i+3,114,194,.86f);
                Sweep(new Vector3(c,0,-s),.28f,
                    new(0,40,-2),
                    new(34*s,56,34*c,10.0f),
                    new(55*s,86,55*c,13.5f),
                    new(56*s,128,55*c-2,13.5f),
                    new(59*s+s*9,tip-14,56*c-7,10.5f),
                    new(64*s+s*15,tip,55*c-10,3.8f));
            }
            // Wide sleek side panels hugging cheeks then flipping cleanly OUTWARD at collarbone!
            foreach(int s in new[]{-1,1}) {
                Back(3+3*s,110,192,.86f);
                var bax=Vector3.back*s;
                Sweep(bax,.34f,
                    new(14*s,43,5),
                    new(45*s,66,10,12.5f),
                    new(57*s,95,9,15.5f),
                    new(57*s,132,4,15.0f),
                    new(60*s,166,2,12.5f),
                    new(69*s,190,0,4.5f));
                Fringe();
                var fax=new Vector3(.43f,0,-.90f*s);
                Sweep(fax,.30f,
                    new(14*s,42,8),
                    new(43*s,66,21,11.5f),
                    new(55*s,98,23,13.0f),
                    new(54*s,136,24,11.0f),
                    new(57*s,168,24,8.0f),
                    new(65*s,188,22));
            }
            // Asymmetric side-parted sweeping bangs (part on viewer-left -16, sweeping cleanly right & down!)
            Fringe();
            Front(.27f,
                new(-18,40,13),
                new(-34,55,34,11.0f),
                new(-48,80,39,12.0f),
                new(-53,108,33,8.0f),
                new(-50,136,27));
            Front(.28f,
                new(-17,40,14),
                new(0,50,39,13.0f),
                new(22,72,50,14.5f),
                new(41,97,43,11.0f),
                new(52,124,31,6.5f),
                new(55,148,25));
            Front(.26f,
                new(-15,44,20),
                new(-1,62,48,10.5f),
                new(16,87,54,11.2f),
                new(31,109,48,7.8f),
                new(41,128,40));
            Front(.24f,
                new(-10,52,32),
                new(2,76,54,7.0f),
                new(13,99,54,6.2f),
                new(22,116,50));
            Front(.24f,
                new(-17,46,21),
                new(-22,68,46,7.8f),
                new(-31,94,48,7.5f),
                new(-39,120,42));
        }

        // F05 — Ref: Polyphonic Variations Long Hair (fluffy M-arch + BIG feathered ear wings + half-up clasp!)
        void F05_PolyphonicHalfUp() {
            Fringe();
            foreach(int s in new[]{-1,1}) {
                // Tall fluffy M-arch front sweep curving into BIG signature feathered wings past the ears (x=±68)!
                Front(.30f,
                    new(0,41,13),
                    new(18*s,39,35,12.5f),
                    new(39*s,60,44,14.0f),
                    new(57*s,86,32,12.0f),
                    new(69*s,106,10,8.5f),
                    new(62*s,110,-16));
                // Lower dramatic outward-flaring feathered ear wing (iconic Polyphonic Variations silhouette!)
                Front(.27f,
                    new(s*2,43,18),
                    new(16*s,55,43,9.2f),
                    new(33*s,79,49,10.2f),
                    new(49*s,100,40,8.2f),
                    new(63*s,118,26,5.5f),
                    new(72*s,128,14));
                // Soft inner eyebrow-skimming wavy wisp framing the forehead arch
                Front(.23f,
                    new(s*2,49,28),
                    new(12*s,72,53,6.2f),
                    new(18*s,93,53,5.6f),
                    new(25*s,108,49));
                // Soft jaw-framing side strand tucking gently beside the cheek
                var axis=new Vector3(.44f,0,-.90f*s);
                Sweep(axis,.26f,
                    new(28*s,62,18),
                    new(49*s,92,22,9.5f),
                    new(52*s,124,22,7.5f),
                    new(44*s,152,28));
            }
            // Half-up swept-back temple bands meeting at a neat clasp at upper-back
            Attach("Head");
            foreach(int s in new[]{-1,1}) {
                var axis=Vector3.down*s;
                Sweep(axis,.35f,
                    new(46*s,84,18),
                    new(60*s,91,-2,8.5f),
                    new(56*s,97,-28,9.0f),
                    new(32*s,100,-50,8.2f),
                    new(4*s,100,-59,5.5f));
            }
            HairTie(0,100,-60,13.0f);
            float[] offs={-13,0,13};
            float[] tips={214,228,212};
            for(int i=0;i<3;i++) {
                float off=offs[i],tip=tips[i];
                Back(2+i,112,232,1);
                Sweep(Vector3.left,.30f,
                    new(off*.2f,100,-60),
                    new(off*.8f,118,-68,10.0f),
                    new(off*1.2f,Lerp(100,tip,.50f),-71,11.5f),
                    new(off*1.1f,tip-20,-72,8.0f),
                    new(off*.9f,tip,-66));
            }
        }

        // F06 — Ref: Fervent Fighter Short Hair (bouncy spiky crown tufts + long parted messy bangs + flared ear wings!)
        void F06_FerventFighterPixie() {
            CrownCap(150,topY:35,sideW:60,flare:10,tight:false);
            Fringe();
            // Bouncy spiky layered top crown cowlick tufts (signature Fervent Fighter top silhouette!)
            Front(.28f,new(0,36,8),new(-18,32,22,9.5f),new(-42,46,24,7.5f),new(-58,64,16));
            Front(.28f,new(-4,36,8),new(16,31,20,9.5f),new(40,47,22,7.5f),new(56,66,14));
            Sweep(Vector3.forward,.34f,new(2,39,4),new(8,29,6,5.5f),new(20,25,6,3.8f),new(31,32,8));
            // Long messy parted razor-pointed bangs dipping down to y=118 with bold crisp V-gaps!
            float[] xs={-38,-22,-6,10,26,39};
            float[] ws={10.8f,11.2f,10.6f,10.8f,11.2f,10.6f};
            float[] hs={124,116,122,115,121,126};
            float[] dr={-6,5,-4,6,-5,6};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],edge=x*x*.0018f;
                float z=54.5f-edge*3.3f;
                Front(.26f,
                    new(x*.15f,36,11),
                    new(x*.58f,52,37-edge*4.5f,ws[i]*.88f),
                    new(x*.94f,80,z-1.5f,ws[i]),
                    new(x+dr[i]*.4f,hs[i]-14,z,ws[i]*.62f),
                    new(x+dr[i],hs[i],z-3.5f));
            }
            // Playful outward-flicked ear wings + cute curved cheek tufts hugging the face!
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.42f,0,-.91f*s);
                Sweep(axis,.28f,
                    new(18*s,39,8),
                    new(48*s,66,18,12.0f),
                    new(60*s,96,18,11.5f),
                    new(64*s,122,18,7.5f),
                    new(72*s,134,14));
                Sweep(axis,.26f,
                    new(32*s,68,22),
                    new(49*s,98,25,8.5f),
                    new(49*s,126,28,5.8f),
                    new(41*s,144,33));
            }
        }

        // F07 — Ref: Fireflies of Hope Long Hair (soft wispy feathered bangs + asymmetric low side bun + trailing ribbons!)
        void F07_FirefliesSideChignon() {
            Fringe();
            // Delicate long wispy see-through feathered bangs (razor points, gentle curve across brow!)
            float[] xs={-36,-25,-14,-3,8,19,31,40};
            float[] ws={9.2f,8.8f,8.8f,8.4f,8.8f,8.6f,9.2f,9.4f};
            float[] hs={120,113,116,112,115,112,116,122};
            float[] dr={-4,-2,-1,2,2,2,3,5};
            for(int i=0;i<xs.Length;i++) {
                float x=xs[i],edge=x*x*.0018f;
                float z=54.5f-edge*3.3f;
                Front(.24f,
                    new(x*.12f,39.5f,11),
                    new(x*.56f,56,37-edge*4.5f,ws[i]*.86f),
                    new(x*.93f,81,z-1.5f,ws[i]),
                    new(x+dr[i]*.4f,hs[i]-13,z,ws[i]*.56f),
                    new(x+dr[i],hs[i],z-3.5f));
            }
            // Wide soft curved cheek-framing layers
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.43f,0,-.90f*s);
                Sweep(axis,.28f,
                    new(14*s,42,8),
                    new(44*s,66,20,11.5f),
                    new(57*s,97,22,12.5f),
                    new(56*s,130,22,9.0f),
                    new(48*s,156,28));
            }
            // Signature ASYMMETRIC low side chignon tucked on viewer-right (+x) of the neck (visible from Front, 3/4 & Back!)
            float bx=42,by=148,bz=-28,br=19;
            Attach("Head");
            // Smooth gathered hair bridge sweeping across nape into the side bun
            Sweep(Vector3.left,.42f,
                new(-12,134,-49),
                new(16,142,-44,12.0f),
                new(bx-4,by,bz-4,11.0f));
            Sweep(Vector3.left,.92f,
                new(bx,by-br,bz),
                new(bx,by-.70f*br,bz,.76f*br),
                new(bx,by,bz,br),
                new(bx,by+.70f*br,bz,.76f*br),
                new(bx,by+br,bz));
            for(int i=-1;i<=1;i+=2) {
                Sweep(Vector3.left,.34f,
                    new(bx-i*br*.60f,by+.34f*br,bz),
                    new(bx-i*br*.72f,by-.42f*br,bz-.40f*br,.32f*br),
                    new(bx,by-i*br*.26f,bz-br*.96f,.38f*br),
                    new(bx+i*br*.72f,by+.28f*br,bz-.42f*br,.30f*br),
                    new(bx+i*br*.54f,by+.22f*br,bz));
            }
            // Loose silky trailing ribbon tails draping softly over the right shoulder from the side bun!
            Back(5,134,218,.85f);
            Sweep(Vector3.left,.32f,
                new(bx+2,by+8,bz),
                new(bx+10,by+28,bz+4,9.0f),
                new(bx+14,by+50,bz+10,6.8f),
                new(bx+10,by+68,bz+14));
            Sweep(Vector3.left,.28f,
                new(bx-4,by+10,bz-4),
                new(bx+1,by+32,bz-6,7.5f),
                new(bx+4,by+54,bz-4,5.0f),
                new(bx-2,by+70,bz));
        }

        // F08 — Ref: Long Hair With Bangs (true silky flat BangsSheet + razor hime cheek locks + wide straight back!)
        void F08_LongHairWithBangs() {
            // 1. TRUE silky flat curved bangs sheet with 3 crisp thin vertical V-slits (ZERO sausage toes!)
            BangsSheet(
                topY:39.5f,
                halfX:41f,
                slitCenters:new[]{-17f,2f,19f},
                slitWidths:new[]{3.4f,3.6f,3.4f},
                slitDepths:new[]{12.5f,13.5f,12.0f},
                baseEndY:109.5f,
                archEdge:3.0f);
            // 2. Slim straight razor-pointed hime cheek locks framing the face past the chin (y=182)!
            Fringe();
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.44f,0,-.90f*s);
                Sweep(axis,.28f,
                    new(14*s,41,8),
                    new(42*s,64,21,11.0f),
                    new(54*s,95,24,12.0f),
                    new(53*s,132,26,9.5f),
                    new(49*s,162,29,5.5f),
                    new(45*s,184,32));
                // Inner slender razor hime strand right beside the cheekbone
                Sweep(axis,.23f,
                    new(34*s,72,26),
                    new(45*s,104,31,6.5f),
                    new(44*s,138,32,5.0f),
                    new(40*s,166,34));
            }
        }

        // F09 — Ref: Gentle Ponytail (full soft layered diagonal bangs covering forehead + sleek cheeks + low ponytail!)
        void F09_GentlePonytail() {
            Fringe();
            // Full soft layered diagonal bangs sweeping smoothly viewer-right (+x) -> viewer-left (-x) across the brow!
            float[] xTop={-36,-22,-8,6,20,34};
            float[] xTip={-46,-29,-13,2,16,32};
            float[] yTip={118,113,116,112,115,118};
            float[] ws={10.5f,11.2f,11.5f,11.0f,11.0f,10.5f};
            for(int i=0;i<xTop.Length;i++) {
                float xt=xTop[i],xb=xTip[i],yb=yTip[i],w=ws[i];
                float xm=Lerp(xt,xb,.48f),edge=xm*xm*.0018f;
                float zM=54.5f-edge*3.3f;
                Front(.26f,
                    new(14-i*2.5f,39.5f,11),
                    new(Lerp(xt,xm,.45f),55,37-edge*4.3f,w*.88f),
                    new(xm,80,zM,w),
                    new(Lerp(xm,xb,.65f),yb-13,zM-.5f,w*.62f),
                    new(xb,yb,zM-3.5f));
            }
            // Delicate foreground wisp sweeping cleanly across brow
            Front(.22f,
                new(14,44,19),
                new(4,72,53,6.2f),
                new(-8,98,54,5.4f),
                new(-20,115,51));
            // Smooth curved cheek-hugging side locks wrapping softly around the jaw
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.43f,0,-.90f*s);
                Sweep(axis,.28f,
                    new(16*s,43,8),
                    new(45*s,68,20,11.5f),
                    new(57*s,99,22,12.0f),
                    new(53*s,132,24,8.5f),
                    new(43*s,158,31));
            }
            // Gentle soft low ponytail resting naturally at the nape (tucking cleanly under hats!)
            float py=138,pz=-48;
            HairTie(0,py,pz,11.5f);
            Back(3,130,228,1);
            lockDepth=.44f;
            Sweep(Vector3.left,.46f,
                new(0,py,pz),
                new(2,py+18,pz-12,13.5f),
                new(6,Lerp(py,228,.55f),pz-16,14.5f),
                new(4,210,pz-16,9.5f),
                new(2,228,pz-12));
            lockDepth=0;
            float[] offs={-10,0,10};
            float[] tips={216,230,218};
            for(int i=0;i<3;i++) {
                float off=offs[i],tip=tips[i];
                Back(2+i,130,230,1);
                Sweep(Vector3.left,.34f,
                    new(off*.25f,py,pz),
                    new(off*.80f+3,py+18,pz-15,9.8f),
                    new(off*1.15f+6,Lerp(py,tip,.52f),pz-21,10.8f),
                    new(off*1.00f+4,tip-18,pz-21,7.0f),
                    new(off*.85f+2,tip,pz-16));
            }
        }

        // F10 — Ref: Autumn Veins Long Hair (silky straight BangsSheet + TWIN FRONT-DRAPING LOW BRAIDS over BOTH shoulders!)
        void F10_AutumnVeinsBraids() {
            // 1. Silky flat straight-feathered bangs sheet (matching Autumn Veins ref!)
            BangsSheet(
                topY:39.5f,
                halfX:40f,
                slitCenters:new[]{-15f,3f,18f},
                slitWidths:new[]{3.5f,3.8f,3.5f},
                slitDepths:new[]{11.0f,12.5f,11.5f},
                baseEndY:108.5f,
                archEdge:3.5f);
            // 2. Soft cheek-framing side locks hugging the temples
            Fringe();
            foreach(int s in new[]{-1,1}) {
                var axis=new Vector3(.44f,0,-.90f*s);
                Sweep(axis,.28f,
                    new(14*s,42,8),
                    new(44*s,66,20,11.5f),
                    new(56*s,97,22,12.0f),
                    new(54*s,128,24,8.5f),
                    new(46*s,154,30));
            }
            // 3. TWIN LOW BRAIDS draping forward cleanly over BOTH outer shoulders/collarbones (x=±54..58 clears torso!)
            foreach(int side in new[]{-1,1}) {
                Back(side>0?6:0,126,240,1);
                // Smooth gathered nape-to-shoulder braid root
                Sweep(Vector3.left,.46f,
                    new(side*16,126,-42),
                    new(side*38,136,-32,10.5f),
                    new(side*51,148,-14,9.8f));
                // 6 plump woven interlocking braid links curving gracefully down over the front of the shoulder!
                for(int i=0;i<6;i++) {
                    float wv=i%2==0?1:-1;
                    float x=side*(51f+i*1.4f);
                    float y=144f+i*12.2f;
                    float z=-14f+i*6.2f;
                    float r=10.2f-i*.55f;
                    Sweep(Vector3.right,.78f,
                        new(x-4.5f*wv,y,z),
                        new(x+2.0f*wv,y+8.0f,z+3.2f,r),
                        new(x+4.8f*wv,y+14.5f,z+5.8f,r*.88f),
                        new(x-3.2f*wv,y+23f,z+7.0f));
                }
                // Cute hair tie & wispy tapered twin tassel resting over outer chest!
                float bx=side*59.5f,by=220f,bz=24f;
                HairTie(bx,by,bz,6.0f,bindHead:false);
                Sweep(Vector3.right,.38f,
                    new(bx,by,bz),
                    new(bx+side*2,by+11,bz+2,6.4f),
                    new(bx+side*1,by+21,bz+1,3.8f),
                    new(bx-side*3,by+29,bz));
            }
        }

        void HairTie(float x,float y,float z,float r,bool bindHead=true) {
            if(bindHead) Attach("Head");
            lockDepth=.35f;
            Sweep(Vector3.left,.85f,
                new(x,y-r*.8f,z),
                new(x,y-.4f*r,z,.85f*r),
                new(x,y,z,r),
                new(x,y+.4f*r,z,.85f*r),
                new(x,y+r*.8f,z));
            lockDepth=0;
        }
    }
}
