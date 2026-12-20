using System;
using System.IO;
using UnityEngine;
using UnityEditor;
using static UnityEngine.Mathf;
using Process=System.Diagnostics.Process;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy {
        // Align head pivots so all four styles can be inspected at one scale.
        public Texture2D HairFrame(float angle,float cycle,bool walking)=>HairPortraits(angle,cycle,walking,false);
        public Texture2D CutFrame(float angle,float cycle,bool walking)=>HairPortraits(angle,cycle,walking,true);

        Texture2D HairPortraits(float angle,float cycle,bool walking,bool wide) {
            if(!bases) throw new InvalidOperationException("Base models required");
            int height=walking?640:960;
            float radius=wide?.356f:walking?.305f:.285f;
            var rect=new Rect(0,0,height*(wide?4:3),height);
            preview.BeginStaticPreview(rect);
            Pose(walking?"Walk":"Wait",cycle,0,angle);
            for(int i=0;i<actors.Length;i++) {
                var actor=actors[i];
                actor.Root.position+=Vector3.right*((1.5f-i)*radius*(wide?2:1.5f))-actor.Joint("Head").position;
                // Publish the first bake before the close camera culls.
                actor.Root.GetComponentInChildren<MeshRenderer>(true).localBounds=actor.posed.bounds;
            }
            var camera=preview.camera;
            camera.orthographicSize=radius;
            var r=Quaternion.Euler(7,180,0);
            camera.transform.SetPositionAndRotation(Vector3.up*.052f-r*Vector3.forward*5,r);
            preview.Render(true);
            return preview.EndStaticPreview();
        }

        // Stream a single Unity camera pass with four equal, independently
        // crop-safe columns. Keep frame boundaries in the manifest for review.
        public void RecordCatalogue(string folder,bool pilot) {
            if(!bases) throw new InvalidOperationException("Base models required");
            const int width=2400,height=1080,fps=24;
            const float radius=1.035f;
            string path=Path.GetFullPath(Path.Combine(folder,pilot?"pilot":"catalogue"));
            string encoder=System.Environment.GetEnvironmentVariable("METRO_REVIEW_ENCODER")??
                "-c:v h264_nvenc -preset p4 -rc constqp -qp 13";
            // ReadPixels returns linear values for the preview target.
            const string srgb="'255*(1.055*pow(val/255,1/2.4)-0.055)'";
            var info=new System.Diagnostics.ProcessStartInfo("ffmpeg",
                $"-hide_banner -loglevel error -y -f rawvideo -pix_fmt rgba -s {width}x{height} -r {fps} -i pipe:0 "+
                $"-vf vflip,lutrgb=r={srgb}:g={srgb}:b={srgb},format=yuv420p {encoder} -g 24 -movflags +faststart \"{path}.mp4\"") {
                CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardError=true
            };
            using var movie=Process.Start(info);
            var errors=movie.StandardError.ReadToEndAsync();
            using var report=new StreamWriter(path+".tsv") { AutoFlush=true };
            var rgba=new Texture2D(width,height,TextureFormat.RGBA32,false);
            var bytes=new byte[width*height*4];
            int start=0;
            foreach(var item in fixtures.Values) item.SetActive(false);
            var previous=RenderTexture.active;
            preview.BeginStaticPreview(new Rect(0,0,width,height));
            try {
                var input=movie.StandardInput.BaseStream;
                var camera=preview.camera;
                camera.orthographicSize=radius;
                foreach(string name in ClipNames) {
                    string action=name.Split('_')[0];
                    bool seat=action=="Sit" || action=="Toilet";
                    bool rail=action.StartsWith("Escalator");
                    bool walk=action=="Walk" || action=="WalkFast" || action=="WalkSlow";
                    bool left=name.EndsWith("_Left") || !name.Contains("_") &&
                        (action=="EscalatorLeft" || !rail && action!="QR" && action!="Card");
                    float angle=seat?64:rail?57:walk?54:32;
                    if(!left) angle=-angle;
                    int count=RoundToInt(Duration(name)*fps);
                    if(pilot && name!="Sit" && name!="Walk" && name!="EscalatorLeft") continue;
                    if(pilot) count=24;
                    for(int f=0;f<count;f++) {
                        float cycle=(float)f/count;
                        float yaw=angle;
                        if(seat) yaw=70-42*Pow(Sin(PI*cycle),2);
                        if(walk && name=="WalkSlow") yaw=18;
                        if(action=="Idle" || action=="Queue" || action=="Wait") yaw=18+12*Sin(2*PI*cycle);
                        Pose(name,cycle,0,yaw);
                        float spacing=2*radius*width/height/4;
                        for(int k=0;k<4;k++) actors[k].Root.position=Vector3.right*((1.5f-k)*spacing);
                        var rotation=Quaternion.Euler(seat?8:3.4f,180,0);
                        camera.transform.SetPositionAndRotation(Vector3.up*.91f-rotation*Vector3.forward*5,rotation);
                        preview.Render(true);
                        RenderTexture.active=camera.targetTexture;
                        rgba.ReadPixels(new Rect(0,0,width,height),0,0,false);
                        rgba.GetRawTextureData<byte>().CopyTo(bytes);
                        input.Write(bytes,0,bytes.Length);
                    }
                    report.WriteLine($"{name}\t{start}\t{count}\t{fps}");
                    start+=count;
                }
            } finally {
                DestroyImmediate(preview.EndStaticPreview());
                RenderTexture.active=previous;
                DestroyImmediate(rgba);
                movie.StandardInput.Close();
                movie.WaitForExit();
                if(movie.ExitCode!=0) throw new IOException(errors.Result);
            }
        }
    }
}
