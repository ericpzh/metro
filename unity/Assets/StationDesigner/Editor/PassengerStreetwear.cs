using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    // One fitted atlas per active look. Coordinates are the same garment
    // landmarks as the training layer, before the adult/child shape map.
    internal sealed partial class TurnaroundPassenger {
        public enum Look { Fitting, Trench, Suit, Field, Cardigan, Denim, Vest, Rain, Breton, Hoodie, Bomber, Uniform, Apron, Everyday, Skater, Midi }
        public Look Outfit=>look;
        readonly Look look;
        public bool Flared=>look is Look.Cardigan or Look.Trench or Look.Rain or Look.Skater or Look.Midi;
        bool Hooded=>look is Look.Denim or Look.Hoodie or Look.Rain or Look.Field;
        bool Single=>look is Look.Breton or Look.Hoodie or Look.Rain;
        int Shell=>outfit?.top ?? look switch {
            Look.Trench=>0xcebba6, Look.Suit=>0x373949, Look.Field=>0x62604b,
            Look.Cardigan=>0x514e55, Look.Denim=>0x68809c, Look.Vest=>0x633945,
            Look.Rain=>0xf1b434, Look.Breton=>0xece4d4, Look.Hoodie=>0xda9eaa, _=>0x505642
        };
        int Pants=>outfit?.bottom ?? look switch {
            Look.Uniform or Look.Apron=>uniform.Trousers,
            Look.Trench or Look.Breton=>0x577394, Look.Suit=>0x303141, Look.Field=>0xb39a80,
            Look.Cardigan=>0xa09f89, Look.Denim=>0x343441, Look.Vest=>0x554c4c,
            Look.Rain=>0x393849, Look.Hoodie=>0xd6c2a7, _=>0x414046
        };
        int Lining=>look switch {
            Look.Field=>0x454446, Look.Denim or Look.Bomber=>0xbebbbd, _=>0xf6f1eb
        };
        float JacketEnd=>outfit!=null?DayHem:look switch {
            Look.Trench=>625, Look.Rain=>456, Look.Cardigan=>341, Look.Suit=>365,
            Look.Denim=>332, Look.Field=>366, Look.Vest=>360, Look.Hoodie=>354, _=>350
        };
        static Section Ring(float y,float radius,float depth,float x=0,float z=0) =>
            new(y,157+x-radius,157+x+radius,depth,z);

        void Streetwear() {
            part=Part.Body;
            Attach("Chest");
            Wrap(240,156,Skin,Ring(152,15,15),Ring(171,17,17),Ring(192,26,23));
            part=Part.Torso;
            Waist();
            if(onDuty) UniformTop();
            else if(outfit!=null) DayTop();
            else {
                if(!Single) Underlayer();
                Outerwear();
                Neckwear();
            }
            part=Part.Shorts;
            if(look is Look.Cardigan or Look.Midi or Look.Skater) {
                Attach("Hips");
                Wrap(736,302,(p,u,v)=>outfit!=null
                    ? Tone(RGB(Pants),.95f+.061f*Cos(2*PI*u)+Weave(304*u,p.y))
                    : Tone(RGB(Pants),.86f+.09f*Cos(2*PI*u)-.19f*Line(p.y-316,5)),
                    Ring(look is Look.Midi or Look.Skater?308:298,46,37),Ring(322,54,41),Ring(342,56,39),Ring(361,55,35),
                    Ring(372,42,28),Ring(378,20,17),Ring(380,1,1));
            } else if(outfit!=null && Shorts) DayShorts();
            else StreetTrousers();
            if(look==Look.Cardigan) PleatedSkirt();
            if(look is Look.Skater or Look.Midi) DaySkirt();
            foreach(int side in new[]{-1,1}) {
                string key=side==1?"Left":"Right";
                region=Region.Arm;
                Arm(side,key);
                part=Part.Torso;
                if(onDuty) UniformSleeve(side,key);
                else if(outfit!=null && look!=Look.Suit) DaySleeve(side,key);
                else Sleeve(side,key);
                region=Region.Body;
                part=Part.Legs;
                if(outfit!=null && (Shorts || look==Look.Skater)) DayLeg(side,key);
                else if(look is Look.Cardigan or Look.Midi) {
                    bind=p=>Knee(key,p);
                    Wrap(376,860,Skin,LegRing(side,557,18,-4),LegRing(side,571,20,-4),
                        LegRing(side,644,14),LegRing(side,719,11));
                }
                Shoes(side,key);
            }
            part=Part.Torso;
            if(onDuty) UniformHat();
            if(outfit!=null) DayBag();
            if(look==Look.Bomber) Cap();
            if(look is Look.Trench or Look.Cardigan or Look.Denim) ShoulderBag();
            if(look is Look.Field or Look.Breton or Look.Hoodie or Look.Rain or Look.Bomber) Pack();
        }

        // A local compression ridge has a narrow shadow below its crest.
        // Limit each one to the pulling seam or the inside of the joint.
        static float Crease(float distance,float width,float strength) {
            float t=distance/width;
            if(t<-3 || t>4) return 0;
            return strength*(.55f*Exp(-t*t)-Exp(-1.7f*(t-1.26f)*(t-1.26f)));
        }

        static float Stitch(float d,float along) =>
            Line(d,.32f,.20f)*Line(Repeat(along,2.8f)-1.4f,.82f);
        static float Groove(float d)=>.12f*Line(d-1,1.2f)-.32f*Line(d,.64f);
        static float Weave(float x,float y)=>.023f*Sin(3.3f*x+1.4f*y)+.018f*Cos(3.2f*y-1.8f*x);
        static float Rib(float x,float y)=>.085f*Cos(x*1.95f+.52f*Sin(y*2))+.032f*Sin(y*1.9f);
        static float Quilt(float x,float y) {
            float d=Min(Abs(Repeat(x+y,31)-15.5f),Abs(Repeat(x-y,31)-15.5f));
            return .084f*SmoothStep(0,1,d*.15f)-.26f*Line(d,.52f)-.08f*Line(d,2,1);
        }
        static Color Snap(Color fabric,float x,float y,bool dark=false) {
            float r=Sqrt(x*x+y*y);
            if(r>3.4f) return fabric;
            if(r>2.52f) return Tone(fabric,.56f);
            var baseColor=RGB(dark?0x443938:0xdebd86);
            return Tone(baseColor,.97f-.12f*y-.24f*Line(r-1.3f,.4f)+.35f*Line(y+1,.52f));
        }
        static float PatchPocket(float x,float y,float w,float h) {
            float d=Max(Abs(x)-w,Abs(y)-h);
            if(d>3) return 0;
            float flap=y+h-9+Abs(x)*.19f;
            return Groove(d)-.14f*Line(d-1.6f,1)+.18f*Stitch(d+1.8f,x+y)
                +(d<0 ? Groove(flap)-.2f*Line(flap-1.8f,1.7f)+.11f*Stitch(flap+2,x)+.065f : 0);
        }

        void Underlayer() {
            // Keep the shirt inside the jacket's fitted underarm even when
            // the sleeve swings away. Preserve the depth at the opening.
            bool shirt=look==Look.Suit;
            const float end=312;
            Wrap(840,512,(p,u,v)=>{
                float x=Abs(p.x-157),y=p.y;
                float light=.93f+.06f*Cos(2*PI*u)+Weave(314*u,y)+Crease(y-292-.4f*x,4,.1f);
                var c=RGB(Lining);
                if(y>end-13) light-=.1f;
                if(shirt && p.z>0) {
                    light+=Groove(x-4);
                    c=Snap(c,x,Repeat(y-184,25)-12);
                    if(y<201-.89f*Abs(x-12)) light+=Groove(y-200+Abs(x-12)*.89f);
                    if(outfit!=null && x<Min(4.3f+.029f*(y-183),282-y)) {
                        c=RGB(outfit.tie);
                        light+=Groove(y-193)+.16f*Line(Repeat(y+.6f*(p.x-157),13)-6,.85f);
                    }
                }
                return Tone(c,light);
            },Ring(171,19,20),Ring(189,36,32),Ring(209,38,39,0,3),Ring(226,34,40,0,3),
              Ring(240,36,39,0,3),Ring(267,48,36,0,3),
              Ring(303,48,38),Ring(end,shirt?46:54,shirt?36:42));
        }

        // Form a real opening between the two front edges. The shirt is
        // visible through it, including in three-quarter and seated views.
        float Opening(float y) {
            float t=InverseLerp(175,275,y);
            return look switch {
                Look.Trench=>PanelAngle(look,0,y),
                Look.Suit=>.075f+.39f*(1-t)+.14f*InverseLerp(300,365,y),
                Look.Cardigan=>.49f*(1-t),
                Look.Field or Look.Denim=>.38f+.05f*InverseLerp(250,330,y),
                Look.Bomber=>.24f+.16f*InverseLerp(235,353,y),
                Look.Vest=>.34f*(1-SmoothStep(0,1,t*2)),
                _=>0
            };
        }
        System.Func<float,float,Vector3> shellPoint;

        void Outerwear() {
            float end=JacketEnd;
            bool suit=look==Look.Suit,volume=look is Look.Vest or Look.Bomber;
            bool knit=look is Look.Breton or Look.Cardigan or Look.Hoodie;
            float shoulders=man?72:child?64:62;
            float waist=suit?51:volume?67:knit?63:60;
            float drop=Max(0,end-329);
            Waist();
            Vector3 ShellPoint(float u,float v) {
                float y=Lerp(172,end,v);
                float angle=Lerp(Opening(y),2*PI-Opening(y),u);
                float a=Sin(angle),b=Cos(angle);
                float neck=SmoothStep(0,1,InverseLerp(172,198,y));
                float taper=SmoothStep(0,1,InverseLerp(203,275,y));
                float fall=InverseLerp(296,end,y);
                float hem=SmoothStep(0,1,InverseLerp(end-24,end-12,y));
                float x=Lerp(23,Lerp(shoulders,waist,taper),neck);
                float z=Lerp(24,Lerp(46,43,taper)+(volume?7:2),neck);
                if(look==Look.Trench || look==Look.Rain) {
                    x+=fall*(18+drop*.067f)+9*InverseLerp(297,363,y);
                    z+=fall*(12+drop*.048f)+13*InverseLerp(297,365,y);
                } else {
                    x+=fall*(suit?11:5);
                    z+=fall*(suit?8:12);
                    if(knit || volume) { x-=hem*3; z-=hem*2; }
                }
                float fold=fall*(2.7f*Line(Abs(a)-.52f-.09f*fall,.06f,.12f)
                    -1.6f*Line(a+.32f,.04f,.10f));
                if(look==Look.Vest) fold+=2.9f*Sin((y-181)*.21f);
                float lift=fall*(1.8f*a-2*b);
                return new Vector3(157+a*(x+fold),y+lift,b*(z+fold)+3*neck*(1-taper));
            }
            int start=points.Count;
            shellPoint=ShellPoint;
            int rows=look==Look.Trench?96:54;
            ShirtPanel(1496,look==Look.Trench?1416:792,120,rows,ShellPoint,(p,u,v)=>{
                float x=p.x-157,y=p.y,w=Abs(x);
                float a=Lerp(Opening(y),2*PI-Opening(y),u),c=Cos(a);
                float edge=Min(u,1-u)*336;
                float cloth=a*54;
                float light=.94f+.066f*c-.11f*Pow(Abs(Sin(a)),6)+Weave(cloth,y);
                float side=Abs(Sin(a));
                light+=Crease(y-268-.46f*w,4,.105f)*SmoothStep(0,1,side);
                light+=Crease(w-28-.058f*(y-310),5,.075f)*SmoothStep(0,1,InverseLerp(277,385,y));
                Color fabric=RGB(Shell);
                if(knit) light+=Rib(cloth,y)*.75f;
                if(look==Look.Breton) {
                    if(Repeat(y-182,41)<20) fabric=RGB(0x404866);
                } else if(look==Look.Vest) {
                    float row=Repeat(y-188,29.92f);
                    light+=.11f*Sin(row*.21f)+Groove(row-22)-.13f*Line(row-22,3,2);
                } else if(look==Look.Bomber) light+=Quilt(cloth,y);
                if(c<-.2f && (look is Look.Trench or Look.Denim or Look.Field))
                    light+=Groove(y-225+6*c)+.22f*Stitch(y-222+6*c,cloth)+Groove(x);
                if((knit || volume || look==Look.Denim) && y>end-14) {
                    light+=Groove(y-end+13)-.11f+Rib(cloth,y);
                    if(look==Look.Breton) fabric=RGB(0x42475a);
                }
                if(c>0) {
                    if(!Single || look==Look.Rain) {
                        light+=Groove(edge-1)+.19f*Stitch(edge-3,y);
                        if(look is Look.Bomber or Look.Vest or Look.Field)
                            light+=edge<2?.12f+.33f*Sin(3.6f*y):0;
                        if(look is Look.Rain or Look.Cardigan) light+=Groove(edge-6);
                    }
                    if(look is Look.Trench or Look.Suit) {
                        if(outfit!=null && x>0 && Abs(w-34)<12) {
                            if(Abs(y-233)<3) fabric=RGB(outfit.tie);
                            light+=Groove(y-236);
                        }
                        float lapel=16*Clamp01((273-y)/59)+6;
                        if(y<268 && edge<lapel) light+=.11f+Groove(y-207+edge*.45f);
                        if(y<268) light+=Groove(edge-lapel)-.12f*Line(edge-lapel-2,2);
                        if(y>257 && y<400 && x>0) fabric=Snap(fabric,edge-6,Repeat(y-254,42)-21,true);
                        if(y>296 && y<320) light+=Groove(edge-23+(y-306)*1.28f);
                    }
                    if(look is Look.Denim or Look.Field) {
                        float py=y-234,px=w-36;
                        light+=PatchPocket(px,py,13,16);
                        fabric=Snap(fabric,px,py+11);
                        light+=Groove(y-209)+.38f*Stitch(y-206,x)+.28f*Stitch(edge-7,y);
                        if(look==Look.Denim) {
                            light+=Groove(edge-10)+.26f*Stitch(edge-12,y);
                            if(x>0) fabric=Snap(fabric,edge-5,Repeat(y-185,32)-16);
                        }
                    }
                    if(look is Look.Field or Look.Rain) {
                        light+=PatchPocket(w-36,y-326,19,21);
                        fabric=Snap(fabric,w-36,y-312);
                    }
                    if((look is Look.Vest or Look.Bomber) && y>282 && y<323)
                        light+=Groove(w-36+.38f*(y-305))-.3f*Line(w-34+.38f*(y-305),2);
                    if(look is Look.Cardigan or Look.Rain)
                        fabric=Snap(fabric,x,Repeat(y-199,32)-16,look==Look.Cardigan);
                    if(look==Look.Hoodie) {
                        float d=Max(Abs(y-309)-29,w-24-Clamp((y-287)*.67f,0,18));
                        light+=Groove(d)+.18f*Stitch(d+2,x+y)+(d<0?.052f:0);
                    }
                }
                return Tone(fabric,light+Groove(y-end+5)+.14f*Stitch(y-end+7,cloth));
            });
            if(look==Look.Trench || look==Look.Rain) BindCloth(start,120,rows,172,end,ShellPoint);
        }

        // Roll the neckband onto the same surface as the shirt. The last
        // row tucks into the garment even at the back of the shoulders.
        void Neckband(int width,int height,float top,float join,float end,
            System.Func<float,float,Vector3> garment,System.Func<Vector3,float,float,Color> pigment) {
            int nx=ScaledSub(72,36),ny=ScaledSub(18,9);
            int start=points.Count;
            PatchRaw(width,height,nx,ny,(u,v)=>{
                float a=2*PI*u;
                float y=Lerp(top+1.8f*Cos(a),end,v);
                var radial=new Vector3(Sin(a),0,Cos(a));
                var neck=new Vector3(157,y,0)+radial*(19.5f+1.6f*Sin(PI*v));
                var panel=garment(a,Max(y,join));
                panel.y=y;
                panel+=radial*Lerp(1.8f,-.65f,SmoothStep(0,1,InverseLerp(.64f,1,v)));
                return Vector3.Lerp(neck,panel,SmoothStep(0,1,InverseLerp(top,join+2,y)));
            },pigment);
            for(int j=0;j<=ny;j++) {
                int i=start+(nx+1)*j;
                garmentSeams.Add((i,i+nx,-1));
            }
        }

        // Round the folded leaves over the chest and taper toward the placket.
        void CollarLeaf(int width,int height,int side,float spread,float tip,float end,
            System.Func<float,float,Vector3> garment,System.Func<Vector3,float,float,Color> pigment) {
            PatchRaw(width,height,ScaledSub(18,8),ScaledSub(20,12),(u,v)=>{
                float a=side*Lerp(.045f+spread*u,tip,.88f*SmoothStep(0,1,v));
                float y=Lerp(172+4*u,end,v)-1.55f*v*v*Pow(2*u-1,2);
                float rise=3.2f+1.4f*Sin(PI*v)+1.1f*Sin(PI*u)*(1-v);
                return garment(a,y)+new Vector3(Sin(a),0,Cos(a))*rise;
            },pigment);
        }

        static Vector3 SuitShirt(float a,float y) {
            float t=InverseLerp(172,201,y);
            return new Vector3(157+Sin(a)*Lerp(22,44,t),y,Cos(a)*Lerp(23,42,t));
        }

        void Neckwear() {
            Attach("Chest");
            int color=look==Look.Denim?Lining:Shell;
            if(Hooded) {
                Wrap(624,310,(p,u,v)=>Tone(RGB(color),.72f+.16f*v+.08f*Cos(12*PI*u)+Groove(v*48-36)),
                    Ring(154,20,18,0,-20),Ring(167,41,39,0,-15),Ring(188,51,53,0,-16),
                    Ring(202,45,51,0,-24),Ring(226,35,25,0,-43),Ring(243,1,1,0,-56));
                foreach(int s in new[]{-1,1}) {
                    Wrap(264,122,(p,u,v)=>Tone(RGB(color),.95f+.08f*Sin(2*PI*u)+Groove(p.y-180)),
                        Ring(162,4,6,s*26,4),Ring(174,16,23,s*27,14),
                        Ring(185,19,20,s*23,23),Ring(196,10,10,s*12,36),Ring(201,1,1,s*9,40));
                    if(look is Look.Hoodie or Look.Denim)
                        Wrap(48,175,(p,u,v)=>Tone(RGB(v>.91f?0x897460:0xf7e4db),.85f+.14f*Cos(2*PI*u)),
                            Ring(187,1.6f,1.7f,s*13,36),Ring(212,1.25f,1.4f,s*13,54),
                            Ring(233+5*s,1.25f,1.4f,s*11,54),Ring(239+5*s,1.65f,1.65f,s*11,54));
                }
            } else {
                bool collar=look==Look.Vest;
                if(look==Look.Suit || look==Look.Trench) {
                    foreach(int side in new[]{-1,1}) {
                        bool suit=look==Look.Suit;
                        CollarLeaf(124,158,side,suit?.85f:.93f,suit?.31f:.18f,suit?201:209,(a,y)=>{
                            if(suit) return SuitShirt(a,y);
                            float gap=Opening(y);
                            return shellPoint(InverseLerp(gap,2*PI-gap,Repeat(a+side*gap,2*PI)),InverseLerp(172,JacketEnd,y));
                        },(p,u,v)=>Tone(RGB(suit?Lining:color),1.035f-.16f*u+Groove(22*u-1)));
                    }
                }
                Neckband(484,104,collar?165:169,172,182,(a,y)=>{
                    float gap=Opening(y);
                    if(a<gap || a>2*PI-gap) {
                        float radius=Lerp(23,29,InverseLerp(172,182,y));
                        return new Vector3(157+Sin(a)*radius,y,Cos(a)*radius);
                    }
                    return shellPoint(InverseLerp(gap,2*PI-gap,a),InverseLerp(172,JacketEnd,y));
                },(p,u,v)=>Tone(RGB(look==Look.Suit?Lining:color),.9f+Rib(u*135,v*15)+Groove(v*14-11)));
            }
        }

        void Sleeve(int s,string key) {
            bind=p=>Blend(key+"Arm",key+"Forearm",SmoothStep(0,1,InverseLerp(271,319,p.y)));
            bool suit=look==Look.Suit;
            float r=suit?19:look is Look.Hoodie or Look.Bomber or Look.Cardigan?27:23;
            Section C(float y,float center,float radius,float z=0)=>Ring(y,radius,radius*1.05f,s*center,z);
            SetInSleeve(s,key,545,660,(p,u,v)=>{
                float a=u*2*PI,y=p.y;
                float x=a*r;
                Color c=RGB(look==Look.Vest?0xf3e3ca:Shell);
                float outer=Sin(a)*s,inside=.5f+.5f*Cos(a);
                float light=.952f+.085f*Cos(a)-.069f*outer*outer+Weave(x,y);
                float elbow=Crease(y-291+outer*11,3.8f,.14f)*inside+
                    Crease(y-304-outer*7,2.7f,.085f)*inside*inside;
                float cuff=Crease(y-332-outer*6+Cos(a)*5,3.1f,.139f)*(.55f+.45f*outer);
                light+=(suit?.43f:1)*(elbow+cuff);
                if(look==Look.Breton && Repeat(y-182,41)<20) c=RGB(0x404866);
                if(look==Look.Bomber) light+=Quilt(x,y);
                if(look is Look.Cardigan or Look.Vest or Look.Breton) light+=Rib(x,y);
                if(y>342) {
                    light+=Groove(y-344)+Rib(x,y)-.09f;
                    if(suit && y>355) c=RGB(Lining);
                    if(look==Look.Breton) c=RGB(0x414760);
                    if(look is Look.Trench or Look.Denim or Look.Rain) c=Snap(c,(u-.5f)*130,y-349,true);
                }
                float seam=Groove(x-r*PI)+.18f*Stitch(x-r*PI+2,y);
                return Tone(c,light+seam*SmoothStep(0,1,InverseLerp(219,245,y)));
            },C(242,63,r),
              C(267,72,r-1,-2),C(284,79,r,-3),C(296,82,r-1,-3),
              C(309,86,r-1,-2),C(321,91,r-1),C(337,99,r,3),C(345,103,suit?15:17,5),
              C(357,109,suit?14:16,7),C(360,110,10,7),C(361,111,7,7));
        }

        static Section LegRing(int s,float y,float r,float z=0) {
            float x=y<522?Lerp(27,39,InverseLerp(338,522,y)):Lerp(39,49,InverseLerp(522,714,y));
            return Ring(y,r,r*1.07f,s*x,z);
        }

        void StreetTrousers() {
            bool slim=look==Look.Rain, formal=look==Look.Suit || onDuty && !utility;
            bool cargo=look is Look.Field or Look.Hoodie || utility;
            float ankle=formal?21:slim?14:cargo || look==Look.Bomber?19:29;
            float knee=slim?20:formal?24:30;
            float thigh=slim?26:formal?29:33;
            Section C(float y,float r,float z=0)=>LegRing(1,y,r,z);
            TrouserPanels(702,1056,(y,u,v)=>{
                float a=u*2*PI,x=Sin(a),z=Cos(a);
                float light=.956f+.055f*z-.064f*x*x+.4f*Weave(u*170,y);
                float seat=Crease(y-509+12*x,4,.11f)+Crease(y-532-7*x,3,.08f);
                float cuff=Crease(y-675+11*x-9*z,4.5f,.14f)*(.5f+.5f*x);
                light+=(formal || slim?.32f:1)*(seat*Max(0,-z)+cuff);
                light+=Crease(24*x-6+.033f*(y-609),4,.069f)*Line(y-597,47,38);
                light+=Groove(z*27)+.20f*Stitch(z*27-2,y);
                if(formal) light+=.103f*Line(x*20,1,1);
                if(cargo && x>.35f) {
                    light+=PatchPocket(z*29,y-447,20,26);
                    light+=Groove(z*26-4)*Line(y-452,18);
                }
                if(y>685) light+=Groove(y-689)+.14f*Stitch(y-692,x*26);
                if(utility) return DutyTwill(y,x,z,light);
                return Tone(RGB(Pants),light);
            },C(404,thigh),C(461,thigh-1),
              C(495,knee+1),C(519,knee,2),C(537,knee-1),C(569,knee+1,-4),
              C(617,knee-1,-2),C(649,knee-1),C(665,knee),C(677,knee-1),
              C(686,ankle),C(701,ankle),C(706,ankle-5),C(707,10));
        }

        void Shoes(int s,string key) {
            float at=49*s;
            bool boot=look==Look.Rain,formal=look==Look.Suit || onDuty && !utility && look!=Look.Apron,flat=look is Look.Cardigan or Look.Midi;
            int upper=boot?0xe3a32b:formal?0x332d33:look==Look.Bomber?0x465472:0xf1e9de;
            if(onDuty) upper=utility?0x313744:look==Look.Apron?0xeeeae2:0x262638;
            if(boot) {
                Attach(key+"Leg");
                Wrap(420,375,(p,u,v)=>Tone(RGB(v<.085f?0xfdf3e0:upper),
                    .98f+.09f*Cos(2*PI*u)+Groove(p.y-629)+Groove(p.y-696)),
                    Ring(616,23,25,at-5*s),Ring(628,24,25,at-5*s),Ring(669,22,23,at-2*s),
                    Ring(692,20,22,at),Ring(717,17,20,at));
            }
            bind=p=>Blend(key+"Leg",key+"Foot",InverseLerp(686,706,p.y));
            Wrap(605,268,(p,u,v)=>{
                float a=2*PI*u,x=Sin(a)*20,y=p.y,z=Cos(a);
                int sole=formal || utility?0x1d1a22:0xf4eee2;
                Color c=RGB(upper);
                if(y>=737) return Tone(RGB(y>744?0x574a41:sole),1+Groove(y-740));
                if(!formal && !flat && !boot) {
                    if(Abs(x)>16 && Abs(y-725+z*12)<3) c=RGB(look==Look.Bomber?0xf7edda:Pants);
                    if(z>.77f && y<727) c=Color.Lerp(RGB(0x87818a),Color.white,Line(Repeat(y,5)-2.5f,1));
                }
                return Tone(c,.91f+.092f*z+Groove(y-735)+.1f*Stitch(y-732,x));
            },Ring(flat?713:694,13,15,at),Ring(717,18,31,at,10),Ring(727,20,41,at,20),
              Ring(735,22,46,at,23),Ring(743,22,46,at,23),Ring(746,21,44,at,23),Ring(747,1,1,at,23));
        }

        // Pressed pleats have a flat face and a narrow folded return.
        static float Pleat(float a) {
            float t=Repeat(30*a/(2*PI),1);
            return 1.15f-3.35f*Line(t-.77f,.069f,.132f)-.45f*t;
        }

        void PleatedSkirt() {
            Attach("Hips");
            int start=points.Count;
            Vector3 DrapePoint(float u,float v) {
                float a=2*PI*u;
                float fold=Pleat(a)*SmoothStep(0,1,v*5);
                float fall=Pow(v,.86f);
                return new Vector3(157+Sin(a)*(46+49*fall+fold),304+323*v+v*3*Cos(a),
                    Cos(a)*(37+39*fall+fold));
            }
            PatchRaw(1616,988,ScaledSub(216,90),ScaledSub(80,24),DrapePoint,(p,u,v)=>{
                float a=u*PI*2;
                float light=.955f+.056f*Cos(a)+.047f*Pleat(a);
                return Tone(RGB(Pants),light+Weave(430*u,p.y)+Groove(v*323-317));
            });
            BindCloth(start,216,80,304,627,DrapePoint);
        }

        void Cap() {
            region=Region.Head;
            Attach("Head");
            const int navy=0x343c5a;
            Wrap(710,218,(p,u,v)=>{
                float seam=Repeat((u+1f/12)*360,60)-30;
                float light=.93f+.084f*Cos(2*PI*u)+Weave(u*350,p.y)+Groove(seam)+
                    .21f*Stitch(Abs(seam)-2,p.y)+Groove(p.y-82);
                return Tone(RGB(navy),light);
            },Ring(41,1,1),Ring(42,12,14),Ring(49,36,39),Ring(62,53,56),
              Ring(79,60,63),Ring(87,61,64),Ring(89,58,62));
            Patch(380,156,48,20,(u,v)=>{
                float x=2*u-1,curve=1-x*x;
                float z=Lerp(25+27*curve,35+62*Sqrt(curve),v);
                return new Vector3(157+49*x,87+6*v-7*curve,z);
            },(p,u,v)=>Tone(RGB(navy),.91f+Groove(40*v-37)+.18f*Stitch(40*v-34,p.x)));
            region=Region.Body;
        }

        void ShoulderBag() {
            // The sling runs continuously over the shoulder and around the
            // back. Both ends enter the top edge of the satchel.
            bool tote=look==Look.Trench || carry.StartsWith("shoulder");
            int leather=neutralBagColors?0xf4f2ee:(outfit?.bag ?? (tote?0xe2d4b9:look==Look.Denim?0x272932:0x644439));
            int side=outfit!=null?BagSide:look==Look.Denim?1:-1;
            Joint("Satchel","Hips",157+side*(tote?81:71),320);
            bind=p=>p.y<282?Blend("Chest","Hips",InverseLerp(234,282,p.y)):
                Blend("Hips","Satchel",SmoothStep(0,1,InverseLerp(282,321,p.y)));
            Vector3 Sling(float u,float v) {
                float a=2*PI*u,t=Abs(v*2-1);
                float across=tote?34+45*t:-41+114*t;
                float y=181+145*t-(tote?0:3)*Sin(a);
                if(outfit!=null) {
                    if(tote) across=33+46*t*t;
                    y-=3*Sin(PI*Clamp01(t*7));
                }
                float x=(across+Sin(a)*(tote?6:look==Look.Denim?8:5))*side;
                float clearance=outfit!=null?4:2.2f;
                if(outfit!=null && Collared) clearance+=4*(1-InverseLerp(202,219,y));
                var p=StrapPoint(x,y,v>.5f,clearance+Cos(a)*1.5f);
                if(outfit!=null) {
                    // Round the top of the shoulder before laying the strap
                    // on the chest. A section above the armscye is narrower
                    // than the sleeve and otherwise swallows the strap.
                    float wrap=Sin(PI*.5f*Clamp01(t/.105f));
                    float cap=(v>.5f?41:37)+Cos(a)*1.5f;
                    p.z=(v>.5f?1:-1)*Max(Abs(p.z),cap*(1-SmoothStep(0,1,InverseLerp(.12f,.38f,t))))*wrap;
                } else p.z*=SmoothStep(0,1,t*9);
                float tail=SmoothStep(0,1,InverseLerp(.84f,1,t));
                p.z=Lerp(p.z,(v>.5f?1:-1)*(tote?22:17),tail);
                return p;
            }
            // Evaluate the fitted path only for vertices.
            var strap=PaintPatch(122,768,(u,v)=>Tone(RGB(leather),.94f+.12f*Cos(u*2*PI)+
                .31f*Stitch(Abs(Sin(2*PI*u))*7-5,145*Abs(v*2-1))));
            SurfaceGrid(strap,122,768,ScaledSub(16,6),ScaledSub(104,16),Sling);
            Attach("Satchel");
            float w=tote?22:17,d=tote?41:32,x=side*(tote?81:71);
            Wrap(540,392,(p,u,v)=>{
                float a=u*2*PI;
                float fold=Sin(7*a+v*4)*.06f;
                float light=.94f+.12f*Cos(a)+fold+Groove(p.y-329)+.22f*Stitch(p.y-332,u*192);
                if(!tote) {
                    light+=Groove(p.y-351+7*Abs(Cos(a)));
                    if(Abs(Sin(a))>.9f) return Snap(Tone(RGB(leather),light),p.z,p.y-347);
                }
                return Tone(RGB(leather),light+Weave(u*185,p.y));
            },Ring(317,1,2,x),Ring(320,w-6,d,x),Ring(335,w,d,x),Ring(tote?406:377,w,d,x),
              Ring(tote?413:385,w-4,d-5,x),Ring(tote?415:388,1,1,x));
        }

        // Trace a strap on the same cross section as the jacket. Across
        // the open placket it bridges between the two lapel edges.
        Vector3 StrapPoint(float x,float y,bool front,float offset) {
            float gap=Opening(y);
            float lo=front?gap:PI*.5f,hi=front?PI*.5f:PI;
            float v=InverseLerp(172,JacketEnd,y);
            Vector3 p=default;
            for(int i=0;i<9;i++) {
                float a=(hi+lo)*.5f;
                p=shellPoint(InverseLerp(gap,2*PI-gap,a),v);
                if((p.x-157<Abs(x))==front) lo=a;
                else hi=a;
            }
            return new Vector3(157+x,y,p.z+(front?offset:-offset));
        }

        void Pack() {
            Attach("Chest");
            int bag=neutralBagColors?0xf4f2ee:(outfit?.bag ?? look switch {
                Look.Hoodie=>0xcdb8a2, Look.Rain=>0xb38ca5, Look.Bomber=>0x323956, _=>0x292a35
            });
            Wrap(690,512,(p,u,v)=>{
                float x=p.x-157,y=p.y;
                float detail=p.z<-86?PatchPocket(x,y-298,37,22)+Groove(y-216):0;
                return Tone(RGB(bag),.94f+.1f*Cos(4*PI*u)+detail+Weave(u*276,y));
            },Ring(183,12,9,0,-50),Ring(195,42,22,0,-58),Ring(221,52,30,0,-66),
              Ring(298,54,35,0,-66),Ring(326,48,29,0,-65),Ring(331,10,10,0,-65));
            foreach(int s in new[]{-1,1}) {
                Waist();
                Vector3 Harness(float u,float v) {
                    float a=2*PI*u;
                    float t=Min(1,v*2),down=Max(0,2*v-1);
                    float turn=SmoothStep(0,1,InverseLerp(.52f,1,down));
                    float y=213-33*Sin(t*PI)+down*91;
                    float x=s*(36+Sin(a)*7+7*down);
                    var p=StrapPoint(x,y,t>.5f,2.6f+Cos(a)*2);
                    if(v<.5f) {
                        p.z*=SmoothStep(0,1,Abs(t-.5f)*4);
                        p.z=Lerp(p.z,-60,1-SmoothStep(0,1,t*3));
                        if(outfit!=null) {
                            float k=Abs(t-.5f)*2;
                            float cap=(t>.5f?39:36)+Cos(a)*2;
                            p.y-=4*(1-SmoothStep(0,1,k*3));
                            p.z=(t>.5f?1:-1)*Max(Abs(p.z),cap*Sin(PI*.5f*Clamp01(k*2)));
                        }
                    }
                    if(turn>0) {
                        float theta=Lerp(.75f,2.32f,turn);
                        float gap=Opening(y);
                        var side=shellPoint(InverseLerp(gap,2*PI-gap,theta),InverseLerp(172,JacketEnd,y));
                        side.x=157+s*(side.x-157+2+Cos(a)*2);
                        side.y=y-6*Sin(a);
                        side.z-=22*turn;
                        p=Vector3.Lerp(p,side,SmoothStep(0,1,turn*5));
                    }
                    return p;
                }
                var strap=PaintPatch(128,516,(u,v)=>Tone(RGB(bag),.94f+.16f*Cos(u*2*PI)+Rib(24*u,186*v)+
                    .3f*Stitch(Abs(Sin(2*PI*u))*8-6,v*183)+(Abs(v-.69f)<.031f?.45f:0)));
                SurfaceGrid(strap,128,516,ScaledSub(16,6),ScaledSub(80,14),Harness);
            }
        }
    }
}
