using UnityEngine;
using static UnityEngine.Mathf;
using static Metro.Editor.TurnaroundPassenger;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        int skirtStart, skirtColumns, skirtRows;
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
            if(look is Look.Midi or Look.Cardigan) {
                skirtStart=start;
                skirtColumns=columns;
                skirtRows=rows;
            }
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
        // The small runtime skeleton only has front and back swing bones.
        // Bake the extra bend over the knees before the mesh optimizer reorders
        // the sewing grid. Both renderers can then sample it by thigh pitch.
        void BakeSkirtDrape(Mesh mesh) {
            if(skirtRows==0) return;
            var rest=mesh.vertices;
            var normals=mesh.normals;
            var posed=(Vector3[])rest.Clone();
            var delta=new Vector3[rest.Length];
            var normalDelta=new Vector3[rest.Length];
            int stride=skirtColumns+1;
            float thigh=hipHeight-kneeHeight;
            float lap=child?.047f:.064f;
            float seat=child?.071f:.096f;
            float radius=child?.071f:.086f;
            var pelvis=Vector3.up*hipHeight;
            for(int frame=1;frame<=3;frame++) {
                float pitch=frame*PI/6, bend=Sin(pitch);
                var along=new Vector3(0,-Cos(pitch),bend);
                var up=new Vector3(0,bend,Cos(pitch));
                for(int i=0;i<=skirtColumns;i++) {
                    float a=2*PI*(i%skirtColumns)/skirtColumns;
                    float x=-Sin(a),z=Cos(a);
                    float front=SmoothStep(0,1,InverseLerp(-.65f,.62f,z));
                    float side=Pow(Abs(x),4);
                    var waist=rest[skirtStart+i]-pelvis;
                    float start=Lerp(-seat,lap*1.55f,front)*bend;
                    float height=Lerp(-seat,lap,front)-side*.016f;
                    float offset=Lerp(-radius*1.4f,radius,.5f+.5f*z);
                    // The inside path turns down sooner. Forward travel must
                    // never reverse behind the knee, even for a deep bend.
                    var knee=along*thigh;
                    var corner=knee+Vector3.forward*offset+Vector3.up*(height*bend);
                    var entry=along*(thigh+Min(0,offset)*bend-Lerp(.18f,.10f,front)*thigh)+up*height;
                    var exit=knee+Vector3.forward*offset-Vector3.up*Lerp(seat+.045f,lap*.48f,front);
                    var origin=along*start+up*height;
                    for(int j=1;j<=skirtRows;j++) {
                        int index=skirtStart+j*stride+i;
                        float v=j/(float)skirtRows;
                        float distance=Max(0,hipHeight-rest[index].y);
                        // The back tucks under the seat while the front has a
                        // shorter path along the upper surface of the thighs.
                        float roll=InverseLerp(.5f,.75f,v);
                        var p=v<.5f ? Vector3.Lerp(origin,entry,2*v) :
                            Vector3.Lerp(Vector3.Lerp(entry,corner,roll),Vector3.Lerp(corner,exit,roll),roll);
                        p.y-=InverseLerp(.75f,1,v)*(thigh*.39f-.044f*(1-front));
                        float width=Lerp(.168f,.204f,v)*breadth;
                        p.x=x*width;
                        if(look==Look.Cardigan)
                            p+=Vector3.Lerp(up*z,Vector3.forward*z,roll)*Pleat(a)*Pixel
                                +Vector3.right*(x*Pleat(a)*Pixel*breadth);
                        p=Vector3.Lerp(waist,p,SmoothStep(0,1,InverseLerp(0,.23f,v)));
                        // Ease the fabric around the seat before travelling
                        // along the underside of the thigh.
                        float t=InverseLerp(0,.25f,v);
                        float back=bend*(1-front)*(1-SmoothStep(0,1,InverseLerp(.25f,.5f,v)));
                        p.z=Lerp(p.z,Lerp(waist.z,-seat*.42f,t*t*t),back);
                        p.y=Lerp(p.y,Lerp(waist.y,height,1-(1-t)*(1-t)),back);
                        // Keep the free hem below the knee while bending. At a
                        // shallow angle preserve the standing silhouette.
                        float free=SmoothStep(0,1,InverseLerp(.25f,.72f,v));
                        p.y=Lerp(-distance,p.y,Lerp(bend,1,free));
                        p.x=Lerp(rest[index].x,p.x,bend);
                        posed[index]=pelvis+p;
                        delta[index]=posed[index]-rest[index];
                    }
                }
                mesh.vertices=posed;
                mesh.RecalculateNormals();
                var bent=mesh.normals;
                for(int j=0;j<=skirtRows;j++) {
                    int first=skirtStart+j*stride,last=first+skirtColumns;
                    bent[first]=bent[last]=(bent[first]+bent[last]).normalized;
                    for(int k=first;k<=last;k++) normalDelta[k]=bent[k]-normals[k];
                }
                mesh.AddBlendShapeFrame("SeatedDrape",frame*100f/3,delta,normalDelta,null);
            }
            mesh.vertices=rest;
            mesh.normals=normals;
            mesh.RecalculateBounds();
        }
    }
}
