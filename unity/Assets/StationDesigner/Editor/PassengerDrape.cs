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

}
