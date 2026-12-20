using System.Collections.Generic;
using UnityEngine;
using static UnityEngine.Mathf;
using static Metro.Editor.TurnaroundPassenger;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy {
        sealed partial class Actor {
            bool wearingSkirt=true;
            readonly List<Vector3>[] soles={new(),new()};

            void MeasureSoles() {
                var mesh=skin.sharedMesh;
                var bind=mesh.bindposes;
                var weights=mesh.boneWeights;
                var points=mesh.vertices;
                for(int i=0;i<2;i++) {
                    soles[i].Clear();
                    ankleHeight[i]=0;
                    int foot=System.Array.IndexOf(rig,Joint(Sides[i]+"Foot"));
                    for(int j=0;j<points.Length;j++) {
                        if(weights[j].boneIndex0!=foot || weights[j].weight0<.999f) continue;
                        Vector3 p=bind[foot].MultiplyPoint3x4(points[j]);
                        if(p.y<-.055f*scale) soles[i].Add(p);
                        ankleHeight[i]=Max(ankleHeight[i],-p.y);
                    }
                }
            }

            void Walk(float cycle,float stride) {
                float t=cycle*2*PI,energy=stride/(1.288f*scale);
                var pelvis=Joint("Hips");
                float transfer=Sin(t-.18f);
                pelvis.localPosition=hips+scale*new Vector3(-.026f*transfer,-.029f-.025f*Cos(2*t-.57f),0);
                pelvis.localRotation=Quaternion.Euler(0,6.3f*energy*Cos(t-.08f),-2.3f*transfer);
                Joint("Chest").rotation=Quaternion.Euler(3+.65f*Sin(2*t-.28f),-5.7f*energy*Cos(t-.23f),1.75f*transfer);
                Joint("Head").rotation=Quaternion.Euler(1.25f+.9f*Sin(2*t-.7f),-1.6f*Cos(t-.39f),.75f*transfer);

                // Heel contact, flat stance, toe pivot, then swing. Travel
                // cancels the station's forward translation throughout stance.
                Vector3 Goal(int i,out Quaternion roll) {
                    float phase=Repeat(cycle+i*.5f,1);
                    float swing=Clamp01((phase-.58f)/.42f);
                    float pitch=energy*(-12+12*SmoothStep(0,1,phase/.115f)
                        +34*SmoothStep(0,1,(phase-.405f)/.245f)
                        -46*SmoothStep(0,1,(phase-.65f)/.305f));
                    float s=2*i-1;
                    var toeOut=Quaternion.Euler(0,s*4,0);
                    roll=toeOut*Quaternion.Euler(pitch,0,0);
                    float contact=pitch>0 ? (fitted?.1416f:.151f) : (fitted?-.0389f:-.060f);
                    var pivot=new Vector3(0,-.08f,contact)*scale;
                    float lift=.055f*energy*Pow(Sin(PI*swing),2)*(1.42f-.97f*swing);
                    float step=SmoothStep(0,1,swing);
                    var target=new Vector3(s*(.058f+.014f*Sin(PI*swing))*scale,(.08f+lift)*scale,
                        stride*(.279f-phase+step))+toeOut*pivot-roll*pivot;
                    if(fitted) {
                        Vector3 up=Quaternion.Inverse(roll)*Vector3.up;
                        float bottom=0;
                        foreach(var p in soles[i]) bottom=Min(bottom,Vector3.Dot(up,p));
                        target.y=lift*scale-bottom;
                    }
                    return target;
                }
                // A smooth reach limit keeps a little flex in the supporting
                // knee even at maximum stride. No snap at the IK singularity.
                for(int i=0;i<2;i++) {
                    string side=Sides[i];
                    var d=Joint(side+"Thigh").position-Goal(i,out _);
                    float reach=Joint(side+"Leg").localPosition.magnitude+
                                Joint(side+"Foot").localPosition.magnitude-.003f*scale;
                    float excess=d.y-Sqrt(Max(0,reach*reach-d.x*d.x-d.z*d.z));
                    pelvis.position-=Vector3.up*(.5f*(excess+Sqrt(excess*excess+.000094f*scale*scale)));
                }
                for(int i=0;i<2;i++) {
                    var goal=Goal(i,out var roll);
                    PlaceFoot(i,goal,roll);
                    float s=2*i-1;
                    string side=Sides[i];
                    var arm=Joint(side+"Arm");
                    var fore=Joint(side+"Forearm");
                    var hand=Joint(side+"Wrist");
                    float swing=s*energy*Cos(t-.25f);
                    float spread=fitted && wearingSkirt ? .214f+.036f*(1-swing*swing) : .143f;
                    arm.rotation=Quaternion.FromToRotation(fore.localPosition,
                        new Vector3(s*spread,-1,.32f*swing-.13f));
                    fore.rotation=Quaternion.FromToRotation(hand.localPosition,
                        new Vector3(s*(spread-.10f),-1,.165f+.36f*s*energy*Cos(t-.51f)));
                    if(!fitted) hand.localRotation=Quaternion.Euler(-3+5*s*Cos(t-.71f),0,-s*4);
                }
            }

            void RelaxHands(string name,float t,bool walking) {
                for(int i=0;i<2;i++) {
                    string side=Sides[i];
                    float s=2*i-1;
                    float lift=i==0 && name=="Idle" ? SmoothStep(0,1,.5f+.5f*Sin(t-.08f)) : 0;
                    var wrist=Joint(side+"Wrist");
                    var fore=Joint(side+"Forearm");
                    // Construct a neutral hand frame from the forearm, with
                    // the thumb forward. Roll about the hand's long axis so
                    // turning the palm never flicks the fingertips sideways.
                    var knuckles=new Vector3(.596f*s,.326f,-.733f);
                    var restFrame=Quaternion.LookRotation(new Vector3(.48f*s,-.877f,0),knuckles);
                    if(walking || name=="Idle") {
                        Vector3 along=(wrist.position-fore.position).normalized;
                        float sway=walking?s*Cos(t-.77f):.2f*Sin(t);
                        float roll=walking?.44f+.088f*s*Sin(t-.46f):.4f;
                        along=Vector3.Lerp(along,Vector3.down,walking?.27f:.11f);
                        along.z+=.06f*sway;
                        along.x-=s*.039f;
                        var frame=Quaternion.LookRotation(along,new Vector3(s*roll,0,-1));
                        var relaxed=frame*Quaternion.Inverse(restFrame);
                        wrist.rotation=Quaternion.Slerp(relaxed,wrist.rotation,lift);
                    }
                    // The index leads the curl. The shorter fingers close
                    // farther, with a little lag at each successive joint.
                    for(int j=0;j<Digits.Length;j++) {
                        string digit=side+Digits[j];
                        float phase=t-.91f-.086f*j;
                        float drive=walking?s*3.6f:1;
                        Quaternion Flex(float angle) => Quaternion.AngleAxis(s*angle,knuckles);
                        Joint(digit).localRotation=Flex(4+2.2f*j+drive*Sin(phase)+24*lift);
                        Joint(digit+"Mid").localRotation=Flex(13+4.1f*j+drive*Cos(phase-.25f)+29*lift);
                        Joint(digit+"End").localRotation=Flex(5+1.9f*j+.69f*drive*Cos(phase-.47f)+12*lift);
                    }
                    Joint(side+"Thumb").localRotation=Quaternion.AngleAxis(s*(10+9*lift),knuckles);
                    Joint(side+"ThumbEnd").localRotation=Quaternion.AngleAxis(s*(8+6*lift),knuckles);
                }
            }

            // Cache one periodic solution per walk and body shape. Sampling
            // has no frame history, including backwards scrubbing and export.
            const int Frames=64;
            const int Channels=Panels+Locks;
            readonly Dictionary<string,Vector2[,]> cycles=new();

            readonly Dictionary<string,Vector4[]> swings=new();

            Vector2[,] SolveSprings(string name,float stride) {
                var drive=new Vector2[Frames,Channels];
                var result=new Vector2[Frames,Channels];
                var head=new Vector3[Frames];
                var hip=new Vector3[Frames];
                var knees=new Vector3[Frames,2];
                var pelvis=Joint("Hips");
                for(int f=0;f<Frames;f++) {
                    Walk((float)f/Frames,stride);
                    head[f]=Joint("Head").TransformPoint(0,.10f,-.08f);
                    hip[f]=pelvis.position;
                    for(int i=0;i<2;i++)
                        knees[f,i]=pelvis.InverseTransformPoint(Joint(Sides[i]+"Leg").position);
                }
                const float dt=1.12f/Frames;
                if(drape!=null) swings[name]=drape.Swing(hip,knees,dt);
                // A wider symmetric difference rejects high-frequency foot
                // contact noise before it can excite the free ends.
                Vector3 Acceleration(Vector3[] path,int f) =>
                    (path[(f+3)%Frames]+path[(f+Frames-3)%Frames]-2*path[f])/(9*dt*dt);
                for(int f=0;f<Frames;f++) {
                    Vector3 acc=Acceleration(hip,f),crown=Acceleration(head,f);
                    for(int j=0;j<Panels;j++) {
                        float a=2*PI*j/Panels,x=-Sin(a),z=Cos(a);
                        float thigh=0;
                        for(int i=0;i<2;i++) {
                            Vector3 knee=knees[f,i];
                            // Project the approaching thigh onto this panel.
                            float side=Clamp01(.64f+x*(2*i-1)*.68f);
                            float push=Max(0,z*knee.z);
                            thigh=Max(thigh,side*push);
                        }
                        float flare=thigh*51-2.5f*x*acc.x-1.35f*acc.y-2.7f*z;
                        drive[f,j]=new Vector2(Clamp(flare,-6,17),-1.95f*acc.x);
                    }
                    for(int j=0;j<Locks;j++) {
                        float side=(j-3)/3f;
                        drive[f,Panels+j]=new Vector2(5.5f-2.27f*crown.y+side*crown.x,
                            -6.5f*crown.x-1.1f*side*crown.y);
                    }
                }
                for(int j=0;j<Channels;j++) {
                    bool hair=j>=Panels;
                    float omega=hair ? 11.8f+1.2f*Sin(j*4.21f) : 14.4f+2.2f*Sin(j*2.4f);
                    Vector2 angle=default,velocity=default;
                    for(int n=0;n<5*Frames;n++) {
                        int f=n%Frames;
                        velocity+=dt*(omega*omega*(drive[f,j]-angle)-1.07f*omega*velocity);
                        angle+=dt*velocity;
                        result[f,j]=angle;
                    }
                }
                return result;
            }

            // A spring can lag behind a rising knee. Bound the rotation
            // against the thigh capsule in pelvis space before skinning.
            float Clearance(int panel) {
                var pelvis=Joint("Hips");
                float a=panel*(2*PI/Panels);
                float x=-Sin(a),z=Cos(a);
                float required=-8;
                float width=.216f*Abs(Joint("LeftThigh").localPosition.x)/(27*Pixel);
                foreach(string side in Sides) {
                    var top=pelvis.InverseTransformPoint(Joint(side+"Thigh").position);
                    var leg=pelvis.InverseTransformPoint(Joint(side+"Leg").position)-top;
                    float drop=Max(.20f,-leg.y);
                    var center=top+leg*(.27f/drop);
                    float projected=x*center.x+z*center.z;
                    float radius=.062f*Sqrt(1+Pow((leg.x*x+leg.z*z)/drop,2));
                    float shell=Sqrt(width*width*x*x+.169f*.169f*z*z);
                    required=Max(required,Atan2(projected+radius-shell,.32f)*Rad2Deg);
                }
                return Clamp(required,-8,24);
            }

            void ClearSkirt() {
                var pelvis=Joint("Hips");
                for(int i=0;i<2;i++) {
                    float sign=2*i-1;
                    var arm=Joint(Sides[i]+"Arm");
                    // Include palm depth and fingertips. Deflect the arm
                    // outwards only during the part of the arc over the hem.
                    float angle=0;
                    void Probe(Vector3 point,float margin) {
                        Vector3 p=pelvis.InverseTransformPoint(point);
                        if(p.y>.08f) return;
                        float r=SmoothStep(0,1,InverseLerp(.08f,-.19f,p.y));
                        float z=p.z/(.15f+.07f*r);
                        float build=Abs(Joint("LeftThigh").localPosition.x)/(27*Pixel);
                        float width=(.152f+.071f*r)*build*Sqrt(Max(0,1-z*z));
                        float offset=width+margin-sign*p.x;
                        float lever=Max(.2f,arm.position.y-point.y);
                        float correction=Atan2(offset,lever)*Rad2Deg;
                        // Smooth the transition from grazing to free swing.
                        angle+=.5f*(correction-angle+Sqrt(Pow(correction-angle,2)+.49f));
                    }
                    Probe(Joint(Sides[i]+"Wrist").position,.032f);
                    Probe(Joint(Sides[i]+"Middle").position,.026f);
                    foreach(string digit in Digits) {
                        var tip=Joint(Sides[i]+digit+"End");
                        Probe(tip.TransformPoint(sign*.009f,-.016f,0),.015f);
                    }
                    arm.rotation=Quaternion.AngleAxis(sign*Min(angle,17),pelvis.forward)*arm.rotation;
                }
            }

            void DrapeWalk(string name,float cycle,float stride) {
                if(!cycles.TryGetValue(name,out var loop)) {
                    cycles[name]=loop=SolveSprings(name,stride);
                    Walk(cycle,stride);
                }
                Vector2 Sample(int j,float lag=0) {
                    float f=Repeat(cycle*Frames-lag,Frames);
                    int a=FloorToInt(f)%Frames;
                    return Vector2.Lerp(loop[a,j],loop[(a+1)%Frames,j],f-Floor(f));
                }
                for(int i=0;i<Panels;i++) {
                    Vector2 root=Sample(i),hem=Sample(i,4.2f);
                    float a=2*PI*i/Panels;
                    var tangent=new Vector3(-Cos(a),0,-Sin(a));
                    float press=Clearance(i);
                    float bend=Max(.78f*root.x,press);
                    Joint("Pleat"+i).localRotation=Quaternion.AngleAxis(bend,tangent)*
                        Quaternion.Euler(0,0,.56f*root.y);
                    Joint("Hem"+i).localRotation=Quaternion.AngleAxis(Max(press-bend,1.16f*hem.x-.51f*root.x),tangent)*
                        Quaternion.Euler(0,.38f*hem.y,hem.y-.38f*root.y);
                }
                if(drape!=null) {
                    float frame=Repeat(cycle*Frames,Frames);
                    int a=FloorToInt(frame)%Frames;
                    var path=swings[name];
                    drape.Pose(0,Vector4.Lerp(path[a],path[(a+1)%Frames],frame-Floor(frame)));
                }
                var main=Sample(Panels+3);
                Joint("Lengths").localRotation=Quaternion.Euler(.39f*main.x,0,.37f*main.y);
                Joint("Ends").localRotation=Quaternion.Euler(.5f*main.x,0,.36f*main.y);
                for(int i=0;i<Locks;i++) {
                    Vector2 root=Sample(Panels+i),end=Sample(Panels+i,4+i*.38f);
                    Joint("Lock"+i).localRotation=Quaternion.Euler(.57f*root.x,0,.61f*root.y);
                    Joint("Tip"+i).localRotation=Quaternion.Euler(1.22f*end.x-.41f*root.x,
                        end.y*.28f,1.13f*end.y-.46f*root.y);
                }
            }

            void DrapePose(float t) {
                drape?.Pose(0);
                float Pitch(string side) {
                    var v=Joint("Hips").InverseTransformDirection(Joint(side+"Thigh").up);
                    return Atan2(v.z,v.y)*Rad2Deg;
                }
                float left=Pitch("Left"),right=Pitch("Right");
                for(int i=0;i<Panels;i++) {
                    float a=2*PI*i/Panels;
                    float bend=Lerp(right,left,.5f+.5f*Sin(a));
                    float factor=SmoothStep(0,1,InverseLerp(-1,1,Cos(a)));
                    float angle=Lerp(Max(0,bend),Min(0,bend),factor);
                    Joint("Pleat"+i).localRotation=Quaternion.Euler(angle*.86f,0,1.5f*Sin(t-a));
                    Joint("Hem"+i).localRotation=Quaternion.Euler(2*Sin(t-.6f+a),0,2*Sin(t-.65f-a));
                }
                float wave=Sin(t-.66f);
                Joint("Lengths").localRotation=Quaternion.Euler(2+1.6f*Cos(t),-2*wave,7*wave);
                Joint("Ends").localRotation=Quaternion.Euler(2*Sin(2*t-.91f),0,6*Sin(t-1.18f));
                for(int i=0;i<Locks;i++) {
                    float u=t-i*.17f;
                    Joint("Lock"+i).localRotation=Quaternion.Euler(2*Cos(u),0,4*Sin(u-.42f));
                    Joint("Tip"+i).localRotation=Quaternion.Euler(3*Cos(u-.68f),0,7*Sin(u-1.06f));
                }
            }
        }
    }
}
