using System;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Standalone asset container holding extracted single-tier meshes for one
    /// Balanced or Low model so multiple prefabs (such as 50 train formations sharing
    /// 15 car parts) share the same single-tier mesh assets without duplicating textures.
    /// </summary>
    public sealed class ModelTierMeshLibrary : ScriptableObject {
        public string sourceModel = "";
        public ModelDetailTier tier = ModelDetailTier.Low;
        public Mesh[] meshes = Array.Empty<Mesh>();
    }
}
