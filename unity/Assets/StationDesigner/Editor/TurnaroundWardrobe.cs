using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    // Paint in garment space at atlas resolution. The banding, stitches and
    // folds remain continuous when a panel swings through a profile view.
    internal sealed partial class TurnaroundPassenger {
        static float Line(float d,float radius,float edge=.24f) =>
            SmoothStep(0,1,InverseLerp(radius+edge,radius-edge,Abs(d)));
        static Color Tone(Color c,float light) => new(c.r*light,c.g*light,c.b*light,1);
        static Color Metal(float t) => Color.Lerp(RGB(0xb77742),RGB(0xffecac),t);
        static Color Knit(float u,float v,int dark,int light) {
            float a=u*2*PI;
            return Color.Lerp(RGB(dark),RGB(light),.43f+.33f*Cos(a-.4f)+.07f*Cos(a*6+3*v)+.035f*Sin(88*a));
        }

        static Color Boot(Vector3 p,float u,float v) {
            float a=PI*2*u;
            float x=Sin(a)*17,y=v*103-3;
            var c=Knit(u,v,0x201e30,0x464054);
            if(y>92) return RGB(y>94?0x201922:0x14111b);
            if(y<4 || y>20 && y<29) {
                c=Tone(c,1.19f);
                if(Line(y-3,.63f)+Line(y-21,.6f)+Line(y-28,.7f)>.5f) c=RGB(0x1d1a2b);
                float d=Vector2.Distance(new Vector2(x,y),new Vector2(12,24));
                if(Cos(a)>0 && d<2.5f) return Metal((26-y)/4);
            }
            if(Cos(a)>0 && y>30 && y<77) {
                float r=Abs(x);
                c=Tone(c,1-.45f*Line(r,6));
                float q=Repeat(y-32,8)-4;
                float ring=Sqrt(Pow(r-6,2)+q*q);
                c=Color.Lerp(c,Metal(.4f+.2f*q),Line(ring-1.05f,.52f));
                if(r<6.5f) {
                    float lace=Abs(q)-r*.63f;
                    c=Color.Lerp(c,RGB(0x171422),Line(lace,1.18f));
                    c=Color.Lerp(c,RGB(0x665968),Line(lace+.5f,.24f));
                }
            }
            return Tone(c,1-.32f*Line(y-80+.019f*x*x,.52f));
        }

        void Bodice() {
            Attach("Chest");
            Wrap(412,90,(p,u,v)=>Tone(RGB(p.y>169&&p.y<173?0x41606b:0xefeae7),.94f+.05f*Cos(16*PI*u)),
                 new(162,141,173,18),new(165,139,175,19),new(169,139,175,20),new(174,139,175,21),new(176,139,175,21),new(182,134,180,25));
            Waist();
            Wrap(1640,748,(p,u,v)=>{
                float y=p.y,a=2*PI*u;
                float x=Abs(p.x-157);
                float seam=22-1.4f*Sin((y-179)*.06f)-12*SmoothStep(0,1,InverseLerp(233,255,y));
                var wool=Knit(u,v,0x222135,0x433e55);
                if(y<180 || y<253 && x<seam && Cos(a)>0) {
                    float pleat=Repeat(x+1.5f,6)-3;
                    var silk=Color.Lerp(RGB(0xf9f5f0),RGB(0xaaa4b4),
                        .17f+.19f*Sin(pleat)+.46f*Line(pleat,.49f)+.21f*InverseLerp(220,252,y));
                    if(x<4.3f) silk=RGB(x<3.7f?0xf7f0e9:0xaaa3ad);
                    if(Cos(a)>0 && x<3 && y>202) {
                        float d=Repeat(y-205,14)-7;
                        if(x*x+d*d<4.7f) silk=Metal(.52f-d*.28f);
                    }
                    float stitch=Line(x-3.1f,.17f,.13f)*Line(Repeat(y,2)-1,.54f,.15f);
                    return Tone(silk,1-.2f*stitch);
                }
                if(y<252 && Cos(a)>0 && x<seam+3)
                    return Color.Lerp(RGB(0x272032),RGB(0xc69865),Line(x-seam-1.43f,.31f,.18f));
                if(y>250 && y<291) {
                    float t=y+.0026f*x*x;
                    wool=Tone(wool,.9f);
                    if(Line(t-262,4.3f)+Line(t-281,4.3f)>.5f) {
                        wool=Line(t-262,3.1f)+Line(t-281,3.1f)>.5f ? RGB(0x4e4050):RGB(0x201c2c);
                        float strap=Min(Abs(t-262),Abs(t-281));
                        wool=Tone(wool,1+.44f*Line(strap-2.37f,.17f,.14f)*Line(Repeat(x,2)-1,.58f,.16f));
                        if(Cos(a)>0 && x<9) {
                            wool=RGB(0x563e40);
                            float rim=Max(x*.41f,strap);
                            wool=Color.Lerp(wool,Metal(.3f+.53f*Cos(.47f*t)),Line(rim-3.2f,.5f,.18f));
                            if(x<3.1f) wool=Color.Lerp(wool,Metal(.68f),Line(strap,.46f,.18f));
                        }
                    }
                    if(Cos(a)>0 && x>13 && x<29) {
                        float offset=Repeat(t-252,19)-9.5f;
                        float dist=Sqrt(Pow(x-21,2)+offset*offset);
                        wool=Color.Lerp(wool,RGB(0x151424),Line(dist,3.14f));
                        wool=Color.Lerp(wool,Metal(.5f-.24f*offset),Line(dist,2.31f));
                    }
                }
                return Tone(wool,1-.32f*Line(y-296,.91f)-.22f*Line(x-33,.48f));
            },new(174,142,173,22),new(178,131,184,27),new(184,115,199,33),
              new(194,108,206,37),new(212,113,203,43,5),new(228,113,201,46,8),
              new(243,119,197,39,5),new(251,121,195,35,4),new(262,120,196,34,3),
              new(284,119,197,34,2),new(297,116,200,36,1),new(300,120,196,34));
            bind=p=>Blend("Chest","Ribbon",InverseLerp(177,205,p.y));
            foreach(int s in new[]{-1,1}) {
                float x=157+12*s;
                Wrap(156,156,Bow,new(190,x-4,x+4,4,44),new(202,x-6,x+5,4,50),
                    new(216,x-7+s*3,x+6+s*3,2,56),new(219,x-6+s*4,x+4+s*4,1,56));
                Wrap(206,132,Bow,new(177,x-3+6*s,x+3+6*s,4,36),new(181,x-10,x+10,7,38),
                    new(188,x-11,x+11,8,40),new(195,x-9,x+9,8,42),new(202,x-3+4*s,x+3+4*s,3,44));
                string key=s>0?"Left":"Right";
                Sleeve(s,key,false);
                bind=p=>Blend("Chest","Ribbon",InverseLerp(177,205,p.y));
            }
            Wrap(100,90,(p,u,v)=>{
                float light=Cos(2*PI*u)*Sin(PI*v);
                var enamel=Color.Lerp(RGB(0x215262),RGB(0x7cd3c6),.47f+light*.4f+.26f*Sin(2*PI*v));
                return Color.Lerp(Metal(.5f+Sin(PI*2*v)*.4f),enamel,SmoothStep(0,1,InverseLerp(.49f,.62f,light)));
            },new(182,156,158,1,46),new(185,152,162,5,47),new(189,151,163,6,48),
              new(193,152,162,5,48),new(196,156,158,1,47));
        }

        static Color Bow(Vector3 p,float u,float v) {
            float crease=Sin(PI*2*v+Sin(2*PI*u)*1.2f);
            var c=Color.Lerp(RGB(0x346370),RGB(0xa4d9d0),.62f+.31f*crease+.07f*Cos(4*PI*u));
            float fold=Line(v-.45f-.07f*Cos(PI*2*u),.04f,.044f);
            c=Tone(c,1-.28f*fold-.38f*Line(v-.89f,.026f,.01f));
            return Color.Lerp(c,RGB(0xc8f3df),.65f*Line(v-.843f,.012f,.008f));
        }

        void Sleeve(int s,string key,bool knitted) {
            Attach(key+"Arm");
            Section Pair(float y,float a,float b,float depth) => s>0 ?
                new Section(y,a,b,depth) : new Section(y,314-b,314-a,depth);
            Wrap(754,408,(p,u,v)=>{
                float a=2*PI*u;
                if(knitted) return Tone(Knit(u,v,0x95463f,0xd88569),p.y>238?.88f+.046f*Cos(54*a):1);
                float y=p.y;
                float gather=a*9+.05f*y;
                float fold=Cos(gather)*.4f+Cos(2*gather)*.18f+.07f*Sin(a*6);
                float k=.62f+.28f*Cos(a-.35f)+fold*InverseLerp(202,242,y);
                if(y>240 && y<249) {
                    var cuff=Knit(u,v,0x375667,0x639e9e);
                    float trim=Line(Abs(y-244.5f)-3.21f,.37f,.18f);
                    float knot=Line(Abs(Repeat(u*28,1)-.5f)*5+Abs(y-244.5f)-1.8f,.31f,.17f);
                    return Color.Lerp(cuff,Metal(.78f),trim+.72f*knot);
                }
                if(y>249) k=.58f+.34f*Cos(13*a)+.08f*Sin(26*a)-.23f*InverseLerp(261,249,y);
                var silk=Color.Lerp(RGB(0xada7b7),RGB(0xfffbf4),k);
                float lace=Line(y-262-1.18f*Cos(26*a),.33f,.17f);
                return Tone(silk,1-.26f*lace-.15f*Line(Sin(a+.04f),.018f,.006f));
            },Pair(184,189,196,9),Pair(191,186,208,21),Pair(207,188,220,27),
              Pair(229,196,232,27),Pair(235,196,234,25),Pair(241,199,230,18),
              Pair(248,202,236,17),Pair(259,knitted?205:200,knitted?239:242,knitted?16:20),
              Pair(265,knitted?207:201,knitted?240:245,knitted?16:19),Pair(266,207,240,15));
        }

        void Skirt() {
            int[] upper=new int[Panels],lower=new int[Panels];
            for(int i=0;i<Panels;i++) {
                upper[i]=joints["Pleat"+i];
                lower[i]=joints["Hem"+i];
            }
            bind=p=>{
                float ring=Repeat(Atan2((p.x-159)/1.21f,p.z)*Panels/(2*PI),Panels);
                int a=FloorToInt(ring)%Panels,b=(a+1)%Panels;
                float mix=ring-Floor(ring);
                float weight=SmoothStep(0,1,InverseLerp(303,359,p.y));
                float tip=SmoothStep(0,1,InverseLerp(360,438,p.y));
                if(tip==0) return new BoneWeight {
                    boneIndex0=joints["Hips"],weight0=1-weight,
                    boneIndex1=upper[a],weight1=weight*(1-mix),boneIndex2=upper[b],weight2=weight*mix
                };
                return new BoneWeight {
                    boneIndex0=upper[a],weight0=(1-tip)*(1-mix),boneIndex1=upper[b],weight1=(1-tip)*mix,
                    boneIndex2=lower[a],weight2=tip*(1-mix),boneIndex3=lower[b],weight3=tip*mix
                };
            };
            foreach(bool liner in new[]{false,true}) {
                Vector3 Drape(float u,float v) {
                    float a=u*PI*2,x=Sin(a),z=Cos(a);
                    float hem=454-15*SmoothStep(0,1,Abs(x)*1.56f)+2*x+1.7f*Cos(8*a);
                    float y=Lerp(liner?404:290,liner?hem+14+4*Cos(12*a):hem,v);
                    float r=1-Pow(1-InverseLerp(290,hem,y),1.27f);
                    float folds=(2.9f*Cos(8*a+.55f*v)+1.4f*Sin(16*a))*r*r;
                    if(liner) folds+=2.7f*Cos(24*a)-5;
                    return new Vector3(159+x*(39+61*r+folds),y,z*(34+49*r+folds));
                }
                Patch(liner?1728:2816,liner?242:770,192,liner?18:40,Drape,(p,u,v)=>{
                    float a=u*2*PI,side=Abs(Sin(a));
                    if(liner) {
                        var c=Color.Lerp(RGB(0xaaa6ba),RGB(0xfff9f4),.52f+.43f*Cos(24*a)-.22f*Cos(48*a));
                        return Tone(c,.75f+.25f*SmoothStep(0,1,InverseLerp(.67f,1,v))-.18f*Line(v-.941f,.01f,.004f));
                    }
                    float ridge=Cos(8*a+.55f*v);
                    float seam=side-.63f+.07f*v;
                    float light=.055f*Cos(2*a)+.05f*Cos(a-.25f)+.088f*ridge*v+.035f*Sin(16*a)*v;
                    light-=.16f*Line(seam,.045f,.04f)*v+.08f*SmoothStep(0,1,InverseLerp(0,.04f,seam));
                    float border=(1-v)*157;
                    var jade=Color.Lerp(RGB(0x98c7bb),RGB(0x548e9e),v);
                    jade=Color.Lerp(jade,RGB(0x26546c),Line(border-15,4.25f));
                    jade=Color.Lerp(jade,RGB(0xbde0d1),Line(border-21,.55f));
                    jade=Color.Lerp(jade,RGB(0x24475c),Line(border-1,.83f));
                    jade=Color.Lerp(jade,RGB(0x335867),Line(seam,.0045f,.002f)*.74f);
                    if(Abs(seam-.014f)<.0027f && Repeat(v*54,1)<.58f) jade=Tone(jade,1.16f);
                    // Woven border in the skirt's periodic coordinates.
                    // Edge piping follows the fold rather than a projected Y.
                    if(border<37) {
                        float offset=Repeat(u*16+.5f,1)-.5f;
                        float x=Abs(offset)*36;
                        float peak=22+6*Exp(-.06f*x*x);
                        float braid=Line(border-peak,.51f,.16f);
                        float bud=Line(Abs(border-31)+1.53f*x-2.7f,.62f,.26f);
                        float stitch=Line(border-9,.22f,.15f)*Line(Repeat(u*192,1)-.5f,.26f,.07f);
                        jade=Color.Lerp(jade,Metal(.9f),.91f*Max(braid,bud)+.51f*stitch);
                    }
                    return Tone(jade,.97f+light-.22f*InverseLerp(318,294,p.y));
                });
            }
            foreach(int sign in new[]{-1,1}) {
                for(int k=0;k<2;k++) {
                    float y=321+46*k,x=159+sign*(55+20*k);
                    foreach(int l in new[]{-1,1}) {
                        float z=9+9*l;
                        Wrap(112,88,(p,u,v)=>Tone(Bow(p,u,v),.58f),
                            new(y-9,x-4,x+4,2,z+4*l),new(y-5,x-5,x+5,9,z),
                            new(y+6,x-3,x+6,10,z),new(y+10,x+2,x+3,1,z+5*l));
                    }
                    Wrap(80,76,(p,u,v)=>Knit(u,v,0x17334a,0x478296),
                         new(y-6,x-4,x+4,4,9),new(y,x-6,x+6,5,9),new(y+6,x-4,x+4,4,9));
                }
            }
        }

        void Pullover() {
            Waist();
            Wrap(1024,512,(p,u,v)=>{
                float a=u*2*PI;
                var c=Knit(u,v,0x95463f,0xd88569);
                if(p.y<180 || p.y>283) return Tone(c,.91f+.06f*Sin(92*a));
                float stripe=p.y+3*Cos(2*a)-225;
                if(Abs(stripe)<8 || Line(Abs(stripe)-14,1.4f)>.4f) return Tone(RGB(0xffe5c0),.93f+.06f*Cos(a));
                return c;
            },new(159,139,175,20),new(174,137,177,23),new(182,115,199,34),
                new(194,107,207,38),new(218,109,205,48,5),new(239,112,202,45,4),
                new(265,114,200,40),new(281,112,202,40),new(286,115,199,37),
                new(303,114,200,38),new(305,116,198,36));
            foreach(int s in new[]{-1,1}) Sleeve(s,s>0?"Left":"Right",true);
        }

        void Trousers() {
            Color Twill(Vector3 p,float u,float v) {
                float a=2*PI*u;
                var c=Knit(u,v,0x232339,0x45465e);
                if(p.y<309) return Tone(c,.77f);
                float crease=Sin(a+.025f*Sin(p.y*.07f));
                return Tone(c,1-.19f*Line(crease,.027f,.01f)+.09f*Line(crease-.063f,.025f,.021f));
            }
            Attach("Hips");
            Wrap(672,240,Twill,new(289,117,197,36),new(309,112,202,39),new(338,103,211,43),
                new(354,102,212,39),new(373,111,203,28),new(383,151,163,8));
            foreach(int s in new[]{-1,1}) {
                string key=s==1?"Left":"Right";
                Section Round(float y,float offset,float r,float z=0) {
                    float x=157+s*offset;
                    return new Section(y,x-r,x+r,r,z);
                }
                bind=p=>p.y<400 ? Blend("Hips",key+"Thigh",InverseLerp(324,364,p.y))
                                : Blend(key+"Thigh",key+"Leg",InverseLerp(490,549,p.y));
                float ankle=s==1?70:42;
                float h=s==1?652:641;
                Wrap(510,816,Twill,Round(324,27,20),Round(347,27,28),Round(376,29,30),
                    Round(430,s==1?39:34,29),Round(487,s==1?48:35,26),Round(526,s==1?53:36,24,3),
                    Round(555,Lerp(s==1?53:36,ankle,.26f),25),Round(h-28,ankle,21),
                    Round(h-19,ankle,23),Round(h-10,ankle,19),Round(h,ankle,19),Round(h+4,ankle,14));
            }
        }
    }
}
