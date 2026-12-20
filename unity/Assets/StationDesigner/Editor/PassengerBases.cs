using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        public enum Body { Woman, Man, Boy, Girl }
        enum Region { Body, Arm, Head }
        readonly bool baseModel;
        readonly Body profile;
        Region region;
        bool child=>profile==Body.Boy || profile==Body.Girl;
        bool man=>profile==Body.Man;
        readonly float hipHeight,shoulderHeight,chinHeight,crownHeight,kneeHeight;
        readonly float breadth,headBreadth;
        public float GaitScale=>hipHeight/(412*Pixel)*Scale;

        public TurnaroundPassenger(Transform root,Body profile,Look outfit=Look.Fitting,int style=0) {
            this.root=root;
            this.profile=profile;
            look=outfit;
            cut=style;
            baseModel=true;
            foreach(Part piece in System.Enum.GetValues(typeof(Part))) layers.Add(piece,new());
            // Floor-space landmarks in metres. Head size, leg length and
            // shoulder breadth vary independently of standing height.
            (kneeHeight,hipHeight,shoulderHeight,chinHeight,crownHeight,breadth,headBreadth)=profile switch {
                Body.Man   =>(.554f,1.017f,1.420f,1.505f,1.776f,1.17f,1.025f),
                Body.Boy   =>(.372f,.677f,.983f,1.047f,1.294f,.86f,.964f),
                Body.Girl  =>(.353f,.642f,.937f,1.002f,1.246f,.81f,.945f),
                _          =>(.531f,.972f,1.303f,1.377f,1.644f,1f,1f)
            };
        }

        Vector3 ShapePoint(Vector3 p) {
            if(!baseModel) return World(p);
            float x=157-p.x,y=p.y,z=p.z;
            float Between(float lo,float hi,float a,float b)=>LerpUnclamped(a,b,(y-lo)/(hi-lo));
            if(region==Region.Head) {
                float jaw=man?1+.06f*SmoothStep(0,1,InverseLerp(119,148,y)):1;
                return new Vector3(x*Pixel*headBreadth*jaw,Between(51,164,crownHeight,chinHeight),z*Pixel*headBreadth);
            }
            if(region==Region.Arm) {
                float shoulder=man?60:child?52:50;
                float along=child?.79f:man?1.11f:1;
                float center=y<=296 ? Between(195,296,47,82) : Lerp(82,113,InverseLerp(296,365,y));
                float radius=child?.84f:man?1.20f:1;
                float lateral=Sign(x)*(shoulder*breadth+(center-47)*along+(Abs(x)-center)*radius);
                float drop=(y-195)+.26f*Clamp(y-296,0,69);
                return new Vector3(lateral*Pixel,shoulderHeight-drop*Pixel*along,z*Pixel*radius);
            }
            float elevation=y>=522?Between(747,522,0,kneeHeight):
                y>=335?Between(522,335,kneeHeight,hipHeight):
                y>=195?Between(335,195,hipHeight,shoulderHeight):Between(195,164,shoulderHeight,chinHeight);
            return new Vector3(x*Pixel*breadth,elevation,z*Pixel*(man?1.12f:child?.84f:1));
        }

        // A simple opaque fitting outfit. Keep the upper, lower and shoes
        // separate so future garments can replace their coverage by region.
        void TrainingLayer() {
            int fabric=profile switch {
                Body.Man=>0x98b3c5, Body.Boy=>0xe8ad53, Body.Girl=>0xe48e87, _=>0x7cbab4
            };
            Color jersey=RGB(fabric);
            Color Shirt(Vector3 p,float u,float v) {
                float a=2*PI*u;
                float side=Pow(Abs(Sin(a)),7);
                float fold=Sin(11*a+v*4)*.046f+Sin(19*a-3*v)*.023f;
                float light=.976f-.13f*side+.044f*Cos(a-.6f)+fold*SmoothStep(.1f,1,v);
                return Tone(jersey,light-.13f*Line(v-.962f,.003f,.002f)-.09f*Line(v-.979f,.002f,.002f));
            }
            part=Part.Body;
            Attach("Chest");
            Wrap(280,220,Skin,new(152,142,172,15),new(171,140,174,17),
                 new(181,137,177,21),new(192,131,183,23));
            part=Part.Torso;
            Waist();
            float shoulder=man?66:child?56:54;
            float hem=man?53:child?51:47;
            Wrap(1696,860,Shirt,new(174,137,177,22),new(181,118,196,29),
                new(192,157-shoulder,157+shoulder,34),new(209,157-shoulder,157+shoulder,39),
                new(232,103,211,man?41:39,child?1:5),new(260,157-hem,157+hem,36,2),
                new(284,158-hem,156+hem,34),new(301,156-hem,158+hem,37),
                new(317,154-hem,160+hem,40),new(322,155-hem,159+hem,39));
            Attach("Chest");
            Wrap(520,104,(p,u,v)=>Tone(jersey,.72f+.05f*Sin(132*u*PI)+.18f*Line(v-.14f,.04f,.025f)),
                new(171,138,176,20),new(173,135,179,23),new(179,129,185,28),new(182,126,188,28));
            Color Twill(Vector3 p,float u,float v) {
                float a=2*PI*u;
                var c=Knit(u,v,0x1c2030,0x41485c);
                float seam=Line(Abs(Cos(a)),.022f,.012f);
                return Tone(c,.99f-.22f*seam+.26f*Line(v-.94f,.006f,.003f)+.08f*Sin(7*a+v*3));
            }
            part=Part.Shorts;
            Attach("Hips");
            Wrap(896,380,Twill,new(308,114,200,35),new(332,105,209,41),new(350,102,212,40),
                new(367,109,205,32),new(382,142,172,11),new(384,156,158,1));
            foreach(int s in new[]{-1,1}) {
                string key=s==1?"Left":"Right";
                region=Region.Arm;
                Arm(s,key);
                Section Round(float y,float offset,float width,float depth,float z=0) {
                    float at=157+s*offset;
                    return new Section(y,at-width,at+width,depth,z);
                }
                part=Part.Torso;
                Attach(key+"Arm");
                Wrap(656,420,Shirt,Round(185,40,3,6),Round(192,46,16,20),Round(205,51,19,23),
                    Round(224,57,19,22),Round(249,68,20,21),Round(259,72,20,21),Round(261,73,19,20));
                region=Region.Body;
                part=Part.Shorts;
                bind=p=>p.y<379?Blend("Hips",key+"Thigh",InverseLerp(324,379,p.y)):Lap(key,p);
                float end=child?467:448;
                float Mid(float y)=>Lerp(27,39,InverseLerp(338,522,y));
                Wrap(764,562,Twill,Round(326,26,21,25),Round(357,27,28,34),
                    Round(391,Mid(391),30,34),Round(end-12,Mid(end-12),30,31),Round(end,Mid(end),30,31));
                part=Part.Legs;
                bind=p=>Knee(key,p);
                const float ankle=49;
                float Shin(float y)=>Lerp(39,ankle,InverseLerp(522,714,y));
                Wrap(512,1024,Skin,Round(395,Mid(395),23,23),Round(448,Mid(448),24,24),
                    Round(488,Mid(488),20,22),Round(519,Mid(519),18,19,2),
                    Round(540,Shin(540),17,18),Round(577,Shin(577),20,21,-4),
                    Round(616,Shin(616),17,18,-3),Round(665,Shin(665),13,14),Round(704,ankle,12,13));
                part=Part.Body;
                Attach(key+"Leg");
                Wrap(376,260,(p,u,v)=>Tone(v>.12f && v<.18f?jersey:RGB(0xe5e6e9),
                    .94f+.035f*Sin(92*PI*u)-.15f*Sin(u*PI)),Round(656,Shin(656),14,15),
                    Round(663,Shin(663),15,16),Round(676,Shin(676),14,15),Round(716,ankle,13,15));
                bind=p=>Blend(key+"Leg",key+"Foot",InverseLerp(685,706,p.y));
                Wrap(840,416,(p,u,v)=>{
                    float a=2*PI*u;
                    if(p.y>736) return RGB(p.y>744?0x303240:0xe1e0d9);
                    var c=Color.Lerp(RGB(0xd0d4de),RGB(0xfffefa),.4f+.42f*Cos(a));
                    if(p.y<704 || Cos(a)<-.69f) c=RGB(0x313748);
                    if(Abs(Sin(a))>.82f && Abs(p.y-722+Cos(a)*15)<4) c=jersey;
                    if(Cos(a)>.83f && p.y<724) {
                        float lace=Line(Repeat(p.y,5)-2.5f,.78f,.45f);
                        c=Color.Lerp(RGB(0x737784),Color.white,lace);
                    }
                    return c;
                },Round(694,ankle,12,14),Round(699,ankle,17,19),Round(707,ankle,18,25,3),
                  Round(720,ankle,19,35,12),Round(729,ankle,21,44,21),
                  Round(735,ankle,22,46,23),Round(744,ankle,22,46,23),
                  Round(746,ankle,21,45,23),Round(747,ankle,0,0,23));
            }
        }
    }
}
