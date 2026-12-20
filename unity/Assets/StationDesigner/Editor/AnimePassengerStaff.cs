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
        static readonly int[] Tucked={1,5,6,9},Short={0,1,2,3,4,5,7,8};
        StaffUniformSpec Uniform=>StationStaffUniforms.For(Cities[cityIndex],job);
        (Body body,int hair) Worker(int seed) {
            uint Roll(uint salt)=>PassengerAppearance.IdentityHash(seed,
                PassengerAppearance.IdentityHash(cityIndex*16+(int)job,salt));
            var adult=(Roll(0x534558u)&1)==0?Body.Woman:Body.Man;
            uint roll=Roll(0x435554u);
            // Keep high ties and buns clear of caps and helmets. Long loose
            // lengths are also tied up for maintenance and food service.
            if(Uniform.Hat==StaffUniformHat.None && job is not (StaffRole.Mechanic or StaffRole.Store))
                return (adult,(int)(roll % Cuts(adult).Length));
            int[] options=adult==Body.Woman?Tucked:Short;
            return (adult,options[roll%options.Length]);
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
