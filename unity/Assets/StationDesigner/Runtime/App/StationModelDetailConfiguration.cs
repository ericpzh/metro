using UnityEngine;

namespace Metro.App {
    public sealed class StationModelDetailConfiguration : ScriptableObject {
        public const string ResourceName = "StationModelDetailConfiguration";
        public enum Profile { High, Balanced, Low }

        public Profile DefaultProfile = Profile.High;

        public static StationModelDetailConfiguration Load() =>
            Resources.Load<StationModelDetailConfiguration>(ResourceName) ??
            CreateInstance<StationModelDetailConfiguration>();
    }
}
