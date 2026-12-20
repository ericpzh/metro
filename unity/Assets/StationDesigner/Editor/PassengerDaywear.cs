using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        internal enum Pattern { Commuter, Explorer, Trail, Summer, Tailored, Tee, Polo, Sport, Shirt, Skater, Midi }
        internal sealed class OutfitSpec {
            public readonly string id,label,sex;
            public readonly Pattern pattern;
            public readonly int top,bottom,trim,bag,tie;
            public OutfitSpec(string id,string label,Pattern pattern,string sex,int top,int bottom,int trim,int bag,int tie) {
                this.id=id; this.label=label; this.pattern=pattern; this.sex=sex;
                this.top=top; this.bottom=bottom; this.trim=trim; this.bag=bag; this.tie=tie;
            }
        }

        readonly OutfitSpec outfit;
        readonly string carry="none";
        internal TurnaroundPassenger(Transform root,Body body,OutfitSpec spec,string carry,int style)
            :this(root,body,spec.pattern switch {
                Pattern.Tailored=>Look.Suit, Pattern.Skater=>Look.Skater, Pattern.Midi=>Look.Midi, _=>Look.Everyday
            },style) {
            outfit=spec;
            this.carry=carry;
        }

        Pattern pattern=>outfit.pattern;
        bool Windbreaker=>pattern is Pattern.Commuter or Pattern.Explorer or Pattern.Trail;
        bool Collared=>pattern is Pattern.Polo or Pattern.Shirt or Pattern.Midi;
        bool Shorts=>pattern is Pattern.Tee or Pattern.Sport or Pattern.Polo or Pattern.Trail or Pattern.Summer;
        float DayHem=>pattern switch {
            Pattern.Tailored=>348, Pattern.Commuter=>342, Pattern.Explorer=>345, Pattern.Trail=>334,
            Pattern.Skater or Pattern.Midi=>311, Pattern.Shirt=>337, Pattern.Sport=>339, _=>326
        };
        const int Ivory=0xfff6df,Ink=0x243047;

        void DayTop() {
            if(look==Look.Suit) {
                Underlayer();
                Outerwear();
                // The jacket closes around the back of the collar. Only
                // the two folded shirt points extend over the lapels.
                Attach("Chest");
                Wrap(356,80,(p,u,v)=>Tone(RGB(Lining),.97f-.1f*v),
                    Ring(165,19,19),Ring(169,20,20),Ring(175,22,22));
                foreach(int side in new[]{-1,1}) {
                    Patch(140,154,16,20,(u,v)=>{
                        float x=Lerp(2+17*u,14,v);
                        float y=Lerp(167+4*u,202,v);
                        float z=Lerp(21-8*u,42,v)+3*Sin(PI*v);
                        return new(157+side*x,y,z);
                    },(p,u,v)=>Tone(RGB(Lining),1.025f-.13f*u+Groove(19*u-1)));
                }
                return;
            }
            float end=DayHem;
            bool loose=Windbreaker || pattern==Pattern.Sport;
            bool tucked=look is Look.Midi or Look.Skater;
            float radius=man?68:child?60:57;
            float waist=tucked?48:loose?63:57;
            Vector3 Torso(float u,float v) {
                float a=u*PI*2,y=Lerp(172,end,v),x=Sin(a),z=Cos(a);
                float neck=SmoothStep(0,1,InverseLerp(172,197,y));
                float taper=SmoothStep(0,1,InverseLerp(211,285,y));
                float hem=InverseLerp(287,end,y);
                float width=Lerp(21,Lerp(radius,waist,taper),neck);
                float depth=Lerp(21,Lerp(loose?48:44,tucked?37:42,taper),neck);
                float gathers=Windbreaker?4*SmoothStep(0,1,InverseLerp(end-21,end-12,y)):0;
                float fold=hem*(1.8f*Line(x-.42f-.09f*hem,.04f,.13f)-1.3f*Line(x+.36f,.035f,.1f));
                width+=hem*(tucked?-1:8)+fold-gathers;
                depth+=hem*(tucked?-2:Windbreaker?14:9)+fold-gathers;
                float tail=pattern==Pattern.Shirt?hem*hem*(6*z*z-2*z):0;
                return new(157+x*width,y+tail,z*depth+neck*(1-taper)*3);
            }
            shellPoint=Torso;
            ShirtPanel(1496,792,120,54,Torso,DayPrint);
            Attach("Chest");
            int edge=pattern switch {
                Pattern.Summer or Pattern.Polo or Pattern.Explorer=>outfit.trim,
                Pattern.Sport=>Pants, _=>Shell
            };
            Wrap(475,106,(p,u,v)=>Tone(RGB(edge),.9f+Rib(135*u,p.y)+Groove(p.y-178)),
                Ring(Windbreaker?161:170,Windbreaker?24:19,Windbreaker?25:20),
                Ring(173,24,25),Ring(177,29,27),Ring(183,38,32));
            if(Collared) {
                // Two folded triangular leaves. Their tips follow the chest slope.
                foreach(int side in new[]{-1,1}) {
                    Patch(168,152,18,18,(u,v)=>{
                        float a=side*Lerp(.06f+1.04f*u,.326f,v);
                        float y=Lerp(172+6*u,202,v);
                        var p=Torso(Repeat(a/(2*PI),1),InverseLerp(172,end,y));
                        return p+new Vector3(side*2,0,3+2*Sin(PI*v));
                    },(p,u,v)=>Tone(RGB(outfit.trim),1.04f-.16f*u+Groove(v*29-26)));
                }
            }
            if(pattern==Pattern.Trail) {
                Wrap(600,310,(p,u,v)=>Tone(RGB(v<.18f?outfit.trim:Shell),.8f+.08f*Cos(4*PI*u)+Groove(v*60-38)),
                    Ring(158,21,22,0,-15),Ring(174,40,38,0,-17),Ring(191,49,48,0,-22),
                    Ring(211,41,35,0,-35),Ring(236,1,1,0,-51));
            }
        }

        Color DayPrint(Vector3 p,float u,float v) {
            float a=u*2*PI,x=p.x-157,w=Abs(x),y=p.y,z=Cos(a),cloth=330*u;
            float side=Abs(Sin(a)),end=DayHem;
            float light=.94f+.063f*z-.095f*Pow(side,6)+Weave(cloth,y);
            light+=side*Crease(y-262-.36f*w,5,.09f)+Crease(w-26-.11f*(y-300),4,.089f)*InverseLerp(264,end,y);
            light+=Groove(y-end+5)+.16f*Stitch(y-end+8,cloth);
            int color=Shell;
            if(Windbreaker) {
                float line=y-213+.33f*w;
                if(pattern==Pattern.Trail) {
                    if(line<0 || side>.87f && y>228) color=outfit.trim;
                    if(line>0 && line<3) color=Ivory;
                } else if(pattern==Pattern.Explorer) {
                    if(y>208 && y<218 || y>222 && y<225) color=outfit.trim;
                    if(y>218 && y<222) color=Ivory;
                    if(z>0) light+=PatchPocket(w-33,y-253,16,19);
                } else if(z>0 && x>14 && x<44 && Abs(y-235)<2) color=outfit.trim;
                light+=Groove(line);
                if(z>0) {
                    float opening=w-36+.42f*(y-299);
                    if(Abs(y-299)<18) {
                        light+=Groove(opening)+Groove(opening-4);
                        if(Abs(opening-2)<1.5f) color=Ink;
                    }
                    if(w<3.6f) color=pattern==Pattern.Explorer?Ink:outfit.trim;
                    if(w<1) light+=.27f*Sin(3*y);
                    light+=Groove(w-4)+.16f*Stitch(w-6,y);
                }
                if(y>end-13) light+=Groove(y-end+13)+Rib(cloth,y)-.09f;
            } else if(Collared) {
                bool polo=pattern==Pattern.Polo;
                if(z<0 && !polo) light+=Groove(y-213+5*z);
                if(polo && outfit.id=="blue-cream" && (Abs(y-225)<4 || Abs(y-235)<1.5f)) color=outfit.trim;
                if(outfit.id=="cream-navy") light-=.09f*Line(Repeat(cloth,9)-4,.64f);
                if(z>0) {
                    if(!polo || y<237) {
                        if(w<5) color=outfit.trim;
                        light+=Groove(w-5)+.13f*Stitch(w-7,y);
                    }
                    if(pattern==Pattern.Shirt && (x>0 || outfit.id=="olive-charcoal"))
                        light+=PatchPocket(w-30,y-237,14,18);
                    if(!polo || y<237) return Snap(Tone(RGB(color),light),x,Repeat(y-183,23)-11.5f);
                }
            } else if(pattern==Pattern.Summer) {
                float band=Repeat(y-194,30);
                if(band<12) color=Ivory;
                else if(band<15) color=outfit.trim;
            } else if(pattern==Pattern.Sport) {
                float chevron=y-248+.52f*w;
                if(chevron<0 || side>.88f) color=Pants;
                if(Abs(chevron-6)<2) color=Ivory;
            } else {
                if(outfit.id=="coral-navy" && (Abs(y-224)<6 || Abs(y-235)<1.5f)) color=Ivory;
                if(outfit.id=="black-khaki" && side>.8f) color=Pants;
                if(outfit.id=="sage-stone") {
                    if(y<211) color=Ivory;
                    if(y>211 && y<215) color=Pants;
                }
                if(z>0) {
                    if(outfit.id=="white-denim") {
                        // A small patch on the pocket and a double sleeve stripe.
                        float d=Max(Abs(x-28)-12,Abs(y-237)-14);
                        light+=Groove(d)+.24f*Stitch(d+2,x+y);
                        if(Abs(x-33)<5 && Abs(y-225)<2.5f) color=0xa54c43;
                    } else if(outfit.id is "navy-sand" or "tee-skirt") {
                        float d=Max(Abs(x-28)-12,Abs(y-237)-14);
                        if(d<0) color=Pants;
                        light+=Groove(d)+.24f*Stitch(d+2,x+y);
                    } else if(outfit.id is "tee-shorts" or "blue-navy-skirt") {
                        // Small sunrise over two ridges, screen printed on the chest.
                        float k=y-239;
                        if(x*x+(k+7)*(k+7)<184) color=0xf2ae54;
                        if(w<31 && k<12 && (k>.93f*Abs(x+10)-10 || k>.72f*Abs(x-12)-5))
                            color=k>Abs(x-12)*.72f-5?Ink:Pants;
                    } else if(Abs(x-29)<9 && (Abs(y-226)<2 || Abs(y-232)<1)) color=Pants;
                }
            }
            return Tone(RGB(color),light);
        }

        void DaySleeve(int s,string key) {
            bool longArm=Windbreaker || pattern is Pattern.Shirt or Pattern.Midi;
            float r=Windbreaker?24:pattern==Pattern.Midi?23:20;
            float end=longArm?360:pattern==Pattern.Summer?256:267;
            Section C(float y,float center,float radius,float z=0)=>Ring(y,radius,radius*1.05f,s*center,z);
            bind=p=>Blend(key+"Arm",key+"Forearm",SmoothStep(0,1,InverseLerp(271,319,p.y)));
            Color SleevePrint(Vector3 p,float u,float v) {
                float a=2*PI*u,y=p.y,x=a*r,outside=s*Sin(a),front=Cos(a);
                int color=Shell;
                float light=.95f+.08f*front-.065f*outside*outside+Weave(x,y);
                if(longArm) light+=Crease(y-291+outside*10,4,.153f)*(.5f+.5f*front)
                    +Crease(y-305-outside*7,3,.09f)+Crease(y-333-outside*7,3,.11f);
                if(pattern==Pattern.Explorer && (Abs(y-249)<5 || Abs(y-260)<1.6f)) color=outfit.trim;
                if(pattern==Pattern.Trail && (y<218 || outside>.83f)) color=outfit.trim;
                if(pattern==Pattern.Sport) {
                    color=Pants;
                    if(outside>.9f && Abs(Abs(front)-.19f)<.085f) color=Ivory;
                }
                if(pattern==Pattern.Summer && Repeat(y-194,30)<12) color=Ivory;
                if(outfit.id=="sage-stone" && y<211) color=Ivory;
                if(outfit.id=="white-denim" && (Abs(y-245)<3 || Abs(y-253)<1.5f)) color=Pants;
                if(y>end-(longArm?18:9)) {
                    light+=Groove(y-end+(longArm?18:9))+Rib(x,y)-.06f;
                    if(Collared || pattern==Pattern.Summer) color=outfit.trim;
                    if(pattern==Pattern.Polo && y>end-4) color=Shell;
                }
                return Tone(RGB(color),light+Groove(y-end+3)+.16f*Stitch(y-end+5,x));
            }
            if(longArm) SetInSleeve(s,key,545,660,SleevePrint,C(242,63,r),C(267,72,r-1,-2),
                C(286,79,r,-3),C(296,82,r-1,-3),C(316,89,r-1),C(335,98,r,3),
                C(344,103,15,5),C(357,109,14,7),C(end,110,9,7));
            else SetInSleeve(s,key,545,362,SleevePrint,C(242,64,r),C(end-7,68,r+1),C(end,70,r));
        }

        void DayLeg(int s,string key) {
            Section C(float y,float r,float z=0) {
                float x=y<522?Lerp(27,39,InverseLerp(338,522,y)):Lerp(39,49,InverseLerp(522,714,y));
                return Ring(y,r,r*1.07f,s*x,z);
            }
            float hem=pattern switch {
                Pattern.Polo=>484, Pattern.Sport=>432, Pattern.Trail=>441, Pattern.Summer=>466, _=>454
            };
            if(Shorts) {
                bind=p=>p.y<379?Blend("Hips",key+"Thigh",InverseLerp(320,379,p.y)):Lap(key,p);
                Wrap(728,566,(p,u,v)=>{
                    float a=2*PI*u,x=s*Sin(a),z=Cos(a),y=p.y;
                    float light=.947f+.075f*z-.058f*x*x+Weave(u*182,y)+Groove(28*z);
                    int color=Pants;
                    if(y<390 && z>0 && x>.26f) light+=Groove(x*29-21-(y-365)*.25f);
                    if(pattern==Pattern.Sport && (x>.94f || Abs(y-hem+8)<2)) color=Shell;
                    if(pattern==Pattern.Trail && x>.55f) light+=PatchPocket(z*30,y-404,18,19);
                    if(y>hem-14 && pattern!=Pattern.Sport) light+=.1f+Groove(y-hem+13);
                    if(outfit.id=="white-denim") light+=.32f*Stitch(Abs(28*z)-3,y)+.03f*Sin(400*u+3*y);
                    return Tone(RGB(color),light+Groove(y-hem+4)+.23f*Stitch(y-hem+6,180*u));
                },C(313,18),C(342,24),C(375,31),C(403,31),C(hem-15,30),C(hem-12,31),C(hem,31));
            }
            bind=p=>p.y<460?Lap(key,p):Knee(key,p);
            Wrap(458,896,Skin,C(374,22),C(413,24),C(449,23),C(489,20),C(519,18,2),
                C(540,17),C(577,20,-4),C(616,17,-3),C(665,13),C(706,11));
            Attach(key+"Leg");
            float sock=pattern==Pattern.Sport?600:pattern==Pattern.Skater?639:665;
            Wrap(354,266,(p,u,v)=>Tone(RGB(Abs(p.y-sock-9)<2 || Abs(p.y-sock-16)<1.5f?Shell:Ivory),
                .94f+.047f*Cos(2*PI*u)+Rib(90*u,p.y)),C(sock,sock<620?20:16,-2),
                C(sock+9,sock<620?20:16,-2),C(677,14),C(714,13));
        }

        void DaySkirt() {
            bool midi=look==Look.Midi;
            float end=midi?627:456;
            Attach("Hips");
            int start=points.Count;
            Vector3 Panel(float u,float v) {
                float a=2*PI*u,fall=Pow(v,.84f);
                float pleat=midi?0:Pleat(a)*SmoothStep(0,1,v*4);
                float w=52+(midi?45:30)*fall+pleat,d=45+(midi?32:19)*fall+pleat;
                return new(157+Sin(a)*w,Lerp(304,end,v),Cos(a)*d);
            }
            Patch(1480,midi?968:612,216,64,Panel,(p,u,v)=>{
                float a=u*2*PI,y=p.y;
                float light=.946f+.064f*Cos(a)+Weave(430*u,y)+Groove(y-319);
                if(midi) {
                    float seam=Repeat(8*u+.5f,1)-.5f;
                    light+=Groove(seam*51)+Crease(Abs(seam)*55-6,3,.13f)*v;
                } else light+=.044f*Pleat(a);
                if(outfit.id=="blue-navy-skirt") {
                    if(Abs(Repeat(u*16,1)-.5f)<.07f || Abs(Repeat(y,34)-17)<2) light+=.23f;
                }
                int color=Abs(y-end+12)<2 || !midi && Abs(y-end+19)<1?outfit.trim:Pants;
                return Tone(RGB(color),light+Groove(y-end+5));
            });
            BindCloth(start,216,64,304,end,Panel);
        }
    }
}
