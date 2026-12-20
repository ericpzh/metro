using Metro.Build;
using Metro.View;
using UnityEngine;
using static UnityEngine.Mathf;
using CutKind=Metro.View.StaffUniformCut;
using Mark=Metro.View.StaffUniformMark;
using Hat=Metro.View.StaffUniformHat;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        readonly StaffRole role;
        readonly StaffUniformSpec uniform;
        bool onDuty=>look is Look.Uniform or Look.Apron;
        bool dutyHat=>onDuty && uniform.Hat!=Hat.None;
        bool utility=>onDuty && role is StaffRole.Mechanic or StaffRole.Cleaner or StaffRole.Security;
        bool gloved=>onDuty && (Has(Mark.Gloves) || role==StaffRole.Cleaner);
        bool Has(Mark type)=>uniform.Mark==type || uniform.Extra==type;
        bool doubleRow=>uniform.Cut==CutKind.DoubleBreasted;
        bool blazer=>doubleRow || uniform.Cut==CutKind.Blazer;
        bool vest=>uniform.Cut is CutKind.HighVisibility or CutKind.Vest;
        bool apron=>look==Look.Apron;
        bool trades=>role is StaffRole.Mechanic or StaffRole.Cleaner;
        bool epaulettes=>Has(Mark.Epaulettes) || role is StaffRole.Security or StaffRole.Driver;
        int jacket=>vest?uniform.Accent:uniform.Shirt;
        int blouse=>blazer?0xf3f5fc:uniform.Shirt;
        int facing=>vest?uniform.Trim:uniform.Accent;
        int hardware=>role==StaffRole.Security?0xcbd9e6:0xeabf73;
        const int Leather=0x242637,Silver=0xdce8ea;

        public TurnaroundPassenger(Transform root,Body adult,StaffRole role,StaffUniformSpec spec,int style)
            : this(root,adult,spec.Cut is CutKind.Apron or CutKind.StripedApron?Look.Apron:Look.Uniform,style) {
            if(adult is not (Body.Woman or Body.Man)) throw new System.ArgumentOutOfRangeException(nameof(adult));
            this.role=role;
            uniform=spec;
        }

        // All tailoring is measured on the same body surface. Raised pieces
        // track the changing radius at the shoulder, chest and waist.
        Vector3 Tunic(float a,float y,float lift=0) {
            float shoulder=SmoothStep(0,1,InverseLerp(170,198,y));
            float waist=SmoothStep(0,1,InverseLerp(212,284,y));
            float hip=SmoothStep(0,1,InverseLerp(285,347,y));
            float width=Lerp(22,Lerp(man?73:62,(trades?57:man?52:47),waist),shoulder);
            float depth=Lerp(22,Lerp(man?43:46,trades?41:37,waist),shoulder);
            float z=Cos(a),x=Sin(a);
            float ease=(blazer || vest?2:0)+hip*(trades?10:13);
            return new Vector3(157+x*(width+ease+lift),y,z*(depth+ease+lift)+3*shoulder*(1-waist));
        }

        void UniformTop() {
            Waist();
            float end=blazer?354:trades?342:vest?330:306;
            ShirtPanel(1216,632,112,64,(u,v)=>Tunic((u-.5f)*2*PI,Lerp(170,end,v)),(p,u,v)=>{
                float a=(u-.5f)*2*PI,s=Abs(a)*53,y=p.y,x=p.x-157;
                float c=Cos(a),w=Abs(x);
                float light=.95f+.064f*c-.11f*Sin(a)*Sin(a)*SmoothStep(0,1,InverseLerp(211,256,y))+Weave(a*50,y);
                light+=Crease(y-275-.32f*w,4,.09f)*SmoothStep(0,1,w/42);
                light+=Groove(y-end+4)+.15f*Stitch(y-end+6,s);
                Color cloth=RGB(jacket);
                if(trades) {
                    float seam=y-216+10*Abs(Sin(a));
                    if(seam<0 && uniform.Cut==CutKind.TwoTone) cloth=RGB(facing);
                    if(Abs(seam)<(Has(Mark.Piping)?2:1)) cloth=RGB(uniform.Trim);
                    light+=Groove(seam-2);
                }
                if(Has(Mark.Reflective) || role==StaffRole.Mechanic) {
                    float d=Abs(y-266);
                    if(d<9) cloth=RGB(uniform.Accent);
                    if(d<4) cloth=RGB(Silver);
                    light+=Groove(d-9);
                }
                if(Has(Mark.ChestStripe) && Abs(y-220)<5) cloth=RGB(uniform.Trim);
                if(c<0) {
                    light+=Groove(y-213+8*c);
                    if(blazer) light+=Groove(x);
                    if(trades && Abs(x)<20 && Abs(y-237)<8) {
                        cloth=RGB(Leather);
                        if(Abs(x)<15 && Abs(y-237)<4 && Repeat(x,5)<3) cloth=RGB(Silver);
                    }
                } else {
                    float opening=Max(0,(vest?259:252)-y)*(doubleRow?.35f:.47f);
                    bool inset=(vest || blazer) && s<opening;
                    if(inset) cloth=RGB(blouse);
                    if((blazer || vest) && !inset) {
                        light+=Groove(s-opening);
                        if(Has(Mark.Piping) && s-opening<2) cloth=RGB(uniform.Accent);
                        if(y>280 && y<320) light+=Groove(y-303+.28f*(w-35))*Line(w-36,12);
                    } else if(!apron) {
                        light+=Groove(s-4);
                        if(trades) {
                            if(s<2.2f) cloth=RGB(Leather);
                            if(s<.95f) light+=.6f+.35f*Sin(3*y);
                        } else cloth=Snap(cloth,s,Repeat(y-179,26)-13);
                    }
                    if((epaulettes || trades) && !blazer && !vest) {
                        light+=PatchPocket(s-30,y-238,14,16);
                        cloth=Snap(cloth,s-30,y-229);
                    }
                }
                return Tone(cloth,light);
            });
            if(utility || !blazer && !vest && !apron) DutyBelt();
            if(apron) ShopApron();
            if(Has(Mark.Harness) || uniform.Cut==CutKind.HighVisibility) {
                foreach(int sign in new[]{-1,1})
                    Patch(82,480,8,52,(u,v)=>Tunic(sign*(.70f-.21f*v)+(u-.5f)*.245f,182+110*v,2),
                        (p,u,v)=>RGB(Abs(u-.5f)<.22f?Silver:uniform.Accent));
            }
            if(blazer || vest && !utility) {
                for(int i=0;i<3;i++) {
                    float y=250+24*i;
                    Stud(doubleRow?-.275f:0,y);
                    if(doubleRow) Stud(.275f,y);
                }
            }
            if(Has(Mark.Lanyard) || role==StaffRole.Office) Lanyard();
            if(role==StaffRole.Security || Has(Mark.Badge) || role==StaffRole.Ticketing || role==StaffRole.Driver)
                Insignia();
            Attach("Chest");
            Collar();
        }

        void Stud(float a,float y) {
            Patch(40,40,12,8,(u,v)=>Tunic(a+v*.061f*Sin(u*2*PI),y+v*3.5f*Cos(u*2*PI),1+1.6f*(1-v*v)),
                (p,u,v)=>Tone(RGB(hardware),1.23f-.2f*Cos(u*2*PI)-.49f*Line(v-.94f,.09f)));
        }

        void Collar() {
            bool contrast=Has(Mark.CollarAndCuffs);
            int band=contrast?uniform.Accent:blouse;
            Wrap(368,96,(p,u,v)=>Tone(RGB(band),.94f+Groove(p.y-168)),
                Ring(164,18,19),Ring(170,22,24),Ring(179,31,34));
            foreach(int sign in new[]{-1,1}) {
                if(blazer) {
                    Patch(126,366,14,40,(u,v)=>{
                        float y=177+83*v;
                        float inner=Max(0,252-y)*(doubleRow?.0066f:.0089f);
                        float notch=Line(y-203,1,3)*.16f;
                        float width=(.38f+.09f*Sin(v*PI)-notch)*(1-v*v);
                        return Tunic(sign*(inner+u*width),y-4*u,2+2*(1-u));
                    },(p,u,v)=>Tone(RGB(Has(Mark.Piping)&&u<.12f?uniform.Accent:jacket),
                        1.15f-.18f*u+Groove(p.y-200+4*u)));
                }
                Patch(112,146,14,20,(u,v)=>{
                    float a=Lerp(.015f+.71f*u,.34f,v);
                    float y=Lerp(168+7*u,201,v);
                    return Tunic(sign*a,y,4+3*Sin(v*PI));
                },(p,u,v)=>Tone(RGB(band),1.08f-.17f*u+Groove(u*23-1)));
            }
            bool scarf=Has(Mark.Scarf) || role==StaffRole.Ticketing && !Has(Mark.Tie);
            bool tie=Has(Mark.Tie) || Has(Mark.StripedTie) || role==StaffRole.Driver && !Has(Mark.Harness);
            if(!scarf && !tie) return;
            int silk=vest?uniform.Trim:uniform.Accent;
            if(scarf) {
                Wrap(344,87,(p,u,v)=>Tone(RGB(v<.15f?hardware:silk),.84f+.18f*Cos(2*PI*u)),
                    Ring(166,21,22),Ring(173,25,30),Ring(179,27,34));
                for(int i=0;i<2;i++) {
                    float dir=i==0?1:-1;
                    Patch(108,252,14,26,(u,v)=>Tunic(.1f+dir*(.48f*v+.085f*Sin(v*PI))+
                        (u-.5f)*(.23f+.19f*v),176+v*(i==0?38:51)+u*8,6+4*Sin(v*PI)),
                        (p,u,v)=>Tone(RGB(v>.80f && v<.89f?hardware:silk),.97f+.18f*Sin(2*PI*u+v)));
                }
            } else {
                Patch(128,398,18,38,(u,v)=>{
                    float y=180+v*(blazer||vest?73:108)-Abs(2*u-1)*9*v;
                    return Tunic((u-.5f)*(.175f+.21f*v),y,1+4*(1-v));
                },(p,u,v)=>Tone(RGB(Has(Mark.StripedTie) && Repeat(p.y+u*9,17)<4?hardware:silk),
                    1.08f-.26f*u-.12f*Line(v-.05f,.04f)));
            }
            Wrap(108,82,(p,u,v)=>Tone(RGB(silk),.93f+.19f*Cos(2*PI*u)),
                Ring(172,7,6,scarf?5:0,29),Ring(178,10,9,scarf?5:0,36),Ring(186,5,6,scarf?5:0,41));
        }

        void Insignia() {
            bool shield=role==StaffRole.Security;
            Patch(128,98,16,14,(u,v)=>{
                float shape=shield?1-.7f*v*v:1;
                return Tunic((Has(Mark.Scarf) || role==StaffRole.Ticketing?-.63f:.62f)+(u-.5f)*(shield?.32f:.45f)*shape,
                    206+(shield?20:10)*v,4+Sin(u*PI));
            },(p,u,v)=>{
                float x=Abs(u-.5f),y=Abs(v-.5f);
                if(x>.42f || y>.39f) return RGB(hardware);
                if(shield) return RGB(y+.8f*x<.27f?hardware:Leather);
                return RGB(x<.32f && y<.1f || u<.22f?Silver:Leather);
            });
        }

        void Lanyard() {
            foreach(int side in new[]{-1,1})
                Patch(40,384,6,40,(u,v)=>Tunic(side*.64f*(1-v)+(u-.5f)*.083f,173+86*v,6),
                    (p,u,v)=>RGB(u<.2f?hardware:uniform.Trim));
            Patch(112,148,10,14,(u,v)=>Tunic((u-.5f)*.407f,255+v*29,7),
                (p,u,v)=>{
                    if(u<.06f || u>.94f || v<.19f || v>.84f) return RGB(facing);
                    if(v<.59f && Abs(u-.5f)<.23f) return RGB(0x859aac);
                    return RGB(v>.66f && v<.73f && Abs(u-.5f)<.28f?Leather:0xf8f6ee);
                });
        }

        void DutyBelt() {
            Patch(812,90,96,8,(u,v)=>Tunic((u-.5f)*2*PI,290+17*v,2.3f),
                (p,u,v)=>{
                    float x=Abs(u-.5f)*320;
                    if(x<11) return RGB(x>8 || Abs(v-.5f)>.30f?hardware:0x484c58);
                    if(Repeat(x-20,55)<6) return RGB(Pants);
                    return Tone(RGB(trades?Pants:Leather),1+.2f*Stitch(v*17-3,x));
                });
            if(!utility) return;
            foreach(int side in new[]{-1,1}) {
                if(role==StaffRole.Cleaner && side<0) continue;
                bool radio=role==StaffRole.Security && side<0;
                float center=side*.84f;
                Patch(148,178,26,24,(u,v)=>{
                    float bevel=SmoothStep(0,1,Min(Min(u,1-u),Min(v,1-v))*9);
                    return Tunic(center+(u-.5f)*(radio?.34f:.55f),radio?273+v*42:285+v*35,2+9*bevel);
                },(p,u,v)=>{
                    if(radio) return RGB(v<.17f && u<.3f?0xdd5c4e:v<.52f && Repeat(v*40,3)<1?0x586179:Leather);
                    Color c=RGB(role==StaffRole.Cleaner?uniform.Accent:Leather);
                    return Snap(Tone(c,1.12f+Groove(v*35-13)+.15f*Stitch(u*29-3,v*35)),u*29-15,v*35-9);
                });
                if(radio) Wrap(44,112,(p,u,v)=>RGB(Leather),
                    Ring(253,1.2f,1.2f,-40,33),Ring(282,1.8f,2,-40,34));
            }
        }

        void ShopApron() {
            int denim=uniform.Accent;
            foreach(int side in new[]{-1,1}) {
                Patch(88,345,10,32,(u,v)=>Tunic(side*(.85f-.34f*v)+.2f*(u-.5f),177+57*v,2),
                    (p,u,v)=>Tone(RGB(denim),1+.3f*Stitch(u*10-2,p.y)));
            }
            Color Canvas(float x,float y) {
                if(uniform.Cut==CutKind.StripedApron && Repeat(x,11)<1.7f) return RGB(uniform.Trim);
                return Tone(RGB(denim),.98f+Weave(x,y));
            }
            Patch(648,400,56,36,(u,v)=>Tunic((2*u-1)*(.68f+.69f*v*v),217+92*v,4),
                (p,u,v)=>{
                    float x=p.x-157,y=p.y;
                    var c=Canvas(x,y);
                    if(v<.07f) c=RGB(uniform.Trim);
                    // Embroidered coffee cup with a contrasting saucer.
                    if(Abs(x)<10 && Abs(y-248)<12) {
                        if(y>244 && y<254 && Abs(x)<7-(y-244)*.24f || Abs(y-257)<1.3f ||
                           y<242 && Abs(x-2*Sin(y*.6f))<1.2f) c=RGB(0xfff0d9);
                    }
                    return Snap(c,Abs(x)-25,y-227);
                });
            Patch(768,86,92,8,(u,v)=>Tunic(2*PI*u,289+20*v,5),
                (p,u,v)=>Tone(RGB(denim),.85f+.33f*Stitch(v*20-3,u*320)));
            Attach("Hips");
            Vector3 Panel(float u,float v) {
                float a=Lerp(-1.38f,1.38f,u),fall=SmoothStep(0,1,v*2.8f);
                var top=Tunic(a,304,4.7f);
                float w=Sin(a);
                return new Vector3(Lerp(top.x,157+(66+10*v)*w,fall),304+152*v,
                    Lerp(top.z,(49+4*v)*Cos(a)+6*w*w,fall));
            }
            int start=points.Count;
            Patch(748,574,72,44,Panel,(p,u,v)=>{
                float x=(u-.5f)*170,y=p.y;
                float d=Max(Abs(x)-41,Abs(y-368)-24);
                float seam=Min(85-Abs(x),456-y);
                var c=Canvas(x,y);
                if(seam<4 || d<0 && y<349) c=RGB(uniform.Trim);
                return Tone(c,1-.14f*Abs(u-.5f)+Groove(d)+Groove(seam-5)+
                    (d<0?.27f*Stitch(d+2,x+y)+Groove(x):0));
            });
            BindCloth(start,72,44,304,456,Panel);
        }

        // Follow the actual shoulder rows and their weights. A flat board
        // fixed to the chest would lift off the cloth as the arm swings.
        void ShoulderBoard(int s,int start,int stride,int[] rim) {
            var origin=PaintPatch(132,86,(u,v)=>Snap(RGB(u>.57f && u<.89f && Repeat(u*100,12)<5?hardware:
                blazer?Pants:uniform.Accent),u*38-6,v*21-11));
            int sw=ScaledTex(132),sh=ScaledTex(86);
            int crown=rim.Length*(s>0?1:3)/4;
            int halfSpan=Min(5,Min(crown,rim.Length-1-crown));
            int width=halfSpan*2+1;
            for(int j=-2;j<=6;j++) for(int i=-halfSpan;i<=halfSpan;i++) {
                int source=j<0?rim[crown+i]+j*shirtStride:start+j*stride+crown+i;
                if(j<0) while(source<0) source+=shirtStride;
                if(source>=points.Count) source=points.Count-1;
                int n=points.Count;
                points.Add(points[source]+Vector3.up*(1.4f*Pixel));
                weights.Add(weights[source]);
                uv.Add(new Vector2(origin.x+sw*(j+2)/8f,origin.y+sh*(i+halfSpan)/(float)(width-1))/Size);
                if(j==-2 || i==-halfSpan) continue;
                indices.Add(n-width-1); indices.Add(n-width); indices.Add(n);
                indices.Add(n-width-1); indices.Add(n); indices.Add(n-1);
            }
        }

        void UniformSleeve(int s,string key) {
            bind=p=>Blend(key+"Arm",key+"Forearm",SmoothStep(0,1,InverseLerp(271,319,p.y)));
            bool rolled=apron || role==StaffRole.Cleaner || role==StaffRole.Security && !blazer;
            int fabric=vest?uniform.Shirt:jacket;
            float r=trades?23:20;
            Section C(float y,float center,float radius,float z=0)=>Ring(y,radius,1.05f*radius,s*center,z);
            Color Cloth(Vector3 p,float u,float v) {
                float y=p.y,x=u*2*PI*r,side=s*Sin(u*2*PI),z=Cos(2*PI*u);
                float cuff=(rolled?267:358)-y;
                float light=Lerp(.95f+.044f*z,.93f+.083f*z,SmoothStep(0,1,InverseLerp(210,250,y)))
                    +Weave(x,y)+Crease(y-295+side*11,4,.085f);
                Color c=RGB(fabric);
                if(uniform.Cut==CutKind.TwoTone && y<216) c=RGB(uniform.Accent);
                if(Has(Mark.Piping) && side>.98f) c=RGB(uniform.Trim);
                if(Has(Mark.Reflective) && Abs(y-231)<7) c=RGB(Silver);
                if(Has(Mark.Armband) && s==1 && Abs(y-238)<13) c=RGB(uniform.Accent);
                if((Has(Mark.SleeveBadge) || role==StaffRole.Security) && side>.55f &&
                    Abs(z-.46f)<.40f && Abs(y-217)<10-6*Abs(z-.46f))
                    c=RGB(Abs(z-.46f)<.2f && Abs(y-217)<4?hardware:Pants);
                if(cuff<14) {
                    if(Has(Mark.CollarAndCuffs) || rolled) c=RGB(uniform.Accent);
                    if(blazer && cuff<4) c=RGB(blouse);
                    light+=Groove(cuff-12)+.2f*Stitch(cuff-9,x);
                }
                if((Has(Mark.CuffBands) || role==StaffRole.Driver) &&
                   (Abs(cuff-19)<2 || Abs(cuff-26)<1.5f)) c=RGB(hardware);
                return Tone(c,light+Groove(x-PI*r)*SmoothStep(0,1,InverseLerp(219,245,y)));
            }
            if(rolled) SetInSleeve(s,key,436,322,Cloth,C(242,63,r),C(253,66,r-2),C(257,67,r+1),C(266,70,r+1),C(268,71,13));
            else SetInSleeve(s,key,448,590,Cloth,C(242,63,r),
                C(267,72,r-1,-2),C(284,79,r,-3),C(296,82,r-1,-3),C(309,86,r-1,-2),
                C(321,91,r-1),C(337,99,r-1,3),C(345,103,15,5),C(357,109,14,7),C(360,110,9,7));
        }

        Color Glove(float along,float u)=>Tone(RGB(along<-22?uniform.Trim:uniform.Accent),
            .92f+.11f*Cos(2*PI*u)+Groove(along+19));
        Color DutyTwill(float y,float x,float z,float light) {
            int cloth=Pants;
            if(role==StaffRole.Security && Abs(z)<.085f) cloth=uniform.Trim;
            if(role==StaffRole.Mechanic) {
                if(Abs(y-525)<34 && z>.36f) light-=.19f-.07f*Line(Abs(y-525)-28,1);
                if(Abs(y-648)<11) cloth=uniform.Accent;
                if(Abs(y-648)<5) cloth=Silver;
            }
            if(role==StaffRole.Cleaner && Abs(y-674)<4) cloth=uniform.Accent;
            return Tone(RGB(cloth),light);
        }

        void UniformHat() {
            if(!dutyHat) return;
            region=Region.Head;
            Attach("Head");
            bool hard=uniform.Hat==Hat.HardHat,peak=uniform.Hat==Hat.Peaked;
            int color=uniform.HatColor;
            Color Crown(Vector3 p,float u,float v) {
                float y=p.y,x=p.x-157;
                float light=.96f+.09f*Cos(2*PI*u);
                Color c=RGB(color);
                if(peak) {
                    if(y>69) c=RGB(0x1c2130);
                    if(Abs(y-78)<1.6f || Abs(y-63)<1) c=RGB(hardware);
                    light+=Groove(y-69);
                } else if(hard) {
                    if(Abs(x)<8) light+=.12f+Groove(Abs(x)-7);
                    if(Abs(y-75)<2) c=RGB(Silver);
                } else light+=Groove(Repeat(u*360,60)-30)+Weave(360*u,y);
                if(p.z>38) {
                    float dy=y-(peak?59:70);
                    if(Abs(x)*.42f+Abs(dy)<7) c=RGB(peak?hardware:Silver);
                    if(Abs(x)<3 && Abs(dy)<3) c=RGB(color);
                }
                return Tone(c,light);
            }
            if(peak) Wrap(746,235,Crown,Ring(34,1,1,0,6),Ring(37,39,43,0,7),
                Ring(44,66,69,0,7),Ring(50,69,72,0,6),Ring(69,61,65),
                Ring(83,61,65),Ring(85,57,61));
            else if(hard) Wrap(700,230,Crown,Ring(33,1,1),Ring(36,23,26),Ring(48,48,51),
                Ring(70,61,64),Ring(80,62,66),Ring(84,68,74,0,5),Ring(88,69,75,0,6),Ring(90,56,60));
            else if(uniform.Hat==Hat.Visor) Wrap(644,128,Crown,
                Ring(65,53,58),Ring(68,59,61),Ring(85,62,65),Ring(87,55,59));
            else Wrap(644,208,Crown,Ring(41,1,1),Ring(43,17,18),Ring(50,37,40),
                Ring(63,54,57),Ring(81,61,64),Ring(87,61,64),Ring(89,58,62));
            if(!hard) Patch(380,146,48,18,(u,v)=>{
                float x=2*u-1,curve=1-x*x;
                float z=Lerp(26+30*curve,38+(peak?54:62)*Sqrt(curve),v);
                return new Vector3(157+49*x,84+8*v-5*curve,z);
            },(p,u,v)=>Tone(RGB(peak?0x151828:color),.91f+Groove(40*v-37)+.18f*Stitch(40*v-34,p.x)));
            region=Region.Body;
        }
    }
}
