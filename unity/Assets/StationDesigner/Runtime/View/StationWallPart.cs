using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Marks a child object of a module view whose meshes need independent visibility
    /// rules from their parent module: a round tunnel's lower casing/lining (wall only),
    /// upper casing/lining (wall + top half hidden by 隐藏天花板 / 隐藏屋顶), and
    /// upper-wall fixtures (top half only, not faded by 隐藏墙壁).
    /// </summary>
    public sealed class StationWallPart : MonoBehaviour {
        /// <summary>True when this part counts as a wall for 隐藏墙壁 and exploded front walls.</summary>
        public bool Wall = true;
        /// <summary>True when this part is the upper half of a round tunnel hidden by 隐藏天花板 / 隐藏屋顶.</summary>
        public bool TunnelTop;
        /// <summary>Markers ever created; lets the registry skip the child scan when there are none.</summary>
        public static int Created { get; private set; }

        public static StationWallPart Attach(GameObject target, bool wall = true, bool tunnelTop = false) {
            var part = target.AddComponent<StationWallPart>();
            part.Wall = wall;
            part.TunnelTop = tunnelTop;
            Created++;
            return part;
        }

        void Awake() => Created++;
    }
}
