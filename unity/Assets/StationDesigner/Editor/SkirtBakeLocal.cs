using Metro.View;
using UnityEditor;
using UnityEngine;
using Unity.Pipeline.Commands;
namespace Metro.Editor {
    static class SkirtBakeLocal {
        [CliGroupCommand("metro","Bake long skirts", Effect=CommandEffect.Destructive, Tags=new[]{"assets"})]
        internal static ExitCode BakeLongSkirts(CommandContext cmd) {
            var cat=AssetDatabase.LoadAssetAtPath<AnimePeopleCatalogue>(AnimePeopleCatalogue.AssetPath);
            int count=0;
            foreach(var row in cat.outfits) {
                if(row.outfitId is not ("blouse-skirt" or "rose-slate-skirt" or "street-cardigan")) continue;
                if(!AnimeOutfitCatalog.TryGet(row.outfitId,out var def)) throw new System.Exception(row.outfitId);
                var dst=row.mesh;
                var src=TurnaroundPassenger.BuildRuntimePassengerOutfit(row.body,def,dst.bindposes,out var tex);
                UnityEngine.Object.DestroyImmediate(tex);
                if(src.blendShapeCount!=1) throw new System.Exception("missing "+row.outfitId);
                dst.ClearBlendShapes();
                dst.Clear(false);
                dst.indexFormat=src.indexFormat;
                dst.SetVertices(src.vertices);
                dst.SetNormals(src.normals);
                dst.SetUVs(0,src.uv);
                dst.SetUVs(1,src.uv2);
                dst.SetTriangles(src.triangles,0);
                dst.boneWeights=src.boneWeights;
                dst.bindposes=src.bindposes;
                var dp=new Vector3[src.vertexCount];
                var dn=new Vector3[src.vertexCount];
                for(int f=0;f<src.GetBlendShapeFrameCount(0);f++){
                    src.GetBlendShapeFrameVertices(0,f,dp,dn,null);
                    dst.AddBlendShapeFrame(src.GetBlendShapeName(0),src.GetBlendShapeFrameWeight(0,f),dp,dn,null);
                }
                dst.RecalculateBounds();
                UnityEngine.Object.DestroyImmediate(src);
                EditorUtility.SetDirty(dst);
                AssetDatabase.SaveAssetIfDirty(dst);
                count++;
            }
            cmd.Result.Write(new Newtonsoft.Json.Linq.JObject { ["count"]=count });
            return ExitCode.Success;
        }
    }
}
