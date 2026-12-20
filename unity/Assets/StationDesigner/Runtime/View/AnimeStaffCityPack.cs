using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Per-city staff uniform pack stored under <c>Resources/AnimePeople/Staff/&lt;city&gt;.asset</c>
    /// so only the active station city's 14 staff uniforms (7 roles × 2 adult bodies) stay resident in memory.
    /// </summary>
    public sealed class AnimeStaffCityPack : ScriptableObject {
        public string city = "guangzhou";
        public AnimeStaffUniformAsset[] uniforms = Array.Empty<AnimeStaffUniformAsset>();

        Dictionary<(AnimePersonBody, StaffRole), AnimeStaffUniformAsset> lookup;

        void OnEnable() => lookup = null;

        public void Invalidate() => lookup = null;

        public bool TryGet(AnimePersonBody body, StaffRole role, out AnimeStaffUniformAsset asset) {
            if (lookup == null) {
                lookup = new Dictionary<(AnimePersonBody, StaffRole), AnimeStaffUniformAsset>();
                if (uniforms != null) {
                    for (int i = 0; i < uniforms.Length; i++) {
                        var u = uniforms[i];
                        if (u != null) lookup[(u.body, u.role)] = u;
                    }
                }
            }
            return lookup.TryGetValue((body, role), out asset) && asset != null && asset.mesh != null;
        }
    }
}
