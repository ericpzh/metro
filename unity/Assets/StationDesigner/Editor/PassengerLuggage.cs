using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        int BagSide=>carry.EndsWith("-left")?1:-1;

        void DayBag() {
            if(carry=="none") return;
            if(carry is "hiking" or "daypack") {
                Pack();
                if(carry=="hiking") {
                    int bagColor=neutralBagColors?0xf4f2ee:outfit.bag;
                    int strapInk=neutralBagColors?0x5c606a:Ink;
                    // Lid, contrast webbing and twin expansion pockets.
                    Attach("Chest");
                    Wrap(646,288,(p,u,v)=>Tone(RGB(bagColor),.86f+.09f*Cos(4*PI*u)+Groove(p.y-210)),
                        Ring(157,12,10,0,-77),Ring(164,41,25,0,-78),Ring(188,53,32,0,-78),
                        Ring(211,50,34,0,-78),Ring(217,32,24,0,-78));
                    foreach(int sign in new[]{-1,1}) {
                        Wrap(243,325,(p,u,v)=>Tone(RGB(p.y<269?strapInk:bagColor),.9f+.1f*Cos(2*PI*u)+Groove(p.y-275)),
                            Ring(260,10,12,sign*53,-69),Ring(269,15,22,sign*53,-69),
                            Ring(306,15,21,sign*53,-69),Ring(318,4,5,sign*53,-69));
                        Wrap(88,284,(p,u,v)=>Tone(RGB(Abs(p.y-215)<5?0xadb2ae:strapInk),.89f+Rib(23*u,p.y)),
                            Ring(170,4,3,sign*24,-93),Ring(192,5,3,sign*24,-108),
                            Ring(209,5,3,sign*24,-109),Ring(238,5,3,sign*24,-95));
                    }
                }
                return;
            }
            if(carry.StartsWith("shoulder") || carry.StartsWith("crossbody")) {
                ShoulderBag();
                return;
            }

            // The handle pivot sits inside the curl of the fingers. The bag
            // is built vertically at rest so its rotation can follow gravity.
            region=Region.Arm;
            bool small=carry.StartsWith("purse");
            int s=BagSide;
            string side=s>0?"Left":"Right";
            var grip=Hand(s,33,0,-6);
            Joint(side+"Carry",side+"Wrist",grip.x,grip.y,grip.z);
            Attach(side+"Carry");
            float x=grip.x-157,y=grip.y,z=grip.z;
            float drop=small?34:43,depth=small?32:48,h=small?48:68,w=small?12:16;
            float offset=s*(small?4:6);
            int handBagColor=neutralBagColors?0xf4f2ee:outfit.bag;
            Patch(96,356,18,44,(u,v)=>{
                float a=2*PI*u,t=2*v-1;
                float bend=SmoothStep(0,1,InverseLerp(.33f,1,Abs(t)));
                return new Vector3(grip.x+offset*bend+2.4f*Sin(a),y+drop*bend+2.3f*Cos(a)*(1-bend),
                    z+depth*.59f*Sin(t*PI*.5f)+Sign(t)*bend*2.3f*Cos(a));
            },(p,u,v)=>Tone(RGB(Abs(v-.5f)>.41f?0xd3ad76:handBagColor),.82f+.13f*Cos(u*2*PI)));
            x+=offset;
            y+=drop-5;
            Wrap(562,345,(p,u,v)=>{
                float a=u*2*PI,dy=p.y-y;
                float light=.95f+.105f*Sin(a)*s+Weave(u*190,dy)+Groove(dy-9);
                if(Abs(Sin(a))>.68f) {
                    float panel=dy-19+Abs(p.z-z)*.23f;
                    light+=Groove(panel)+.19f*Stitch(panel+2,p.z);
                    return Snap(Tone(RGB(handBagColor),light),p.z-z,dy-18);
                }
                return Tone(RGB(handBagColor),light+Groove((p.x-157-x)*.8f));
            },Ring(y,2,depth-10,x,z),Ring(y+6,w-4,depth-4,x,z),Ring(y+19,w,depth,x,z),
                Ring(y+h-6,w,depth+1,x,z),Ring(y+h,w-4,depth-4,x,z),Ring(y+h+1,1,1,x,z));
            region=Region.Body;
        }
    }

    public sealed partial class AnimePassengerStudy {
        sealed partial class Actor {
            void CarryBag(float cycle,bool walking) {
                for(int i=0;i<2;i++) {
                    string side=Sides[i];
                    if(!joints.TryGetValue(side+"Carry",out var handle)) continue;
                    float s=2*i-1,t=cycle*2*PI;
                    float swing=walking?s*Cos(t-.65f):0;
                    var arm=Joint(side+"Arm");
                    var fore=Joint(side+"Forearm");
                    var wrist=Joint(side+"Wrist");
                    // Reserve the carrying hand. It stays beside the seat
                    // even while the other hand moves onto the lap.
                    arm.rotation=Quaternion.FromToRotation(fore.localPosition,
                        new Vector3(s*(wearingSkirt?.36f:.27f),-1,.19f*swing-.07f));
                    fore.rotation=Quaternion.FromToRotation(wrist.localPosition,new Vector3(s*.095f,-1,.22f*swing+.17f));
                    var axis=new Vector3(.596f*s,.326f,-.733f);
                    wrist.rotation=Quaternion.LookRotation(new Vector3(.045f*s,-1,.14f*swing),new Vector3(.18f*s,0,-1))
                        *Quaternion.Inverse(Quaternion.LookRotation(new Vector3(.48f*s,-.877f,0),axis));
                    foreach(string digit in TurnaroundPassenger.Digits) {
                        Joint(side+digit).localRotation=Quaternion.AngleAxis(s*42,axis);
                        Joint(side+digit+"Mid").localRotation=Quaternion.AngleAxis(s*79,axis);
                        Joint(side+digit+"End").localRotation=Quaternion.AngleAxis(s*36,axis);
                    }
                    handle.rotation=Quaternion.Euler(walking?9*s*Cos(t-1.17f):0,4*s,2*s);
                }
            }
        }
    }
}
