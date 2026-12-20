using UnityEngine;
using static UnityEngine.Mathf;
using static Metro.Editor.TurnaroundPassenger;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        // Each column follows the same piece of fabric from waist to hem.
        // Keep the two front edges independent on the open coat.
        internal static readonly float[] LongRows={304,357,414,470,495,519,550,627};
        internal static readonly float[] ShortRows={304,352,410,456};
        internal static float[] Rows(Look outfit)=>outfit is Look.Rain or Look.Apron or Look.Skater?ShortRows:LongRows;
        internal static int PanelCount(Look outfit)=>outfit is Look.Trench or Look.Apron?Panels+1:Panels;
        internal static float PanelAngle(Look outfit,int i,float y) {
            if(outfit==Look.Apron) return Lerp(-1.38f,1.38f,i/(float)Panels);
            float gap=outfit==Look.Trench?.55f+.14f*InverseLerp(278,590,y):0;
            return Lerp(gap,2*PI-gap,i/(float)Panels);
        }

        // Reweight the existing, textured surface. Horizontal interpolation
        // follows sewing coordinates, including the split at the coat front.
        void BindCloth(int start,int columns,int rows,float top,float end,System.Func<float,float,Vector3> surface) {
            if(meshScale<.999f) { columns=lastGridCols; rows=lastGridRows; }
            float[] levels=Rows(look);
            int count=PanelCount(look);
            var control=new int[levels.Length,count];
            for(int j=0;j<levels.Length;j++) for(int i=0;i<count;i++) {
                if(j==0) { control[j,i]=joints["Hips"]; continue; }
                var p=surface((float)i/Panels,InverseLerp(top,end,levels[j]));
                control[j,i]=bones.Count;
                Joint($"Cloth{j}_{i}","Hips",p.x,p.y,p.z);
            }
            int row=0;
            for(int j=0;j<=rows;j++) {
                float y=Lerp(top,end,(float)j/rows);
                if(y<levels[0]) continue;
                while(row<levels.Length-2 && y>levels[row+1]) row++;
                float v=InverseLerp(levels[row],levels[row+1],y);
                for(int i=0;i<=columns;i++) {
                    float u=i*(float)Panels/columns;
                    int a=Min(Panels-1,FloorToInt(u)),b=(a+1)%count;
                    u-=a;
                    weights[start+j*(columns+1)+i]=new BoneWeight {
                        boneIndex0=control[row,a],weight0=(1-u)*(1-v),
                        boneIndex1=control[row,b],weight1=u*(1-v),
                        boneIndex2=control[row+1,a],weight2=(1-u)*v,
                        boneIndex3=control[row+1,b],weight3=u*v
                    };
                }
            }
        }
    }

    public sealed partial class AnimePassengerStudy {
        sealed partial class Actor {
            sealed class Drape {
                readonly Look look;
                readonly float[] levels;
                readonly Transform[,] nodes;
                readonly Vector3[,] rest;
                readonly Vector3[] column;
                readonly float width,depth;
                readonly Transform hips;
                readonly Transform[] knees=new Transform[2],feet=new Transform[2];

                public Drape(Actor actor,Look look) {
                    this.look=look;
                    hips=actor.Joint("Hips");
                    levels=Rows(look);
                    int count=TurnaroundPassenger.PanelCount(look);
                    nodes=new Transform[levels.Length,count];
                    rest=new Vector3[levels.Length,count];
                    column=new Vector3[levels.Length];
                    for(int j=1;j<levels.Length;j++) for(int i=0;i<count;i++) {
                        var joint=actor.Joint($"Cloth{j}_{i}");
                        nodes[j,i]=joint;
                        rest[j,i]=joint.localPosition;
                    }
                    for(int k=0;k<2;k++) {
                        knees[k]=actor.Joint(Sides[k]+"Leg");
                        feet[k]=actor.Joint(Sides[k]+"Foot");
                    }
                    width=Abs(actor.Joint("LeftThigh").localPosition.x)/(27*Pixel);
                    depth=look==Look.Rain?.065f:look is Look.Cardigan or Look.Apron or Look.Skater or Look.Midi?.074f:.085f;
                    depth*=Clamp(width,.83f,1.1f);
                }

                // Integrate a damped pendulum driven by the moving waist.
                // Pre-roll complete strides for repeatable sampling and seeks.
                public Vector4[] Swing(Vector3[] path,Vector3[,] legs,float dt) {
                    var samples=new Vector4[Frames];
                Vector2 stretch=default,rebound=default;
                    float length=-rest[levels.Length-1,0].y;
                    Vector2 angle=default,velocity=default;
                    for(int n=0;n<6*Frames;n++) {
                        int f=n%Frames;
                        var acc=(path[(f+3)%Frames]+path[(f+Frames-3)%Frames]-2*path[f])/(9*dt*dt);
                        var force=new Vector2(acc.x,acc.z);
                        velocity-=dt*((force+9.81f*angle)/length+5.5f*velocity);
                        angle+=dt*velocity;
                        // The free edge continues moving after the knee has
                        // passed. Store the delayed response on each side in
                        // the same periodic take as the two pendulum angles.
                        var travel=new Vector2(legs[f,0].z,legs[f,1].z);
                        rebound+=dt*(96*(travel-stretch)-13*rebound);
                        stretch+=dt*rebound;
                        var tilt=Vector2.ClampMagnitude(angle,.23f);
                        samples[f]=new Vector4(tilt.x,tilt.y,stretch.x,stretch.y);
                    }
                    return samples;
                }

                public void Pose(float sit,Vector4 swing=default) {
                    var left=hips.InverseTransformPoint(knees[0].position);
                    var right=hips.InverseTransformPoint(knees[1].position);
                    var lFoot=hips.InverseTransformPoint(feet[0].position);
                    var rFoot=hips.InverseTransformPoint(feet[1].position);
                    var gravity=hips.InverseTransformDirection(Vector3.down);
                    float thigh=knees[0].localPosition.magnitude;
                    for(int i=0;i<nodes.GetLength(1);i++) {
                        for(int j=1;j<levels.Length;j++) {
                            float y=levels[j],angle=PanelAngle(look,i,y);
                            float x=-Sin(angle),z=Cos(angle);
                            var p=rest[j,i];
                            float length=Max(0,-p.y);
                            float free=SmoothStep(0,1,InverseLerp(328,levels[^1],y));
                            // Inertia acts most strongly at the loose end.
                            p+=length*(gravity+Vector3.up+new Vector3(swing.x,0,swing.y))*free;
                            float side=Clamp01(.5f+.95f*x);
                            var knee=Vector3.Lerp(left,right,side);
                            var foot=Vector3.Lerp(lFoot,rFoot,side);
                            float LegZ(Vector3 k,Vector3 f) => p.y>=k.y
                                ? k.z*InverseLerp(0,k.y,p.y) : Lerp(k.z,f.z,InverseLerp(k.y,f.y,p.y));
                            float l=LegZ(left,lFoot),r=LegZ(right,rFoot);
                            // Only the panel facing the advancing leg lifts.
                            float contact=SmoothStep(0,1,InverseLerp(.08f,.57f,Abs(z)));
                            float reach=Max(l*Sign(z)-.23f*Max(0,x),r*Sign(z)-.23f*Max(0,-x));
                            float lag=Lerp(swing.z,swing.w,side);
                            float release=SmoothStep(0,1,InverseLerp(430,627,y));
                            p.z+=release*.38f*lag*Abs(z);
                            // Keep tension from the raised knee below its
                            // contact patch. A loose edge cannot snap inward.
                            float support=Max(knee.z*Sign(z),lag*Sign(z));
                            reach=Max(reach,support*release*.84f);
                            float push=Max(0,reach+depth+.025f-p.z*Sign(z))*contact;
                            p.z+=Sign(z)*push;
                            p.y+=Min(.075f,push*push/(2*Max(.28f,length)));
                            if(sit>0) {
                                // Support the front on the actual lap, roll over
                                // the kneecap and release into a vertical fall.
                                float front=SmoothStep(0,1,InverseLerp(-.55f,.62f,z));
                                float around=SmoothStep(0,1,InverseLerp(-1,1,z));
                                float k=InverseLerp(304,519,y);
                                float travel=InverseLerp(304,627,y);
                                float tuck=SmoothStep(0,1,InverseLerp(304,378,y));
                                float rolling=SmoothStep(0,1,InverseLerp(470,550,y));
                                float forward=Lerp(.097f*width,knee.z,k)+depth*1.09f*rolling;
                                float rear=Lerp(-.123f*width,knee.z-depth*1.18f,
                                    SmoothStep(0,1,InverseLerp(357,550,y)));
                                float pressure=Exp(-Pow((Abs(p.x)-.08f*width)/(.054f*width),2))*
                                    SmoothStep(0,1,1-Abs(y-402)/70);
                                float lap=depth*(1-.14f*pressure)+knee.y*k;
                                float top=lap-depth*rolling;
                                float bottom=Lerp(.035f,-depth*1.22f,tuck)+knee.y*k;
                                float height=Lerp(bottom,top,front);
                                float drop=Max(0,y-540)*thigh/187;
                                // Gather the surplus rear length at the seat,
                                // leaving a nearly level, unsupported lower edge.
                                height+=SmoothStep(0,1,InverseLerp(550,627,y))*(1-front)*depth*.78f;
                                float reachZ=Lerp(rear,forward,around);
                                if(look==Look.Apron) {
                                    // An apron ends on top of the thighs, with no rear skirt to tuck.
                                    reachZ=.090f*width+.93f*k*knee.z-.037f*x*x;
                                    height=lap-.067f*Pow(Abs(x),6)-.014f*k*k;
                                }
                                if(look is Look.Rain or Look.Skater) {
                                    // A short coat finishes on the thigh, well
                                    // before the free fall below the knee.
                                    reachZ=Lerp(-.11f*width+1.08f*k*thigh,
                                        .080f*width+.91f*k*knee.z,around);
                                    height-=.018f*k*k;
                                }
                                float spread=Lerp(.155f,.198f,travel)*width;
                                spread+=.017f*rolling;
                                float lateral=x*spread;
                                if(look==Look.Trench) {
                                    lateral*=.94f;
                                    // The open edges have to clear the jeans.
                                    if(i==0 || i==Panels) reachZ=forward;
                                }
                                float fallZ=Clamp((foot.z-knee.z)*.25f,-.018f,.018f)*rolling;
                                var seated=new Vector3(lateral,height-drop,reachZ+fallZ);
                                p=Vector3.Lerp(p,seated,sit);
                            }
                            column[j]=p;
                        }
                        for(int j=1;j<levels.Length;j++) {
                            int a=Max(1,j-1),b=Min(j+1,levels.Length-1);
                            var node=nodes[j,i];
                            node.localPosition=column[j];
                            node.localRotation=Quaternion.FromToRotation(rest[b,i]-rest[a,i],column[b]-column[a]);
                        }
                    }
                }
            }
        }
    }
}
