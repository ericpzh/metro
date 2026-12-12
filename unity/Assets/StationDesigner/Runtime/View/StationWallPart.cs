using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Marks a child object of a module view whose meshes are walls for 隐藏墙壁
    /// (a round tunnel's casing and concrete lining). The registry registers it as
    /// its own <see cref="StationPartRole.Wall"/> visibility target, and the module's
    /// own target leaves its renderers alone, so the rails, walkway and fixtures of
    /// the same track stay drawn while the bore fades or hides.
    /// </summary>
    public sealed class StationWallPart : MonoBehaviour {
        /// <summary>Markers ever created; lets the registry skip the child scan when there are none.</summary>
        public static int Created { get; private set; }

        void Awake() => Created++;
    }
}
