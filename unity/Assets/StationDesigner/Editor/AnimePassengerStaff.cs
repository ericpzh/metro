using System;
using Metro.Build;
using Metro.View;
using UnityEditor;
using UnityEngine;
using static Metro.Editor.TurnaroundPassenger;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy {
        [SerializeField] bool staff;
        [SerializeField] int cityIndex,roster;
        [SerializeField] StaffRole job;
        static readonly string[] Cities=StationCityStyles.CityIds;
        StaffUniformSpec Uniform=>StationStaffUniforms.For(Cities[cityIndex],job);
        (Body body,int hair) Worker(int seed) {
            var spec=AnimePeopleGenerator.GenerateStaff(Cities[cityIndex],job,seed);
            return (ToStudyBody(spec.Body),spec.HairCut);
        }

        public string StaffName {
            get {
                var (adult,hair)=Worker(roster);
                return (adult==Body.Woman?"Lin":"Jun")+" · "+Cuts(adult)[hair];
            }
        }

        TurnaroundPassenger StaffDesign(Transform root) {
            var (adult,hair)=Worker(roster);
            return new(root,adult,job,Uniform,hair);
        }

        [MenuItem("Metro/Passengers/Anime staff uniforms")]
        static void OpenStaff() {
            var window=GetWindow<AnimePassengerStudy>("Anime passengers");
            window.SetStaff(window.cityIndex,window.job,window.roster);
            window.Repaint();
        }

        public void SetStaff(int city,StaffRole role,int seed) {
            if((uint)city>=Cities.Length || !Enum.IsDefined(typeof(StaffRole),role))
                throw new ArgumentOutOfRangeException();
            if(!staff) {
                OnDisable();
                staff=bases=playing=true;
                bindView=portrait=HandDetail=StationProps=false;
                view=1;
                yaw=-16;
                phase=0;
            } else if(city==cityIndex && role==job && seed==roster) return;
            cityIndex=city;
            job=role;
            roster=seed;
            if(actors!=null) RebuildSkin(0);
        }

        void DrawStaffControls() {
            using(new EditorGUILayout.HorizontalScope()) {
                int city=EditorGUILayout.Popup(cityIndex,Cities);
                var role=(StaffRole)EditorGUILayout.EnumPopup(job);
                int seed=EditorGUILayout.DelayedIntField(roster,GUILayout.Width(56));
                if(GUILayout.Button("Shuffle",GUILayout.Width(70))) {
                    // Skip a repeat without rebuilding the skin for each candidate.
                    var current=Worker(roster);
                    do { seed=unchecked(seed+1); } while(Worker(seed)==current);
                }
                StationProps=GUILayout.Toggle(StationProps,"Fixtures","Button",GUILayout.Width(68));
                if(city!=cityIndex || role!=job || seed!=roster) SetStaff(city,role,seed);
            }
        }
    }
}
