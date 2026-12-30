using UnityEngine;

namespace Metro.App {
    public sealed class StationModelDetailConfiguration : ScriptableObject {
        public const string ResourceName = "StationModelDetailConfiguration";
        public enum Profile { High = 0, Balanced = 1, Low = 2, Auto = 3, Ultra = 4 }

        public Profile DefaultProfile = Profile.Auto;

        public static StationModelDetailConfiguration Load() =>
            Resources.Load<StationModelDetailConfiguration>(ResourceName) ??
            CreateInstance<StationModelDetailConfiguration>();
    }
}
