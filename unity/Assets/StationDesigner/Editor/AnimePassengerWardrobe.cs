using System;
using System.Linq;
using UnityEditor;
using UnityEngine;
using static Metro.Editor.TurnaroundPassenger;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy {
        [SerializeField] int[] bags=new int[4];
        static string Category(int index)=>index is 1 or 2?"male":"female";
        static OutfitSpec[] Eligible(string sex)=>Outfits.Where(o=>o.sex==null || o.sex==sex).ToArray();
        static readonly OutfitSpec[] male=Eligible("male"),female=Eligible("female");
        static OutfitSpec[] Collection(int i)=>Category(i)=="male"?male:female;
        static string[] Options(int i)=>Looks.Concat(Collection(i).Select(o=>"Passenger/"+o.label)).ToArray();
        static readonly string[] bagLabels=Bags.Select(b=>b.Replace('-',' ')).ToArray();
        string[][] wardrobeLabels;

        [MenuItem("Metro/Passengers/Anime passenger clothing")]
        static void OpenClothing() {
            var window=GetWindow<AnimePassengerStudy>("Anime passengers");
            window.ClothingLineup();
            window.Repaint();
        }

        public void ClothingLineup() {
            UseBases(true);
            view=0;
            SetRecipe(0,"soft-female-blouse-skirt-crossbody-right");
            SetRecipe(1,"soft-male-navy-suit-handbag-left");
            SetRecipe(2,"soft-male-sport-shorts-daypack");
            SetRecipe(3,"soft-female-trail-hiking");
        }

        public string[] PassengerRecipes(int i) => Collection(i).SelectMany(o=>
            Bags.Select(b=>$"soft-{Category(i)}-{o.id}-{b}")).ToArray();

        public string CurrentRecipe(int i)=>looks[i]<Looks.Length?null:
            $"soft-{Category(i)}-{Collection(i)[looks[i]-Looks.Length].id}-{Bags[bags[i]]}";

        public void SetRecipe(int i,string recipe) {
            int n=Array.IndexOf(PassengerRecipes(i),recipe);
            if(n<0) throw new ArgumentException("Unknown passenger outfit for this body",nameof(recipe));
            SelectOutfit(i,Looks.Length+n/Bags.Length,n%Bags.Length);
        }

        void SelectOutfit(int i,int number,int bag) {
            if(!bases || staff || (uint)i>=4 || (uint)number>=Looks.Length+Collection(i).Length ||
                (uint)bag>=Bags.Length) throw new ArgumentOutOfRangeException();
            if(looks[i]==number && bags[i]==bag) return;
            looks[i]=number;
            bags[i]=bag;
            RebuildSkin(i);
        }

        TurnaroundPassenger DressBase(Transform root,int i) => looks[i]<Looks.Length
            ? new(root,(Body)i,(Look)looks[i],cuts[i])
            : new(root,(Body)i,Collection(i)[looks[i]-Looks.Length],Bags[bags[i]],cuts[i]);

        void DrawOutfit(int i) {
            wardrobeLabels??=Enumerable.Range(0,4).Select(Options).ToArray();
            int number=EditorGUILayout.Popup(looks[i],wardrobeLabels[i]);
            int bag=bags[i];
            if(number>=Looks.Length) bag=EditorGUILayout.Popup(bag,bagLabels);
            else EditorGUILayout.LabelField("Built-in accessories",EditorStyles.miniLabel);
            SelectOutfit(i,number,bag);
        }
    }
}
