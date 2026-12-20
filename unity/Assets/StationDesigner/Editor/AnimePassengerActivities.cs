using System.Collections.Generic;
using Metro.View;
using UnityEngine;
using static UnityEngine.Mathf;
using static Metro.Editor.TurnaroundPassenger;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy {
        // The gate can return to Walk after only 0.65 m of travel. Fit
        // the catalogue's active half into the first part of admission.
        static float SourcePhase(string clipName,float cycle) {
            if(!clipName.StartsWith("Card") && !clipName.StartsWith("QR")) return cycle;
            return cycle<.2f?cycle*2.6f:Lerp(.52f,1,(cycle-.2f)/.8f);
        }

        sealed partial class Actor {
            readonly Quaternion[] restArm=new Quaternion[2],restElbow=new Quaternion[2];
            readonly float[] ankleHeight=new float[2];

            public void MeasureRestArms(Dictionary<string,Transform> driver) {
                for(int i=0;i<2;i++) {
                    restArm[i]=driver[Sides[i]+"Arm"].localRotation;
                    restElbow[i]=driver[Sides[i]+"Forearm"].localRotation;
                }
            }

            // The source has no wrists. Read the reach envelope from its upper
            // and lower arm channels, then solve Lin's shorter limbs in metres.
            // Some imported hand variants cross the body. Use the selected
            // channel for handedness, not the sign of a source bone's X.
            float Extension(Dictionary<string,Transform> driver,string action) {
                float peak=action switch {
                    "QR"=>45, "Card"=>64, "Escalator" or "EscalatorLeft"=>101,
                    "Wash"=>110, "Door"=>80, "Lift"=>88, _=>93
                };
                float distance=0;
                for(int i=0;i<2;i++) {
                    float arm=Quaternion.Angle(restArm[i],driver[Sides[i]+"Arm"].localRotation);
                    float elbow=Quaternion.Angle(restElbow[i],driver[Sides[i]+"Forearm"].localRotation);
                    distance=Max(distance,arm+.48f*elbow);
                }
                return SmoothStep(0,1,InverseLerp(10,peak,distance));
            }

            void Activity(Dictionary<string,Transform> driver,string name,float cycle,float travelPhase,Vector3 size,int profile) {
                int split=name.IndexOf('_');
                string action=split<0?name:name.Substring(0,split);
                bool gate=action=="QR" || action=="Card";
                bool rail=action=="Escalator" || action=="EscalatorLeft";
                bool seat=action=="Sit" || action=="Toilet";
                bool wash=action=="Wash";
                bool waiting=action=="Wait" || action=="Queue" || action=="WalkWait";
                bool left=split<0 ? action=="EscalatorLeft" || (!rail && !gate)
                    : name.EndsWith("_Left",System.StringComparison.Ordinal);
                if(joints.ContainsKey((left?"Left":"Right")+"Carry")) left=!left;
                float t=cycle*2*PI;
                float reach=seat||waiting?0:Extension(driver,action);
                float sit=seat?SmoothStep(0,1,Quaternion.Angle(Quaternion.identity,
                    driver["LeftThigh"].localRotation)/90):0;
                var pelvis=Joint("Hips");
                float ratio=baseModel?scale/TurnaroundPassenger.Scale:1;
                if(gate) {
                    // Gates play a gesture on top of distance-driven walking.
                    // The standalone take has no travelled distance.
                    float phase=travelPhase>=0?travelPhase:Repeat(cycle*8/1.12f,1);
                    string gateProfile=PassengerAppearance.WalkClipName(profile);
                    float gateStride=(float)PassengerAppearance.DefaultWalkProfiles[profile].stride;
                    if(baseModel && ratio<.8f) gateStride*=(float)PassengerAppearance.ChildHorizontalScale;
                    Walk(phase,gateStride);
                    DrapeWalk("Live"+gateProfile,phase,gateStride);
                    float side=left?1:-1;
                    pelvis.localPosition+=Vector3.right*(side*.083f*SmoothStep(1,0,InverseLerp(.53f,.72f,cycle)));
                    RelaxHands(name,phase*2*PI,true);
                } else {
                    float weight=Sin(t*2-.5f)*(waiting?.021f:.006f)*(1-sit);
                    // The stop is 0.205 m forward of the bench centre. Allow
                    // the pelvis to travel back while the soles stay planted.
                    float bench=action=="Toilet"?.43f:.49f;
                    float height=baseModel?Min(hips.y-.032f,bench/size.y+.109f*ratio):Clamp(bench/size.y+.109f,.48f,.69f);
                    float back=-.205f*ratio/size.z;
                    float front=seat?.13f:0;
                    pelvis.localPosition=new Vector3(weight,Lerp(hips.y-.008f+.003f*Cos(2*t),height,sit),
                        Lerp(front,back,sit));
                    pelvis.localRotation=Quaternion.Euler(0,weight*140,-weight*82);
                    float lean=seat?13*Sin(PI*sit)+3*sit:wash?13*reach:rail?0:4*reach;
                    Joint("Chest").localRotation=driver["Chest"].localRotation*Quaternion.Euler(lean,0,weight*98);
                    Joint("Head").localRotation=driver["Head"].localRotation*Quaternion.Euler(
                        -lean*.43f+(wash?14:4)*reach,0,0);
                    for(int i=0;i<2;i++) {
                        float s=i*2-1;
                        float step=seat?SmoothStep(0,1,InverseLerp(.02f,.15f,Min(cycle,1-cycle)-i*.038f)):0;
                        float lift=.036f*Sin(PI*step);
                        float z=Lerp(front+s*(rail?.012f:.034f),.225f+s*.024f,step);
                        float sole=ankleHeight[i]+lift;
                        if(seat && baseModel) {
                            // Keep the thigh across the cushion. Shorter shins
                            // hang freely when the floor is out of reach.
                            float thigh=Joint(Sides[i]+"Leg").localPosition.magnitude;
                            float shin=Joint(Sides[i]+"Foot").localPosition.magnitude;
                            z=Lerp(z,back+thigh+.021f+s*.018f,sit);
                            sole=Lerp(sole,Max(ankleHeight[i],height-.012f*ratio-shin),sit);
                        }
                        PlaceFoot(i,new Vector3(s*.078f*ratio,sole,z),Quaternion.Euler(0,s*6,0));
                        var arm=Joint(Sides[i]+"Arm");
                        var fore=Joint(Sides[i]+"Forearm");
                        var wrist=Joint(Sides[i]+"Wrist");
                        float spread=wearingSkirt?.22f:.145f;
                        arm.rotation=Quaternion.FromToRotation(fore.localPosition,new Vector3(s*spread,-1,-.10f));
                        fore.rotation=Quaternion.FromToRotation(wrist.localPosition,new Vector3(s*(spread-.10f),-1,.24f+.045f*Sin(t+s)));
                    }
                    RelaxHands(name,t,true);
                    DrapePose(t);
                    if(seat) SeatedCloth(sit);
                    // Let the loose ends trail the torso as it tips forward.
                    Joint("Lengths").localRotation*=Quaternion.Euler(-.45f*lean,0,0);
                }
                FollowThrough(name,cycle,gate);
                if(wearingSkirt) ClearSkirt();
                for(int i=0;i<2;i++) {
                    float s=2*i-1;
                    if(seat) {
                        // Approach from outside the skirt before turning onto the lap.
                        float bend=Sin(sit*PI);
                        var thigh=Joint(Sides[i]+"Thigh");
                        var knee=Joint(Sides[i]+"Leg");
                        var along=(knee.position-thigh.position).normalized;
                        var up=Vector3.ProjectOnPlane(Vector3.up,along).normalized;
                        // Compress only the top of the fabric under the palms.
                        float pressure=SmoothStep(0,1,InverseLerp(.65f,1,sit));
                        var lap=Joint(Sides[i]+"Lap");
                        lap.position-=up*(.012f*ratio*pressure);
                        float depth=baseModel?(.076f*Clamp(ratio,.82f,1.08f)+.005f):wearingSkirt?.088f:.074f;
                        var target=Vector3.Lerp(thigh.position,knee.position,.48f)+up*depth+
                            new Vector3(s*(.009f+.125f*bend)*ratio,.083f*bend,0);
                        // Sweep clear of the flared sides while the skirt is
                        // still folding. Release the offset at both endpoints.
                        if(wearingSkirt) target+=new Vector3(s*.097f,.048f,.018f)*bend;
                        Reach(i,target,sit,along-up*(wearingSkirt?.013f:.052f),0,lap:true);
                    } else if(reach>0 && (wash && split<0 || (i==0)==left)) {
                        float beat=Sin(6*t+s);
                        Vector3 goal=action switch {
                            "Ticket"=>new(s*.14f,1.24f+.023f*beat,.431f),
                            "Vending"=>new(s*.15f,1.11f+.034f*beat,.394f),
                            "Shop"=>new(s*.18f,1.18f+.039f*beat,.411f),
                            "Lift"=>new(s*.26f,1.22f,.36f),
                            "Door"=>new(s*.23f,1.06f,.346f),
                            "Wash"=>new(s*.058f,1.006f+.022f*beat,.356f+.032f*Cos(6*t+s)),
                            "QR" or "Card"=>new(s*.32f,action=="QR"?1.11f:1.086f,.16f-.93f*Min(.2f,cycle)),
                            _=>RailTarget(s,cycle,size)
                        };
                        if(!rail) {
                            goal.x/=size.x;
                            goal.y/=size.y;
                            goal.z/=size.z;
                        }
                        Vector3 direction=rail?new Vector3(.16f*s,cycle<.5f?.48f:-.43f,1):gate?new Vector3(.42f*s,-.25f,1):
                            wash?new Vector3(-.33f*s,-.55f,1):new Vector3(0,.21f,1);
                        Reach(i,goal,reach,direction,rail?14:gate?17:wash?5:9,rail:rail);
                    }
                }
            }

            // Four six-frame bands, matching PassengerAppearance.RailTimeline.
            // Nominal 30 degree belt, with a shorter lead for Lin's arm span.
            Vector3 RailTarget(float side,float cycle,Vector3 size) {
                int band=Clamp(FloorToInt((cycle*(PassengerAppearance.ActivitySamples-1)+.01f)/6),0,3);
                // A short rider grips nearer the hip on the uphill side.
                float lead=baseModel && scale<.8f && band<2?.035f:.19f;
                float y=1.055f/Cos(PI/6)+(band>=2?-lead:lead)*Tan(PI/6);
                return new Vector3(side*((band&1)==0?.334f:.467f)/size.x,y/size.y,lead/size.z);
            }

            void Reach(int i,Vector3 target,float amount,Vector3 direction,float curl,bool rail=false,bool lap=false) {
                string side=Sides[i];
                float s=i*2-1;
                var arm=Joint(side+"Arm");
                var fore=Joint(side+"Forearm");
                var wrist=Joint(side+"Wrist");
                Quaternion hand=wrist.rotation,upperRest=arm.rotation,lowerRest=fore.rotation;
                Vector3 d=Vector3.Lerp(wrist.position,target,amount)-arm.position;
                float a=fore.localPosition.magnitude,b=wrist.localPosition.magnitude;
                float length=Clamp(d.magnitude,Abs(a-b)+.002f,a+b-.002f);
                Vector3 axis=d.normalized;
                float along=(a*a-b*b+length*length)/(2*length);
                var restPole=new Vector3(s*.52f,-1,-.58f);
                var guide=rail?new Vector3(.34f*s,-.36f,-1.2f)-direction*.46f:restPole;
                Vector3 pole=Vector3.ProjectOnPlane(Vector3.Lerp(restPole,guide,amount),axis).normalized;
                Vector3 upper=axis*along+pole*Sqrt(Max(0,a*a-along*along));
                float solve=SmoothStep(0,1,amount*3);
                arm.rotation=Quaternion.Slerp(upperRest,Quaternion.FromToRotation(fore.localPosition,upper),solve);
                fore.rotation=Quaternion.Slerp(lowerRest,Quaternion.FromToRotation(wrist.localPosition,axis*length-upper),solve);
                var normal=new Vector3(.596f*s,.326f,-.733f);
                var bind=Quaternion.LookRotation(new Vector3(.48f*s,-.877f,0),normal);
                // The hand travels with the solved forearm throughout the reach.
                // Spread pronation up the forearm instead of twisting a single
                // narrow ring at the wrist. Limit flexion independently of roll.
                Vector3 shaft=(wrist.position-fore.position).normalized;
                Vector3 restAlong=hand*(bind*Vector3.forward);
                Vector3 neutral=Vector3.RotateTowards(shaft,restAlong,14*Deg2Rad,0);
                Vector3 forward=Vector3.RotateTowards(shaft,direction.normalized,(rail?23:lap?19:30)*Deg2Rad,0);
                forward=Vector3.Slerp(neutral,forward,amount);
                var palm=Quaternion.LookRotation(forward,Vector3.Lerp(hand*normal,s*Vector3.right,amount));
                var rotation=palm*Quaternion.Inverse(bind);
                float roll=Vector3.SignedAngle(Vector3.ProjectOnPlane(fore.rotation*normal,shaft),
                    Vector3.ProjectOnPlane(rotation*normal,shaft),shaft);
                fore.rotation=Quaternion.AngleAxis(Clamp(roll,-82,82)*amount*.83f,shaft)*fore.rotation;
                wrist.rotation=rotation;
                for(int j=0;j<Digits.Length;j++) {
                    if(lap) {
                        string finger=side+Digits[j];
                        void Flatten(string suffix,float angle) {
                            var joint=Joint(finger+suffix);
                            joint.localRotation=Quaternion.Slerp(joint.localRotation,Quaternion.AngleAxis(s*angle,normal),amount);
                        }
                        Flatten("",1+j*.55f);
                        Flatten("Mid",4+j);
                        Flatten("End",2);
                        continue;
                    }
                    float grip=amount*curl*(j==0?.32f:1);
                    Joint(side+Digits[j]).localRotation*=Quaternion.AngleAxis(s*grip,normal);
                    Joint(side+Digits[j]+"Mid").localRotation*=Quaternion.AngleAxis(s*grip,normal);
                }
            }

            void SeatedCloth(float sit) {
                if(joints.TryGetValue("Satchel",out var bag)) {
                    float lift=bag.localPosition.x>0 && drape!=null?.094f:.047f;
                    bag.localPosition+=sit*new Vector3(.045f*Sign(bag.localPosition.x),lift,.045f);
                }
                if(drape!=null) { drape.Pose(sit); return; }
                for(int i=0;i<Panels;i++) {
                    float z=Cos(i*2*PI/Panels);
                    float front=SmoothStep(0,1,InverseLerp(-.28f,.65f,z));
                    var panel=Joint("Pleat"+i);
                    var hem=Joint("Hem"+i);
                    // The front lies on the thighs, the back gathers on the
                    // seat instead of hanging vertically through the bench.
                    float angle=Lerp(-12,-67,front);
                    var folded=Quaternion.Euler(angle,0,0);
                    panel.localRotation=Quaternion.Slerp(panel.localRotation,folded,sit);
                    hem.localRotation=Quaternion.Slerp(hem.localRotation,
                        Quaternion.Euler(Lerp(-84,-79,front)-angle,0,0),sit);
                    var pivot=panel.localPosition+hem.localPosition;
                    float pressure=Exp(-Pow((Abs(pivot.x)-.088f)/.055f,2))*front;
                    panel.localPosition+=Vector3.up*((.007f-.012f*pressure)*front*sit);
                    float support=0;
                    foreach(string side in Sides) {
                        var thigh=Joint(side+"Thigh");
                        var knee=Joint(side+"Leg");
                        float rise=(knee.position.y-thigh.position.y)*.58f;
                        support+=.5f*rise;
                    }
                    pivot.y=Lerp(-.069f,.053f+support-.011f*pressure,front);
                    pivot.z=Lerp(.145f*z+.018f,.248f,front);
                    hem.localPosition=Vector3.Lerp(hem.localPosition,
                        Quaternion.Inverse(folded)*(pivot-panel.localPosition),sit);
                }
            }
        }
    }
}
