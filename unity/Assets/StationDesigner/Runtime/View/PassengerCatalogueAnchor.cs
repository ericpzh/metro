using System;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Scene binding for the local soft-human profile. A public build has no anchor
    /// and therefore no internal soft-human passenger asset (public builds use the
    /// procedural anime people catalogue under <c>Resources/AnimePeople/</c>); the
    /// local verifier scene carries one. When neither catalogue is present, the
    /// renderer reports <c>passenger-catalogue-missing</c>.
    ///
    /// It is its own script file because Unity only attaches a MonoBehaviour whose
    /// class name matches the file name; the lead's scene builder adds it to the local
    /// scene only (the public scene must stay unbound; see `unity/tests/passenger-profile.test.mjs`).
    /// </summary>
    [AddComponentMenu("Metro/Passenger Catalogue Anchor")]
    [DisallowMultipleComponent]
    public sealed class PassengerCatalogueAnchor : MonoBehaviour {
        public PassengerCatalogue catalogue;

        static PassengerCatalogueAnchor active;
        static PassengerCatalogue injected;
        static ModelDetailTier injectedTier = ModelDetailTier.High;
        static bool injectedFromResolver;
        static Func<ModelDetailTier, PassengerCatalogue> tierResolver;

        /// <summary>The anchor the last Awake registered, if its asset is still alive.</summary>
        public static PassengerCatalogueAnchor Active => active;

        /// <summary>True when a caller explicitly injected a soft-human catalogue via <see cref="Inject"/>.</summary>
        public static bool HasExplicitInjection => injected != null && !injectedFromResolver;

        public static void RegisterTierResolver(Func<ModelDetailTier, PassengerCatalogue> resolver) {
            tierResolver = resolver;
            if (injectedFromResolver) {
                injected = null;
                injectedFromResolver = false;
            }
        }

        public static void Inject(PassengerCatalogue catalogue) {
            injected = catalogue;
            injectedTier = ModelDetailTiers.Active;
            injectedFromResolver = false;
        }

        public static void ClearInjection() {
            injected = null;
            injectedFromResolver = false;
        }

        /// <summary>Release any dynamically resolved tier catalogue before <see cref="Resources.UnloadUnusedAssets"/>.</summary>
        public static void ReleaseLoadedTier() {
            if (injectedFromResolver) {
                injected = null;
                injectedFromResolver = false;
            }
        }

        /// <summary>The bound catalogue for the active model detail tier, or null. Never substitutes a stand-in catalogue.</summary>
        public static PassengerCatalogue Resolve() => Resolve(ModelDetailTiers.Active);

        public static PassengerCatalogue Resolve(ModelDetailTier tier) {
            if (injected != null && (!injectedFromResolver || injectedTier == tier)) return injected;
            if (tierResolver != null) {
                var resolved = tierResolver(tier);
                if (resolved != null) {
                    injected = resolved;
                    injectedTier = tier;
                    injectedFromResolver = true;
                    return resolved;
                }
            }
            if (injected != null) return injected;
            if (active != null && active.catalogue != null) return active.catalogue;
            var found = FindAnyObjectByType<PassengerCatalogueAnchor>();
            if (found != null && found.catalogue != null) {
                active = found;
                return found.catalogue;
            }
            return null;
        }

        void Awake() {
            if (catalogue != null) active = this;
        }

        void OnDestroy() {
            if (active == this) active = null;
        }
    }
}