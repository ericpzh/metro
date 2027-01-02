using System;
using System.Collections;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// The simulation side of one install transaction. Packet C's session is adapted
    /// to this by <see cref="StationSimulationHost"/>; a different implementation can
    /// be installed without the loader knowing about it. Staging must not touch the
    /// live session; Commit swaps it in; Abort leaves the old one running.
    /// </summary>
    public interface IStationSimulationHost {
        /// <summary>
        /// Stage an install. <paramref name="editKind"/> is the classification the coordinator
        /// already made against the committed document (plan 29 §3), so staging does not walk
        /// the whole document twice; null asks the host to classify it itself.
        /// </summary>
        void StageInstall(StationDocument document, StationIndex index, bool isEdit = false,
            StationDocumentEditKind? editKind = null);
        void CommitInstall();
        void AbortInstall();
        void Tick(double realSeconds);
        void Release();
        bool Playing { get; }
        int Speed { get; }
        /// <summary>Seconds since the station's day zero, for per-frame consumers.</summary>
        double SimTimeSeconds { get; }
        /// <summary>The fixed tick the session is on (authoritative, integer seconds).</summary>
        long SimulationTick { get; }
        /// <summary>
        /// The scheduler's fractional position toward the next fixed tick, 0 … 1. The
        /// presentation layer samples the adjacent tick frames at this fraction; it is
        /// never a simulation input.
        /// </summary>
        double PresentationFraction { get; }
        /// <summary>Bumped when presented history is invalid (seek, restart, rebuild).</summary>
        long PresentationEpoch { get; }
        string ClockPayloadJson();
        /// <summary>
        /// Which simulation transports this install honours, as the `payload.simulationCapabilities`
        /// object the shell reads beside the clock (session id + the capability booleans).
        /// Empty when the host has no session to describe.
        /// </summary>
        string CapabilitiesPayloadJson();
    }

    /// <summary>Optional simulation-command support on top of <see cref="IStationSimulationHost"/>.</summary>
    public interface IStationSimulationCommands {
        bool ApplySimCommand(string type, JObject payload, out string rejectCode);
    }

    /// <summary>
    /// Optional local-delta staging support on top of <see cref="IStationSimulationHost"/> so
    /// ordinary cell/module edits stage incremental topology without scanning the full document,
    /// while custom mock <see cref="IStationSimulationHost"/> implementations remain compatible.
    /// </summary>
    public interface IStationLocalSimulationHost : IStationSimulationHost {
        void StageLocalInstall(
            StationDocument document,
            StationIndex index,
            StationReadResult committedRead,
            StationReadResult nextRead,
            StationDocumentEditKind? editKind = null);
    }

    /// <summary>
    /// A snapshot key a packet owns (camera/view/finishes/…). The host merges every
    /// contributor into each `state`/commit payload, so no packet edits the host.
    /// </summary>
    public interface IStationStateContributor {
        string Key { get; }
        JObject BuildPayload(StationDocument document, StationIndex index);
    }

    /// <summary>Baseline camera framing for a committed document, in world metres.</summary>
    public readonly struct StationCameraBounds {
        public StationCameraBounds(StationBounds bounds, Vector3 centre, float radius, float orthoSize) {
            Bounds = bounds; Centre = centre; Radius = radius; OrthoSize = orthoSize;
        }
        public StationBounds Bounds { get; }
        public Vector3 Centre { get; }
        public float Radius { get; }
        public float OrthoSize { get; }
        public bool IsEmpty => Bounds.IsEmpty;
        public override string ToString() => Bounds + " centre " + Centre + " radius " + Radius;
    }

    /// <summary>What was committed: the document, its index, the new revision and source.</summary>
    public sealed class StationCommitInfo {
        public StationDocument Document;
        public StationIndex Index;
        public int Revision;
        public string SourceId;
        public string SourceHash;
        public bool IsEdit;
        /// <summary>
        /// What this edit can change in the simulation, classified **before** the world was
        /// staged (plan 29 §3). Null on a station open.
        /// </summary>
        public StationDocumentEditKind? EditKind;
        public StationCameraBounds CameraBounds;
        public StationViewSummary View;
        public StationLocalViewCommit LocalView;
        public IReadOnlyList<StationDiagnostic> Diagnostics;
    }

    /// <summary>The typed result of one install attempt.</summary>
    public sealed class StationLoadResult {
        public bool Accepted;
        public int Revision;
        public StationRejection Rejection;
        public IReadOnlyList<StationDiagnostic> Diagnostics = Array.Empty<StationDiagnostic>();
        public StationDocument Document;
        public StationIndex Index;
        public StationCameraBounds CameraBounds;
        public StationViewSummary View;
        public static StationLoadResult Rejected(StationRejection rejection, int revision) => new StationLoadResult {
            Accepted = false, Rejection = rejection, Revision = revision,
            Diagnostics = new[] { new StationDiagnostic(rejection.Code, StationDiagnosticSeverity.Error,
                rejection.RecordType, rejection.RecordId, rejection.Reason) },
        };
        public override string ToString() => Accepted ? "accepted revision " + Revision : "rejected: " + Rejection;
    }

    /// <summary>
    /// The station install transaction: parse/repair → document/index â†’ **staged**
    /// view root + staged simulation session → commit document, scene, camera bounds
    /// and simulation together. Any failure disposes the candidate and returns one
    /// typed rejection; the previous station keeps running.
    /// </summary>
    public sealed class StationLoadCoordinator : IDisposable {
        readonly Transform parent;
        readonly List<IStationViewRenderer> renderers = new List<IStationViewRenderer>();
        StationWorldView world;
        StationDocument document;
        StationIndex index;
        /// <summary>
        /// The committed read result, envelope included, so a local edit can patch the save tree
        /// and project only the records it touched (plan 30 §3).
        /// </summary>
        StationReadResult committedRead;
        StationReadResult previousCommittedRead;
        int previousCommittedRevision;
        StationCameraBounds cameraBounds;
        IStationSimulationHost simulation;
        int revision;
        string sourceId = "";
        string sourceHash = "";
        int sourceHashRevision = -1;
        bool disposed;

        public StationLoadCoordinator(Transform parent) {
            this.parent = parent;
        }

        /// <summary>
        /// Test seam: override the record-count threshold above which <see cref="OpenYielded"/>
        /// releases the previous visual world before building/parsing a huge replacement on Wasm32
        /// (restoring it from the untouched committed document+index on rollback).
        /// </summary>
        public static int? LowMemoryReplaceRecordThresholdOverride = null;

        public event Action<StationCommitInfo> Committed;
        /// <summary>
        /// Invoked if <see cref="OpenYielded"/> released the previous visual world under low-memory
        /// replacement and then rebuilt it from the untouched committed document after a rejected load.
        /// </summary>
        public event Action<StationWorldView> WorldRestored;
        /// <summary>
        /// Invoked during <see cref="Install"/> only after the incoming candidate world and
        /// simulation have succeeded and <c>world.Activate()</c> has run, immediately before
        /// <c>previous?.Dispose()</c>. Rejected loads return earlier and never fire this hook.
        /// </summary>
        public event Action<StationWorldView> BeforePreviousDispose;

        public StationDocument Document => document;
        public StationIndex Index => index;
        /// <summary>The committed read result, including the normalized envelope tree (plan 30 §3).</summary>
        public StationReadResult CommittedRead => committedRead;
        public StationReadResult PreviousCommittedRead => previousCommittedRead;
        public int PreviousCommittedRevision => previousCommittedRevision;
        public StationWorldView World => world;
        public StationCameraBounds CameraBounds => cameraBounds;
        public int Revision => revision;
        public string SourceId => sourceId;
        public string SourceHash => EnsureSourceHash();
        public int SourceHashRevision => sourceHashRevision;
        public bool HasCurrentSourceHash => !string.IsNullOrEmpty(sourceHash) && sourceHashRevision == revision;
        public string PeekSourceHash() => HasCurrentSourceHash ? sourceHash : null;

        public string EnsureSourceHash() {
            if (HasCurrentSourceHash) return sourceHash;
            if (document == null) return "";
            sourceHash = document.EnsureContentHash() ?? "";
            sourceHashRevision = revision;
            return sourceHash;
        }
        public bool IsLoaded => document != null;
        public IStationSimulationHost Simulation => simulation;
        /// <summary>Scene assets copied into every candidate world before Build().</summary>
        public StationViewAssets Assets { get; set; } = new StationViewAssets();
        public IReadOnlyList<IStationViewRenderer> Renderers => renderers;

        public void RegisterRenderer(IStationViewRenderer renderer) {
            if (renderer == null) throw new ArgumentNullException(nameof(renderer));
            UnregisterRenderer(renderer.Role);
            renderers.Add(renderer);
        }

        public bool UnregisterRenderer(string role) {
            for (int i = renderers.Count - 1; i >= 0; i--) {
                if (string.Equals(renderers[i].Role, role, StringComparison.Ordinal)) {
                    renderers.RemoveAt(i);
                    return true;
                }
            }
            return false;
        }

        public void SetSimulationHost(IStationSimulationHost host) => simulation = host;

        public StationLoadResult Open(string json, StationSource source, string id) {
            Action<string> markLoad = StationLoadProbe.Begin(id, document != null);
            StationReadResult read;
            try {
                read = StationDocumentReader.Read(json, source, markLoad);
            } catch (StationRejectedException rejection) {
                return StationLoadResult.Rejected(rejection.Rejection, revision);
            }
            return Install(read, string.IsNullOrEmpty(id) ? read.Document.Source.Hash : id, markLoad: markLoad);
        }

        /// <summary>Install a document already parsed/indexed off the main thread by <see cref="StationDocumentReader.Read"/>.</summary>
        public StationLoadResult OpenPreRead(StationReadResult read, string id) {
            if (read == null || read.Document == null || read.Index == null) {
                return StationLoadResult.Rejected(new StationRejection("invalid-document", StationRecordKind.Document,
                    "document", id ?? "", "Pre-read station document was empty."), revision);
            }
            Action<string> markLoad = StationLoadProbe.Begin(id, document != null);
            return Install(read, string.IsNullOrEmpty(id) ? read.Document.Source.Hash : id, markLoad: markLoad);
        }

        /// <summary>A fully built station world + simulation session parked inactive for zero-wait start-screen toggling.</summary>
        public sealed class ResidentStationWorld : IDisposable {
            public string SourceId;
            public StationReadResult Read;
            public StationWorldView World;
            public StationSimulationSession Session;
            public StationCameraBounds CameraBounds;

            public bool IsValid =>
                Read != null && Read.Document != null && Read.Index != null &&
                World != null && !World.IsDisposed && World.IsBuilt;

            public void Dispose() {
                var w = World;
                World = null;
                Read = null;
                Session = null;
                if (w != null && !w.IsDisposed) w.Dispose();
            }
        }

        public StationWorldView CreateStagedWorld(string id, string fallbackName) =>
            new StationWorldView(parent, "Station " + (string.IsNullOrEmpty(id) ? fallbackName : id), renderers, Assets);

        public StationCameraBounds ComputeBounds(StationIndex stationIndex) => ComputeCameraBounds(stationIndex);

        /// <summary>
        /// Instantly swap to a pre-built <see cref="ResidentStationWorld"/> in a single frame.
        /// When <paramref name="parkOutgoing"/> is true, the outgoing world and its simulation
        /// session are deactivated and returned in <paramref name="parkedOutgoing"/> instead of
        /// being disposed, so toggling back is also zero-wait.
        /// </summary>
        public StationLoadResult SwapToResident(
            ResidentStationWorld incoming,
            bool parkOutgoing,
            out ResidentStationWorld parkedOutgoing) {
            parkedOutgoing = null;
            if (disposed) {
                return StationLoadResult.Rejected(new StationRejection("disposed", StationRecordKind.Document,
                    "station", "", "Station load coordinator is disposed."), revision);
            }
            if (incoming == null || !incoming.IsValid) {
                return StationLoadResult.Rejected(new StationRejection("invalid-resident", StationRecordKind.Document,
                    "station", incoming?.SourceId ?? "", "Resident station world was empty or disposed."), revision);
            }

            StationWorldView previousToDispose = null;
            if (parkOutgoing && world != null && !world.IsDisposed && committedRead != null) {
                world.Deactivate();
                var outgoingSession = (simulation as StationSimulationHost)?.DetachSessionForParking();
                parkedOutgoing = new ResidentStationWorld {
                    SourceId = sourceId,
                    Read = committedRead,
                    World = world,
                    Session = outgoingSession,
                    CameraBounds = cameraBounds,
                };
            } else {
                previousToDispose = world;
            }

            var read = incoming.Read;
            var candidate = incoming.World;
            var prebuiltSession = incoming.Session;
            string resolvedId = !string.IsNullOrEmpty(incoming.SourceId) ? incoming.SourceId : read.Document.Source.Hash;

            if (simulation != null) {
                if (prebuiltSession != null && simulation is StationSimulationHost concreteSim) {
                    concreteSim.StagePrebuiltSession(read.Document, prebuiltSession);
                } else {
                    simulation.StageInstall(read.Document, read.Index, isEdit: false, editKind: null);
                }
                simulation.CommitInstall();
            }

            previousCommittedRead = null;
            previousCommittedRevision = revision;
            var nextRevision = revision + 1;
            world = candidate;
            world.Activate();
            if (previousToDispose != null) {
                BeforePreviousDispose?.Invoke(previousToDispose);
                previousToDispose.Dispose();
                previousToDispose = null;
            }

            document = read.Document;
            index = read.Index;
            committedRead = read;
            revision = nextRevision;
            string materializedHash = read.Document.PeekMaterializedHash();
            sourceId = !string.IsNullOrEmpty(resolvedId) ? resolvedId : (!string.IsNullOrEmpty(materializedHash) ? materializedHash : sourceId);
            if (!string.IsNullOrEmpty(materializedHash)) {
                sourceHash = materializedHash;
                sourceHashRevision = revision;
            } else {
                sourceHash = "";
            }
            cameraBounds = incoming.CameraBounds.IsEmpty ? ComputeCameraBounds(read.Index) : incoming.CameraBounds;

            // Ownership of World/Read/Session moved to the coordinator.
            incoming.World = null;
            incoming.Read = null;
            incoming.Session = null;

            var info = new StationCommitInfo {
                Document = document, Index = index, Revision = revision, SourceId = sourceId,
                SourceHash = PeekSourceHash() ?? "", IsEdit = false, EditKind = null,
                CameraBounds = cameraBounds, LocalView = null,
                View = world.Summary(), Diagnostics = Merge(read.Diagnostics, world.Unresolved),
            };
            if (Application.isPlaying) {
                Debug.Log($"[Station] Swapped resident '{sourceId}' (rev={revision}, cells={document.Cells.Count}, modules={document.Modules.Count}, parkedOutgoing={(parkedOutgoing != null ? parkedOutgoing.SourceId : "none")})");
            }
            Committed?.Invoke(info);
            return new StationLoadResult {
                Accepted = true, Revision = revision, Document = document, Index = index,
                CameraBounds = cameraBounds, View = info.View, Diagnostics = info.Diagnostics,
            };
        }

        /// <summary>
        /// Frame-yielded install of a pre-read document and optional pre-built simulation session
        /// so desktop startup keeps pumping the loading screen animation while heavy renderers build.
        /// </summary>
        public IEnumerator OpenPreReadYielded(
            StationReadResult read,
            StationSimulationSession prebuiltSession,
            string id,
            Action<StationLoadResult> onComplete) {
            if (disposed) {
                onComplete?.Invoke(StationLoadResult.Rejected(new StationRejection("disposed", StationRecordKind.Document,
                    "station", "", "Station load coordinator is disposed."), revision));
                yield break;
            }
            if (read == null || read.Document == null || read.Index == null) {
                onComplete?.Invoke(StationLoadResult.Rejected(new StationRejection("invalid-document", StationRecordKind.Document,
                    "document", id ?? "", "Pre-read station document was empty."), revision));
                yield break;
            }

            Action<string> markLoad = StationLoadProbe.Begin(id, document != null);
            string resolvedId = string.IsNullOrEmpty(id) ? read.Document.Source.Hash : id;
            var candidate = new StationWorldView(parent, "Station " + (string.IsNullOrEmpty(resolvedId) ? read.Document.Name : resolvedId), renderers, Assets);
            Exception buildError = null;
            var buildEnum = candidate.BuildYielded(read.Document, read.Index, markLoad, err => buildError = err);
            while (buildEnum.MoveNext()) {
                yield return buildEnum.Current;
                if (disposed) {
                    candidate.Dispose();
                    yield break;
                }
            }
            if (buildError != null) {
                Debug.LogError($"[Station] Render build failed for '{resolvedId}': {buildError}");
                candidate.Dispose();
                var buildRejection = buildError is StationViewBuildException viewErr
                    ? new StationRejection("render-failed", StationRecordKind.Document, "renderer", viewErr.Role, viewErr.Message)
                    : new StationRejection("render-failed", StationRecordKind.Document, "renderer", "", buildError.Message);
                onComplete?.Invoke(StationLoadResult.Rejected(buildRejection, revision));
                yield break;
            }

            IStationSimulationHost stageTarget = simulation;
            StationRejection simRejection = null;
            try {
                if (stageTarget != null) {
                    markLoad?.Invoke("simulation.stage.begin");
                    if (prebuiltSession != null && stageTarget is StationSimulationHost concreteSim) {
                        concreteSim.StagePrebuiltSession(read.Document, prebuiltSession);
                    } else {
                        stageTarget.StageInstall(read.Document, read.Index, isEdit: false, editKind: null);
                    }
                    markLoad?.Invoke("simulation.stage.end");
                    stageTarget.CommitInstall();
                }
            } catch (Exception error) {
                Debug.LogError($"[Station] Simulation stage failed for '{resolvedId}': {error}");
                Abort(candidate, stageTarget);
                simRejection = new StationRejection("simulation-failed", StationRecordKind.Document, "simulation", "", error.Message);
            }
            if (simRejection != null) {
                onComplete?.Invoke(StationLoadResult.Rejected(simRejection, revision));
                yield break;
            }
            yield return null;
            if (disposed) {
                candidate.Dispose();
                yield break;
            }

            var previous = world;
            previousCommittedRead = null;
            previousCommittedRevision = revision;
            var nextRevision = revision + 1;
            world = candidate;
            markLoad?.Invoke("activate.begin");
            world.Activate();
            markLoad?.Invoke("activate.end");
            if (previous != null) {
                BeforePreviousDispose?.Invoke(previous);
                previous.Dispose();
                previous = null;
                markLoad?.Invoke("previous.dispose-requested");
            }

            document = read.Document;
            index = read.Index;
            committedRead = read;
            revision = nextRevision;
            string materializedHash = read.Document.PeekMaterializedHash();
            sourceId = !string.IsNullOrEmpty(resolvedId) ? resolvedId : (!string.IsNullOrEmpty(materializedHash) ? materializedHash : sourceId);
            if (!string.IsNullOrEmpty(materializedHash)) {
                sourceHash = materializedHash;
                sourceHashRevision = revision;
            } else {
                sourceHash = "";
            }
            cameraBounds = ComputeCameraBounds(read.Index);

            var info = new StationCommitInfo {
                Document = document, Index = index, Revision = revision, SourceId = sourceId,
                SourceHash = PeekSourceHash() ?? "", IsEdit = false, EditKind = null,
                CameraBounds = cameraBounds, LocalView = null,
                View = world.Summary(), Diagnostics = Merge(read.Diagnostics, world.Unresolved),
            };
            if (Application.isPlaying) {
                Debug.Log($"[Station] Opened '{sourceId}' (rev={revision}, cells={document.Cells.Count}, modules={document.Modules.Count})");
            }
            Committed?.Invoke(info);
            markLoad?.Invoke("committed revision=" + revision);
            var result = new StationLoadResult {
                Accepted = true, Revision = revision, Document = document, Index = index,
                CameraBounds = cameraBounds, View = info.View, Diagnostics = info.Diagnostics,
            };
            onComplete?.Invoke(result);
        }

        static int LowMemoryReplaceThreshold() {
            if (LowMemoryReplaceRecordThresholdOverride.HasValue) return LowMemoryReplaceRecordThresholdOverride.Value;
            return int.MaxValue;
        }

        bool IsLargeStation(StationDocument doc) {
            if (doc == null) return false;
            int threshold = LowMemoryReplaceThreshold();
            return threshold <= 0 || (doc.CellCount + doc.ModuleCount) >= threshold;
        }

        void RestoreReleasedWorld() {
            if (disposed || world != null || document == null || index == null) return;
            var restored = new StationWorldView(parent, "Station " + (string.IsNullOrEmpty(sourceId) ? document.Name : sourceId), renderers, Assets);
            restored.Build(document, index);
            restored.Activate();
            world = restored;
            WorldRestored?.Invoke(world);
        }

        /// <summary>
        /// Unload the active model-detail tier's visual world and cached tier prefabs,
        /// run <see cref="Resources.UnloadUnusedAssets"/>, commit <paramref name="targetTier"/>,
        /// and rebuild the visual world on the existing committed document and live simulation.
        /// </summary>
        public IEnumerator ReloadWorldForModelDetailYielded(
            ModelDetailTier targetTier,
            Action onTierCommitted,
            Action<Exception> onComplete) {
            if (disposed) {
                onComplete?.Invoke(new ObjectDisposedException(nameof(StationLoadCoordinator)));
                yield break;
            }
            yield return null;
            if (disposed) yield break;

            if (world != null) {
                BeforePreviousDispose?.Invoke(world);
                world.Dispose();
                world = null;
            }
            Assets?.Catalogue?.ReleaseLoadedPrefabs();
            Assets?.TrainCatalogue?.ReleaseLoadedPrefabs();
            StationLawnGrass.ClearCache();

            yield return null;
            if (disposed) yield break;
            var unloadOp = Resources.UnloadUnusedAssets();
            while (unloadOp != null && !unloadOp.isDone) {
                yield return null;
                if (disposed) yield break;
            }
            yield return null;
            if (disposed) yield break;

            ModelDetailTiers.Active = targetTier;
            onTierCommitted?.Invoke();

            if (document == null || index == null) {
                onComplete?.Invoke(null);
                yield break;
            }

            Action<string> markLoad = StationLoadProbe.Begin("model-detail:" + ModelDetailTiers.ProfileName(targetTier), true);
            var candidate = new StationWorldView(parent, "Station " + (string.IsNullOrEmpty(sourceId) ? document.Name : sourceId), renderers, Assets);
            Exception buildError = null;
            var buildEnum = candidate.BuildYielded(document, index, markLoad, err => buildError = err);
            while (buildEnum.MoveNext()) {
                yield return buildEnum.Current;
                if (disposed) {
                    candidate.Dispose();
                    yield break;
                }
            }
            if (buildError != null) {
                Debug.LogError($"[Station] Model-detail reload build failed for '{sourceId}': {buildError}");
                candidate.Dispose();
                onComplete?.Invoke(buildError);
                yield break;
            }
            world = candidate;
            world.Activate();
            WorldRestored?.Invoke(world);
            onComplete?.Invoke(null);
        }

        /// <summary>
        /// Frame-yielded station open: yields frames between teardown, parse/repair,
        /// inactive world build, and commit so GC can sweep transient staging buffers
        /// on an empty stack while preserving atomic candidate install and rollback.
        /// </summary>
        public IEnumerator OpenYielded(string json, StationSource source, string id, Action<StationLoadResult> onComplete) {
            if (disposed) {
                onComplete?.Invoke(StationLoadResult.Rejected(new StationRejection("disposed", StationRecordKind.Document,
                    "station", "", "Station load coordinator is disposed."), revision));
                yield break;
            }
            if (document != null) {
                yield return null;
            }

            Action<string> markLoad = StationLoadProbe.Begin(id, document != null);
            bool releasedPreviousVisual = false;
            // On 32-bit Wasm (4 GiB hard ceiling), loading a huge station (e.g. Tianhe Park, 16 MiB
            // JSON / ~152k cells) or replacing one cannot fit two full visual worlds simultaneously.
            // Release only the visual world first while keeping the committed document+index intact
            // so any parse/render/sim refusal restores cleanly via RestoreReleasedWorld().
            if (world != null && (IsLargeStation(document) || (json != null && json.Length >= 4_000_000))) {
                markLoad?.Invoke("yield.release-previous-before-read");
                BeforePreviousDispose?.Invoke(world);
                world.Dispose();
                world = null;
                Assets?.Catalogue?.ReleaseLoadedPrefabs();
                Assets?.TrainCatalogue?.ReleaseDeferredPrefabs();
                StationLawnGrass.ClearCache();
                releasedPreviousVisual = true;
                yield return null;
                if (disposed) yield break;
                markLoad?.Invoke("yield.release-previous-before-read.resumed");
            }

            StationReadResult read = null;
            StationRejection readRejection = null;
            try {
                read = StationDocumentReader.Read(json, source, markLoad);
            } catch (StationRejectedException rejection) {
                readRejection = rejection.Rejection;
            }
            json = null;
            if (readRejection != null) {
                if (releasedPreviousVisual) RestoreReleasedWorld();
                onComplete?.Invoke(StationLoadResult.Rejected(readRejection, revision));
                yield break;
            }
            markLoad?.Invoke("yield.after-read");
            yield return null;
            if (disposed) yield break;
            markLoad?.Invoke("yield.after-read.resumed");

            if (!releasedPreviousVisual && world != null && (IsLargeStation(document) || IsLargeStation(read.Document))) {
                markLoad?.Invoke("yield.release-previous-before-build");
                BeforePreviousDispose?.Invoke(world);
                world.Dispose();
                world = null;
                Assets?.Catalogue?.ReleaseLoadedPrefabs();
                Assets?.TrainCatalogue?.ReleaseDeferredPrefabs();
                StationLawnGrass.ClearCache();
                releasedPreviousVisual = true;
                yield return null;
                if (disposed) yield break;
                markLoad?.Invoke("yield.release-previous-before-build.resumed");
            }

            string resolvedId = string.IsNullOrEmpty(id) ? read.Document.Source.Hash : id;
            var candidate = new StationWorldView(parent, "Station " + (string.IsNullOrEmpty(resolvedId) ? read.Document.Name : resolvedId), renderers, Assets);
            StationRejection buildRejection = null;
            try {
                candidate.Build(read.Document, read.Index, markLoad);
            } catch (StationViewBuildException error) {
                Debug.LogError($"[Station] Render build failed for '{resolvedId}' ({error.Role}): {error}");
                candidate.Dispose();
                buildRejection = new StationRejection("render-failed", StationRecordKind.Document, "renderer", error.Role, error.Message);
            } catch (Exception error) {
                Debug.LogError($"[Station] Render build failed for '{resolvedId}': {error}");
                candidate.Dispose();
                buildRejection = new StationRejection("render-failed", StationRecordKind.Document, "renderer", "", error.Message);
            }
            if (buildRejection != null) {
                read = null;
                candidate = null;
                if (releasedPreviousVisual) RestoreReleasedWorld();
                onComplete?.Invoke(StationLoadResult.Rejected(buildRejection, revision));
                yield break;
            }
            markLoad?.Invoke("yield.after-build");
            yield return null;
            if (disposed) {
                candidate.Dispose();
                yield break;
            }
            markLoad?.Invoke("yield.after-build.resumed");

            IStationSimulationHost stageTarget = simulation;
            StationRejection simRejection = null;
            try {
                if (stageTarget != null) {
                    markLoad?.Invoke("simulation.stage.begin");
                    stageTarget.StageInstall(read.Document, read.Index, isEdit: false, editKind: null);
                    markLoad?.Invoke("simulation.stage.end");
                    stageTarget.CommitInstall();
                }
            } catch (Exception error) {
                Debug.LogError($"[Station] Simulation stage failed for '{resolvedId}': {error}");
                Abort(candidate, stageTarget);
                simRejection = new StationRejection("simulation-failed", StationRecordKind.Document, "simulation", "", error.Message);
            }
            if (simRejection != null) {
                read = null;
                candidate = null;
                if (releasedPreviousVisual) RestoreReleasedWorld();
                onComplete?.Invoke(StationLoadResult.Rejected(simRejection, revision));
                yield break;
            }

            var previous = world;
            previousCommittedRead = null;
            previousCommittedRevision = revision;
            var nextRevision = revision + 1;
            world = candidate;
            markLoad?.Invoke("activate.begin");
            world.Activate();
            markLoad?.Invoke("activate.end");
            if (previous != null) {
                BeforePreviousDispose?.Invoke(previous);
                previous.Dispose();
                previous = null;
                markLoad?.Invoke("previous.dispose-requested");
            }

            document = read.Document;
            index = read.Index;
            committedRead = read;
            revision = nextRevision;
            string materializedHash = read.Document.PeekMaterializedHash();
            sourceId = !string.IsNullOrEmpty(resolvedId) ? resolvedId : (!string.IsNullOrEmpty(materializedHash) ? materializedHash : sourceId);
            if (!string.IsNullOrEmpty(materializedHash)) {
                sourceHash = materializedHash;
                sourceHashRevision = revision;
            } else {
                sourceHash = "";
            }
            cameraBounds = ComputeCameraBounds(read.Index);

            var info = new StationCommitInfo {
                Document = document, Index = index, Revision = revision, SourceId = sourceId,
                SourceHash = PeekSourceHash() ?? "", IsEdit = false, EditKind = null,
                CameraBounds = cameraBounds, LocalView = null,
                View = world.Summary(), Diagnostics = Merge(read.Diagnostics, world.Unresolved),
            };
            if (Application.isPlaying) {
                Debug.Log($"[Station] Opened '{sourceId}' (rev={revision}, cells={document.Cells.Count}, modules={document.Modules.Count})");
            }
            Committed?.Invoke(info);
            if (markLoad != null) markLoad("committed revision=" + revision);
            var result = new StationLoadResult {
                Accepted = true, Revision = revision, Document = document, Index = index,
                CameraBounds = cameraBounds, View = info.View, Diagnostics = info.Diagnostics,
            };
            read = null;
            candidate = null;
            info = null;
            markLoad?.Invoke("yield.before-reply");
            // Yield one frame first so deferred Destroy(previous.Root) and OnDestroy() hooks run,
            // then sweep managed garbage on the next frame before streaming the commit reply.
            yield return null;
            if (disposed) yield break;
            markLoad?.Invoke("yield.before-reply.resumed");
            onComplete?.Invoke(result);
        }

        public StationLoadResult OpenFile(string path, string id) {
            StationReadResult read;
            try {
                read = StationDocumentReader.ReadFile(path);
            } catch (StationRejectedException rejection) {
                return StationLoadResult.Rejected(rejection.Rejection, revision);
            }
            return Install(read, string.IsNullOrEmpty(id) ? path : id);
        }

        /// <summary>
        /// A New station goes through the same file boundary as an opened one: the
        /// empty v1 envelope is read, repaired and indexed by the same reader.
        /// </summary>
        public StationLoadResult New(string name, string city, long seed) {
            var envelope = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = string.IsNullOrEmpty(name) ? "未命名车站" : name,
                ["nameEn"] = "",
                ["city"] = string.IsNullOrEmpty(city) ? "guangzhou" : city,
                ["seed"] = seed,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = new JArray(), ["modules"] = new JArray(), ["lines"] = new JArray() },
            };
            return Open(envelope.ToString(Newtonsoft.Json.Formatting.None), StationSource.None, "new");
        }

        StationLoadResult Install(StationReadResult read, string id, bool isEdit = false, Action<string> markLoad = null) {
            if (disposed) throw new ObjectDisposedException(nameof(StationLoadCoordinator));
            // Classify the edit **before** any world work starts (plan 29 §3): the answer is
            // what a retained-dirty-chunk install and a skipped simulation projection read, and
            // the simulation host must not recompute it after the view staged the whole station.
            // An unclassifiable edit fails closed to Structural, the conservative rebuild.
            StationDocumentEditKind? editKind = null;
            if (isEdit && document != null) {
                try { editKind = ReferenceEquals(read.LocalParent, committedRead) && read.LocalDelta != null
                    ? StationEditClassifier.ClassifyLocal(committedRead, read)
                    : StationEditClassifier.Classify(document, read.Document); }
                catch (Exception) { editKind = StationDocumentEditKind.Structural; }
            }
            StationWorldView.LocalWorldStage localView = null;
            try {
                if (isEdit && world != null && ReferenceEquals(read.LocalParent, committedRead) && read.LocalDelta != null)
                    localView = world.StageLocalWorld(read.Document, read.Index, read.LocalDelta);
            } catch (StationViewBuildException error) {
                return StationLoadResult.Rejected(new StationRejection("render-failed", StationRecordKind.Document,
                    "renderer", error.Role, error.Message), revision);
            } catch (Exception error) {
                return StationLoadResult.Rejected(new StationRejection("render-failed", StationRecordKind.Document,
                    "renderer", "local-world", error.Message), revision);
            }
            bool isLocalChild = isEdit && document != null &&
                                ReferenceEquals(read.LocalParent, committedRead) &&
                                read.LocalDelta != null;
            bool retained = localView != null;
            var candidate = retained ? world : new StationWorldView(parent, "Station " + (string.IsNullOrEmpty(id) ? read.Document.Name : id), renderers, Assets);
            IStationSimulationHost stageTarget = simulation;
            try {
                if (!retained) candidate.Build(read.Document, read.Index, markLoad);
                if (stageTarget != null) {
                    markLoad?.Invoke("simulation.stage.begin");
                    if (isLocalChild && stageTarget is IStationLocalSimulationHost localSim) {
                        localSim.StageLocalInstall(read.Document, read.Index, committedRead, read, editKind);
                    } else {
                        stageTarget.StageInstall(read.Document, read.Index, isEdit && document != null, editKind);
                    }
                    markLoad?.Invoke("simulation.stage.end");
                }
            } catch (StationViewBuildException error) {
                AbortLocal(candidate, stageTarget, localView);
                return StationLoadResult.Rejected(new StationRejection("render-failed", StationRecordKind.Document,
                    "renderer", error.Role, error.Message), revision);
            } catch (Exception error) {
                AbortLocal(candidate, stageTarget, localView);
                return StationLoadResult.Rejected(new StationRejection("simulation-failed", StationRecordKind.Document,
                    "simulation", "", error.Message), revision);
            }

            try {
                if (stageTarget != null) stageTarget.CommitInstall();
            } catch (Exception error) {
                AbortLocal(candidate, stageTarget, localView);
                return StationLoadResult.Rejected(new StationRejection("simulation-failed", StationRecordKind.Document,
                    "simulation", "", error.Message), revision);
            }

            var previous = world;
            previousCommittedRead = isEdit ? committedRead : null;
            previousCommittedRevision = revision;
            var nextRevision = revision + 1;
            world = candidate;
            StationLocalViewCommit localCommit = null;
            if (retained) {
                localCommit = world.CommitLocalWorld(localView);
                StationScenePicker.ApplyLocalCommit(world, localCommit, read.LocalDelta);
            } else {
                markLoad?.Invoke("activate.begin");
                world.Activate();
                markLoad?.Invoke("activate.end");
                BeforePreviousDispose?.Invoke(previous);
                previous?.Dispose();
                markLoad?.Invoke("previous.dispose-requested");
            }
            document = read.Document;
            index = read.Index;
            committedRead = read;
            revision = nextRevision;
            string materializedHash = read.Document.PeekMaterializedHash();
            sourceId = !string.IsNullOrEmpty(id) ? id : (!string.IsNullOrEmpty(materializedHash) ? materializedHash : sourceId);
            if (!string.IsNullOrEmpty(materializedHash)) {
                sourceHash = materializedHash;
                sourceHashRevision = revision;
            } else {
                sourceHash = "";
            }
            cameraBounds = ComputeCameraBounds(read.Index);

            var info = new StationCommitInfo {
                Document = document, Index = index, Revision = revision, SourceId = sourceId,
                SourceHash = PeekSourceHash() ?? "", IsEdit = isEdit && previous != null, EditKind = editKind,
                CameraBounds = cameraBounds, LocalView = localCommit,
                View = world.Summary(), Diagnostics = Merge(read.Diagnostics, world.Unresolved),
            };
            if (Application.isPlaying && !isEdit) {
                Debug.Log($"[Station] Installed '{sourceId}' (rev={revision}, cells={document.Cells.Count}, modules={document.Modules.Count})");
            }
            Committed?.Invoke(info);
            if (markLoad != null) markLoad("committed revision=" + revision);
            return new StationLoadResult {
                Accepted = true, Revision = revision, Document = document, Index = index,
                CameraBounds = cameraBounds, View = info.View, Diagnostics = info.Diagnostics,
            };
        }

        static void AbortLocal(StationWorldView candidate, IStationSimulationHost simulation, StationWorldView.LocalWorldStage local) {
            if (local == null) { Abort(candidate, simulation); return; }
            try { simulation?.AbortInstall(); } catch (Exception) { }
            local.Dispose();
        }

        static void Abort(StationWorldView candidate, IStationSimulationHost stageTarget) {
            try { stageTarget?.AbortInstall(); } catch (Exception) { /* abort must not mask the original refusal */ }
            candidate.Dispose();
        }

        static IReadOnlyList<StationDiagnostic> Merge(IReadOnlyList<StationDiagnostic> read, IReadOnlyList<StationDiagnostic> view) {
            var all = new List<StationDiagnostic>();
            if (read != null) all.AddRange(read);
            if (view != null) all.AddRange(view);
            return all;
        }

        /// <summary>
        /// The world-space box the committed content occupies, with a baseline
        /// orthographic framing. Packet D's camera controller takes these bounds over;
        /// the numbers are derived from the document, never an authored layout.
        /// </summary>
        public static StationCameraBounds ComputeCameraBounds(StationIndex index) {
            var bounds = index?.Bounds ?? new StationBounds(0, 0, 0, -1, -1, -1);
            if (bounds.IsEmpty) return new StationCameraBounds(bounds, Vector3.zero, 0f, 10f);
            double centreX = bounds.MinX + bounds.Width / 2.0;
            double centreY = bounds.MinY + bounds.Depth / 2.0;
            double centreZ = bounds.MinZ + bounds.Height / 2.0;
            var centre = StationCoordinates.Point(new Vector3((float)centreX, (float)centreY, (float)centreZ));
            float radius = new Vector3(bounds.Width, bounds.Depth, bounds.Height).magnitude * 0.5f;
            float ortho = Mathf.Max(12f, Mathf.Max(bounds.Width, bounds.Depth) * 0.62f);
            return new StationCameraBounds(bounds, centre, radius, ortho);
        }

        public string Save(DateTimeOffset savedAt, int? activeLevel = null) {
            if (document == null) return "";
            return StationDocumentReader.Write(document, savedAt, activeLevel);
        }

        public string Save(DateTimeOffset savedAt, int? activeLevel, int? buildAxis) {
            if (document == null) return "";
            return StationDocumentReader.Write(document, savedAt, activeLevel, buildAxis);
        }

        public string Save() => Save(DateTimeOffset.UtcNow, null);

        /// <summary>
        /// Install a document produced by an edit verb. The caller has already passed
        /// the revision check; this runs the same parse → index → staged world/session
        /// → commit transaction as an open, so an edit cannot half-commit either.
        /// </summary>
        public StationLoadResult InstallEditedDocument(string json, string sourceId) {
            StationReadResult read;
            try {
                read = StationDocumentReader.Read(json, new StationSource(sourceId ?? "", ""));
            } catch (StationRejectedException rejection) {
                return StationLoadResult.Rejected(rejection.Rejection, revision);
            }
            string id = string.IsNullOrEmpty(sourceId) ? read.Document.Source.Hash : sourceId;
            return Install(read, id, isEdit: true);
        }

        /// <summary>
        /// Install the read result a **local** edit built from the committed document and index
        /// (plan 30 §3): the same install transaction, the same one revision and the same
        /// staged world/simulation, without re-reading the whole envelope. Callers reach this
        /// through <see cref="TryInstallLocalCellEdit"/> / <see cref="TryInstallLocalModuleEdit"/>,
        /// which refuse anything outside the local whitelist.
        /// </summary>
        public StationLoadResult InstallLocalEdit(StationReadResult read, string sourceId) {
            if (read?.Document == null || read.Index == null)
                return StationLoadResult.Rejected(new StationRejection("no-document", StationRecordKind.Document, "", "",
                    "The local edit produced no document."), revision);
            string id = string.IsNullOrEmpty(sourceId) ? read.Document.Source.Hash : sourceId;
            return Install(read, id, isEdit: true);
        }

        /// <summary>
        /// Try the local path for one cell patch. Returns null when the patch is outside the
        /// local whitelist (or the committed document does not match it); the caller then runs
        /// the full envelope path, whose answer is identical. <paramref name="code"/> carries the
        /// refusal code for diagnostics.
        /// </summary>
        public StationLoadResult TryInstallLocalCellEdit(StationCellPatch patch, string sourceId, out string code) {
            code = null;
            if (disposed || document == null || committedRead == null) { code = "no-document"; return null; }
            var read = StationLocalEdit.TryApplyCells(committedRead, patch, sourceId, out code);
            if (read == null) return null;
            return InstallLocalEdit(read, sourceId);
        }

        /// <summary>Try the local path for one module add/replace/remove; null means fall back.</summary>
        public StationLoadResult TryInstallLocalModuleEdit(StationModuleEditMode mode, StationEditDraft draft,
            string removeId, string sourceId, out string code) {
            code = null;
            if (disposed || document == null || committedRead == null) { code = "no-document"; return null; }
            var read = StationLocalEdit.TryApplyModule(committedRead, mode, draft, removeId, sourceId, out code);
            if (read == null) return null;
            return InstallLocalEdit(read, sourceId);
        }

        /// <summary>Try the local path for patching one exit module's demand/open/name settings.</summary>
        public StationLoadResult TryInstallLocalExitSettings(string moduleId, bool hasName, string name,
            bool hasInRate, double inRate, bool hasOpen, bool open, string sourceId, out string code) {
            code = null;
            if (disposed || document == null || committedRead == null) { code = "no-document"; return null; }
            var read = StationLocalEdit.TryApplyExitSettings(committedRead, moduleId, hasName, name, hasInRate, inRate,
                hasOpen, open, sourceId, out code);
            if (read == null) return null;
            return InstallLocalEdit(read, sourceId);
        }

        /// <summary>Try the local path for replacing the station's authored road set incrementally.</summary>
        public StationLoadResult TryInstallLocalRoadSet(IReadOnlyList<StationRoadRecord> nextRoads, string sourceId, out string code) {
            code = null;
            if (disposed || document == null || committedRead == null) { code = "no-document"; return null; }
            var read = StationLocalEdit.TryApplyRoadSet(committedRead, nextRoads, sourceId, out code);
            if (read == null) return null;
            return InstallLocalEdit(read, sourceId);
        }

        public void Tick(double realSeconds) => simulation?.Tick(realSeconds);

        public void Dispose() {
            if (disposed) return;
            disposed = true;
            try { simulation?.Release(); } catch (Exception) { }
            world?.Dispose();
            world = null;
            document = null;
            index = null;
            committedRead = null;
        }
    }

    /// <summary>
    /// Packet A's adapter onto C's <see cref="StationSimulationSession"/>. It builds
    /// the session's flat projection from the typed document; the session itself
    /// never sees JSON, Prefabs or the scene.
    /// </summary>
    /// <summary>
    /// Immutable snapshot of live station statistics and history watermark published inside
    /// <see cref="StationPublishedSimFrame"/> so main-thread state contributors never lock
    /// the simulation worker.
    /// </summary>
    public sealed class StationPublishedStatistics {
        public readonly string RunId;
        public readonly StationStatisticsSnapshot Metrics;
        public readonly int HistoryCount;
        public readonly double HistoryStart;
        public readonly int HistoryStep;

        public StationPublishedStatistics(
            string runId,
            in StationStatisticsSnapshot metrics,
            int historyCount,
            double historyStart,
            int historyStep) {
            RunId = runId ?? "";
            Metrics = metrics;
            HistoryCount = historyCount;
            HistoryStart = historyStart;
            HistoryStep = historyStep;
        }
    }

    /// <summary>
    /// Coherent, immutable simulation frame published by <see cref="StationSimulationHost"/>
    /// so main-thread presentation sinks, audio, bridge state, and benchmarks never read
    /// mutable simulation state while the desktop worker thread is stepping.
    /// </summary>
    public sealed class StationPublishedSimFrame {
        public long Generation;
        public long Tick;
        public long Epoch;
        public long SessionRevision;
        public bool Playing;
        public int Speed;
        public double SimTimeSeconds;
        public double PresentationFraction;
        public StationMotionFrame Motion;
        public int WalkNodeCount;
        public bool HasServices;
        public int PublishedPassengerLimit;
        public int QueuedTotal;
        public int GateQueueTotal;
        public int BoardedOnboard;
        public int Spawned;
        public int Boarded;
        public int Alighted;
        public int Exited;
        public int Stuck;
        public StationPublishedStatistics Statistics;
        public string ClockPayloadJson;
        public string CapabilitiesPayloadJson;
    }

    public sealed class StationSimulationHost : IStationLocalSimulationHost, IStationSimulationCommands {
        public static Action<StationDocument> SimStageFailureInjector { get; set; }

        /// <summary>
        /// Optional override for desktop background worker mode. When null, Windows standalone
        /// players enable the worker unless <c>-metroSimSync</c> is passed on the command line;
        /// Editor tests stay synchronous by default.
        /// </summary>
        public static bool? WorkerModeOverride { get; set; }

        static bool? cliSyncFlag;
        static bool ShouldUseWorker() {
            if (WorkerModeOverride.HasValue) return WorkerModeOverride.Value;
            if (!Application.isPlaying || Application.isEditor) return false;
            if (!cliSyncFlag.HasValue) {
                bool sync = false;
                try {
                    var args = Environment.GetCommandLineArgs();
                    for (int i = 0; i < args.Length; i++) {
                        if (string.Equals(args[i], "-metroSimSync", StringComparison.OrdinalIgnoreCase)) {
                            sync = true;
                            break;
                        }
                    }
                } catch { /* ignore */ }
                cliSyncFlag = sync;
            }
            return !cliSyncFlag.Value;
        }

        readonly object sessionLock = new object();
        readonly object pendingLock = new object();
        StationSimulationSession pendingSession;
        StagedStationDocumentEdit pendingEdit;
        StationDocument pendingDocument;
        bool pendingIsEdit;
        StationSimulationSession session;
        StationDocument committedDocument;
        long generation;
        StationPublishedSimFrame publishedFrame;
        StationSimulationSession lastPublishedStatsSession;
        long lastPublishedStatsSessionRevision = long.MinValue;
        StationPublishedStatistics lastPublishedStats;
        double pendingDeltaSeconds;
        double subTickProgress;
        long lastSubTickSeen = long.MinValue;
        StationPublishedSimFrame presentationFrame;
        volatile bool stagingHold;
        volatile bool workerStop;
        System.Threading.Thread workerThread;
        System.Threading.AutoResetEvent wakeEvent;

        public long WorkerTicksCompleted { get; private set; }
        public bool IsWorkerActive => workerThread != null;

        public StationSimulationSession Session => session;

        /// <summary>
        /// Latest coherent published simulation frame. Lock-free on the main thread when the
        /// desktop worker is active; on the synchronous path returns the cached frame for the
        /// current tick.
        /// </summary>
        public StationPublishedSimFrame PublishedFrame {
            get {
                var current = System.Threading.Volatile.Read(ref publishedFrame);
                if (current != null) return current;
                if (session == null) return null;
                lock (sessionLock) {
                    if (session == null) return null;
                    return PublishFrameLocked();
                }
            }
        }

        /// <summary>
        /// The <see cref="StationPublishedSimFrame"/> latched for the active main-thread
        /// presentation pass, or <see cref="PublishedFrame"/> when read outside one.
        /// Frame sinks read this property so every sink observes the exact tick that
        /// <see cref="StationFrameClock.Fraction"/> was computed against, even if the
        /// background simulation worker publishes a newer tick mid-frame.
        /// </summary>
        public StationPublishedSimFrame PresentationFrame => presentationFrame ?? PublishedFrame;

        /// <summary>
        /// The <see cref="StationPublishedSimFrame"/> most recently presented to frame sinks
        /// on the main thread (null before the first presentation pass or after release).
        /// </summary>
        public StationPublishedSimFrame LastPresentedFrame { get; private set; }

        /// <summary>
        /// Snapshot one coherent <see cref="StationPublishedSimFrame"/> and its matching
        /// <see cref="StationFrameClock"/> for one main-thread presentation pass. Pair with
        /// <see cref="EndPresentationFrame"/> in a <c>finally</c> block.
        /// </summary>
        public StationPublishedSimFrame BeginPresentationFrame(out StationFrameClock clock) {
            var previous = presentationFrame;
            var frame = PublishedFrame;
            presentationFrame = frame;
            LastPresentedFrame = frame;
            double fraction;
            if (frame == null) {
                fraction = session?.PresentationFraction ?? 0;
            } else if (!IsWorkerActive) {
                fraction = session?.PresentationFraction ?? frame.PresentationFraction;
            } else if (!frame.Playing) {
                fraction = frame.PresentationFraction;
            } else if (frame.Tick != lastSubTickSeen) {
                // Worker published a new tick after Tick() ran: advance the sub-tick watermark
                // now so this frame renders at the worker's remainder and the next frame
                // advances smoothly without resetting a second time.
                lastSubTickSeen = frame.Tick;
                double rem = frame.PresentationFraction;
                subTickProgress = double.IsNaN(rem) || double.IsInfinity(rem) ? 0 : (rem < 0 ? 0 : rem > 1 ? 1 : rem);
                fraction = subTickProgress;
            } else {
                fraction = subTickProgress < 0 ? 0 : subTickProgress > 1 ? 1 : subTickProgress;
            }
            if (double.IsNaN(fraction) || double.IsInfinity(fraction)) fraction = 0;
            double simTime = frame?.SimTimeSeconds ?? (session?.Clock?.SimTime ?? 0);
            long tick = frame?.Tick ?? (session?.Tick ?? 0);
            long epoch = frame?.Epoch ?? (session?.PresentationEpoch ?? 0);
            bool playing = frame?.Playing ?? (session != null && session.Playing);
            clock = new StationFrameClock(
                tick,
                epoch,
                simTime,
                simTime - (1.0 - fraction) * StationSimConstants.SimSecondsPerTick,
                fraction,
                playing);
            return previous;
        }

        /// <summary>Restore the previous presentation-frame latch after a presentation pass.</summary>
        public void EndPresentationFrame(StationPublishedSimFrame previous) {
            presentationFrame = previous;
        }

        public T WithSessionLock<T>(Func<StationSimulationSession, T> reader, T fallback = default) {
            if (reader == null) return fallback;
            lock (sessionLock) {
                if (session == null) return fallback;
                return reader(session);
            }
        }

        public void WithSessionLock(Action<StationSimulationSession> action) {
            if (action == null) return;
            lock (sessionLock) {
                if (session == null) return;
                action(session);
            }
        }

        void EnsureWorkerStarted() {
            if (!ShouldUseWorker()) return;
            if (workerThread != null) return;
            workerStop = false;
            wakeEvent = new System.Threading.AutoResetEvent(false);
            workerThread = new System.Threading.Thread(WorkerLoop) {
                IsBackground = true,
                Name = "StationSimWorker",
            };
            workerThread.Start();
        }

        void StopWorker() {
            var thread = workerThread;
            if (thread == null) return;
            workerStop = true;
            try { wakeEvent?.Set(); } catch { /* ignore */ }
            if (thread.IsAlive && !ReferenceEquals(thread, System.Threading.Thread.CurrentThread)) {
                thread.Join(2000);
            }
            workerThread = null;
            try { wakeEvent?.Dispose(); } catch { /* ignore */ }
            wakeEvent = null;
        }

        void WorkerLoop() {
            while (!workerStop) {
                try {
                    wakeEvent?.WaitOne(16);
                } catch {
                    break;
                }
                if (workerStop || stagingHold) continue;
                double dt;
                lock (pendingLock) {
                    dt = pendingDeltaSeconds;
                    pendingDeltaSeconds = 0;
                }
                if (dt <= 0) continue;
                lock (sessionLock) {
                    if (workerStop || stagingHold || session == null || !session.Playing) continue;
                    int stepped = session.Advance(dt);
                    if (stepped > 0) {
                        WorkerTicksCompleted += stepped;
                        PublishFrameLocked();
                    }
                }
            }
        }

        StationPublishedStatistics CapturePublishedStatisticsLocked(StationSimulationSession activeSession) {
            string runId = activeSession.StatisticsRunId ?? "";
            var metrics = activeSession.Statistics;
            var history = activeSession.History;
            int historyCount = history != null ? history.Count : 0;
            double historyStart = history != null ? history.Start : 0;
            int historyStep = history != null ? history.Step : StationStatisticsHistory.SampleSeconds;
            long sessionRev = activeSession.SessionRevision;
            if (ReferenceEquals(lastPublishedStatsSession, activeSession) &&
                lastPublishedStats != null &&
                lastPublishedStatsSessionRevision == sessionRev &&
                string.Equals(lastPublishedStats.RunId, runId, StringComparison.Ordinal) &&
                lastPublishedStats.Metrics.Tick == metrics.Tick &&
                lastPublishedStats.HistoryCount == historyCount &&
                lastPublishedStats.HistoryStart == historyStart &&
                lastPublishedStats.HistoryStep == historyStep &&
                lastPublishedStats.Metrics.SimTime == metrics.SimTime &&
                lastPublishedStats.Metrics.Population == metrics.Population &&
                lastPublishedStats.Metrics.TickMs == metrics.TickMs) {
                return lastPublishedStats;
            }
            var snapshot = new StationPublishedStatistics(runId, in metrics, historyCount, historyStart, historyStep);
            lastPublishedStatsSession = activeSession;
            lastPublishedStatsSessionRevision = sessionRev;
            lastPublishedStats = snapshot;
            return snapshot;
        }

        StationPublishedSimFrame PublishFrameLocked() {
            if (session == null) {
                lastPublishedStatsSession = null;
                lastPublishedStatsSessionRevision = long.MinValue;
                lastPublishedStats = null;
                subTickProgress = 0;
                lastSubTickSeen = long.MinValue;
                presentationFrame = null;
                LastPresentedFrame = null;
                System.Threading.Volatile.Write(ref publishedFrame, null);
                return null;
            }
            var motion = session.Snapshot();
            var services = session.Services;
            var stats = CapturePublishedStatisticsLocked(session);
            var next = new StationPublishedSimFrame {
                Generation = generation,
                Tick = session.Tick,
                Epoch = session.PresentationEpoch,
                SessionRevision = session.SessionRevision,
                Playing = session.Playing,
                Speed = session.Speed,
                SimTimeSeconds = session.Clock?.SimTime ?? 0,
                PresentationFraction = session.PresentationFraction,
                Motion = motion,
                WalkNodeCount = session.WalkGraph?.NodeCount ?? 0,
                HasServices = services != null,
                PublishedPassengerLimit = services != null && services.Options != null ? services.Options.PublishedPassengerLimit : 0,
                QueuedTotal = services?.QueueTotal ?? 0,
                GateQueueTotal = services?.GateQueueTotal ?? 0,
                BoardedOnboard = services?.Onboard ?? 0,
                Spawned = services?.Spawned ?? 0,
                Boarded = services?.Boarded ?? 0,
                Alighted = services?.Alighted ?? 0,
                Exited = services?.Exited ?? 0,
                Stuck = services?.Stuck ?? 0,
                Statistics = stats,
                ClockPayloadJson = session.ClockPayloadJson(),
                CapabilitiesPayloadJson = session.CapabilitiesPayloadJson(),
            };
            System.Threading.Volatile.Write(ref publishedFrame, next);
            return next;
        }

        void DrainWorkerForStaging() {
            stagingHold = true;
            lock (pendingLock) { pendingDeltaSeconds = 0; }
            lock (sessionLock) { /* barrier: any in-flight worker tick has finished */ }
        }

        public void StageInstall(StationDocument document, StationIndex index, bool isEdit = false,
            StationDocumentEditKind? editKind = null) {
            using var editSample = StationEditProfiling.Measure("StationEdit.StageInstall");
            using var traceSample = StationEditTrace.Measure("Sim.StageInstall");
            DrainWorkerForStaging();
            pendingSession = null;
            pendingEdit = null;
            pendingDocument = document;
            pendingIsEdit = false;
            try {
                SimStageFailureInjector?.Invoke(document);
                if (isEdit && session != null && committedDocument != null) {
                    StationEditTrace.NoteSimFallback("full-stage-install");
                    var kind = editKind ?? StationEditClassifier.Classify(committedDocument, document);
                    var projectedDoc = StationSessionProjection.Document(document, index);
                    var projectedDay = StationSessionProjection.Day(document.Day);
                    lock (sessionLock) {
                        pendingEdit = session.StageDocumentEdit(projectedDoc, projectedDay, kind);
                    }
                    pendingIsEdit = true;
                    StationEditTrace.SetGraphCounts(pendingEdit.WalkGraph?.NodeCount ?? 0, pendingEdit.RebuiltNodeCount, 0);
                    return;
                }
                var setup = StationSessionProjection.Setup(document, index, "sim-" + (document.Source.Hash ?? ""));
                pendingSession = new StationSimulationSession(setup);
            } catch {
                stagingHold = false;
                throw;
            }
        }

        /// <summary>Detach and return the current session when parking a resident start-screen world.</summary>
        public StationSimulationSession DetachSessionForParking() {
            DrainWorkerForStaging();
            lock (sessionLock) {
                var current = session;
                if (current != null && current.Playing) current.SetPlaying(false);
                session = null;
                committedDocument = null;
                pendingSession = null;
                pendingEdit = null;
                pendingDocument = null;
                pendingIsEdit = false;
                stagingHold = false;
                return current;
            }
        }

        /// <summary>Stage a <see cref="StationSimulationSession"/> already constructed off the main thread.</summary>
        public void StagePrebuiltSession(StationDocument document, StationSimulationSession prebuilt) {
            if (prebuilt == null) throw new ArgumentNullException(nameof(prebuilt));
            DrainWorkerForStaging();
            pendingSession = null;
            pendingEdit = null;
            pendingDocument = document;
            pendingIsEdit = false;
            try {
                SimStageFailureInjector?.Invoke(document);
                if (prebuilt.Playing) prebuilt.SetPlaying(false);
                if (prebuilt.Speed != 1) prebuilt.SetSpeed(1);
                pendingSession = prebuilt;
            } catch {
                stagingHold = false;
                throw;
            }
        }

        public void StageLocalInstall(
            StationDocument document,
            StationIndex index,
            StationReadResult committedRead,
            StationReadResult nextRead,
            StationDocumentEditKind? editKind = null) {
            using var editSample = StationEditProfiling.Measure("StationEdit.StageLocalInstall");
            using var traceSample = StationEditTrace.Measure("Sim.StageLocalInstall");
            DrainWorkerForStaging();
            pendingSession = null;
            pendingEdit = null;
            pendingDocument = document;
            pendingIsEdit = false;
            try {
                SimStageFailureInjector?.Invoke(document);
                if (session == null || committedDocument == null || committedRead == null || nextRead == null ||
                    !ReferenceEquals(committedDocument, committedRead.Document) || nextRead.LocalDelta == null) {
                    StationEditTrace.NoteSimFallback("missing-local-parent");
                    StageInstall(document, index, isEdit: true, editKind: editKind);
                    return;
                }
                var kind = editKind ?? StationEditClassifier.ClassifyLocal(committedRead, nextRead);
                var simDelta = StationSessionProjection.Delta(nextRead.LocalDelta, document, committedRead.Index, index);
                var projectedDay = StationSessionProjection.Day(document.Day);
                string nextStationId = string.IsNullOrEmpty(document.Source.Hash) ? null : document.Source.Hash;
                lock (sessionLock) {
                    pendingEdit = session.StageCellDelta(nextStationId, document.LevelBase, projectedDay, simDelta, kind);
                }
                pendingIsEdit = true;
                if (pendingEdit.UsedIncrementalGraph) {
                    StationEditTrace.NoteIncrementalGraph();
                } else if (!string.IsNullOrEmpty(pendingEdit.FallbackReason)) {
                    StationEditTrace.NoteSimFallback(pendingEdit.FallbackReason);
                }
                StationEditTrace.SetGraphCounts(pendingEdit.WalkGraph?.NodeCount ?? 0, pendingEdit.RebuiltNodeCount, 0);
            } catch {
                stagingHold = false;
                throw;
            }
        }

        public void CommitInstall() {
            using var editSample = StationEditProfiling.Measure("StationEdit.CommitInstall");
            using var traceSample = StationEditTrace.Measure("Sim.CommitInstall");
            lock (sessionLock) {
                if (pendingIsEdit && session != null) {
                    session.CommitDocumentEdit(pendingEdit);
                    StationEditTrace.SetGraphCounts(session.WalkGraph?.NodeCount ?? 0, 0, session.Services?.LastReconciledPassengers ?? 0);
                    committedDocument = pendingDocument;
                    pendingEdit = null;
                    pendingDocument = null;
                    pendingIsEdit = false;
                    generation++;
                    PublishFrameLocked();
                    stagingHold = false;
                    EnsureWorkerStarted();
                    BindPassengerFeed();
                    return;
                }
                session = pendingSession;
                committedDocument = pendingDocument;
                pendingSession = null;
                pendingEdit = null;
                pendingDocument = null;
                pendingIsEdit = false;
                generation++;
                subTickProgress = 0;
                lastSubTickSeen = long.MinValue;
                presentationFrame = null;
                LastPresentedFrame = null;
                PublishFrameLocked();
                stagingHold = false;
                EnsureWorkerStarted();
                BindPassengerFeed();
            }
        }

        public void AbortInstall() {
            lock (sessionLock) {
                if (pendingIsEdit && session != null) {
                    session.AbortDocumentEdit();
                }
                pendingSession = null;
                pendingEdit = null;
                pendingDocument = null;
                pendingIsEdit = false;
                stagingHold = false;
            }
            try { wakeEvent?.Set(); } catch { /* ignore */ }
        }

        /// <summary>
        /// Bind the crowd renderer's actor feed to the session that was just committed.
        /// A station switch replaces the feed in the same transaction that replaces the
        /// world, so the released session can never publish into the new station's
        /// crowd; disposing the host clears it again.
        /// </summary>
        void BindPassengerFeed() {
            if (session == null) { PassengerPoseFeeds.Clear(); return; }
            PassengerPoseFeeds.SetSource(new SessionPassengerFeed(this, session));
        }

        public void Tick(double realSeconds) {
            if (session == null || realSeconds <= 0) return;
            if (IsWorkerActive) {
                var current = System.Threading.Volatile.Read(ref publishedFrame);
                if (current == null || !current.Playing) return;
                if (current.Tick != lastSubTickSeen) {
                    lastSubTickSeen = current.Tick;
                    double rem = current.PresentationFraction;
                    subTickProgress = double.IsNaN(rem) || double.IsInfinity(rem) ? 0 : (rem < 0 ? 0 : rem > 1 ? 1 : rem);
                } else {
                    subTickProgress += realSeconds * Math.Max(1, current.Speed);
                }
                lock (pendingLock) {
                    pendingDeltaSeconds = Math.Min(1.0, pendingDeltaSeconds + realSeconds);
                }
                try { wakeEvent?.Set(); } catch { /* ignore */ }
                return;
            }
            lock (sessionLock) {
                if (session == null) return;
                int stepped = session.Advance(realSeconds);
                if (stepped > 0 || publishedFrame == null) PublishFrameLocked();
            }
        }

        /// <summary>
        /// Deterministic offline step by an exact simulated-second increment (used by offline
        /// video capture with <c>-metroSimSync</c>).
        /// </summary>
        public int AdvanceOffline(double simSeconds, bool allowWhenPaused = false) {
            if (session == null || simSeconds <= 0) return 0;
            lock (sessionLock) {
                if (session == null) return 0;
                int stepped = session.AdvanceSimSeconds(simSeconds, allowWhenPaused);
                if (stepped > 0 || publishedFrame == null) PublishFrameLocked();
                return stepped;
            }
        }

        public void Release() {
            StopWorker();
            lock (sessionLock) {
                session = null;
                committedDocument = null;
                pendingSession = null;
                pendingEdit = null;
                pendingDocument = null;
                pendingIsEdit = false;
                stagingHold = false;
                lastPublishedStatsSession = null;
                lastPublishedStatsSessionRevision = long.MinValue;
                lastPublishedStats = null;
                subTickProgress = 0;
                lastSubTickSeen = long.MinValue;
                presentationFrame = null;
                LastPresentedFrame = null;
                System.Threading.Volatile.Write(ref publishedFrame, null);
            }
            PassengerPoseFeeds.Clear();
        }

        public bool Playing => PublishedFrame?.Playing ?? (session != null && session.Playing);
        public int Speed => PublishedFrame?.Speed ?? (session?.Speed ?? 1);
        public double SimTimeSeconds => PublishedFrame?.SimTimeSeconds ?? (session?.Clock?.SimTime ?? 0);
        public long SimulationTick => PublishedFrame?.Tick ?? (session?.Tick ?? 0);
        public double PresentationFraction {
            get {
                var frame = PresentationFrame;
                if (frame == null) return session?.PresentationFraction ?? 0;
                if (!IsWorkerActive) return session?.PresentationFraction ?? frame.PresentationFraction;
                if (!frame.Playing) return frame.PresentationFraction;
                if (frame.Tick != lastSubTickSeen) return 0;
                return subTickProgress < 0 ? 0 : subTickProgress > 1 ? 1 : subTickProgress;
            }
        }
        public long PresentationEpoch => PublishedFrame?.Epoch ?? (session?.PresentationEpoch ?? 0);
        public string ClockPayloadJson() => PublishedFrame?.ClockPayloadJson ?? "{}";
        public string CapabilitiesPayloadJson() => PublishedFrame?.CapabilitiesPayloadJson ?? "";

        public bool ApplySimCommand(string type, JObject payload, out string rejectCode) {
            rejectCode = "";
            lock (sessionLock) {
                if (session == null) { rejectCode = "no-session"; return false; }
                var kind = StationSimulationSession.CommandFromType(type);
                if (kind == SimCommandKind.Unknown) { rejectCode = "unsupported-command"; return false; }
                if (kind == SimCommandKind.Seek && payload?["year"] != null && payload?["month"] != null && payload?["day"] != null) {
                    try {
                        session.SeekToDate((int)payload["year"], (int)payload["month"], (int)payload["day"]);
                        lock (pendingLock) { pendingDeltaSeconds = 0; }
                        subTickProgress = 0;
                        lastSubTickSeen = session.Tick;
                        PublishFrameLocked();
                        return true;
                    } catch (Exception) {
                        rejectCode = "invalid-seek";
                        return false;
                    }
                }
                bool playing = payload?["playing"] != null && payload["playing"].Type == JTokenType.Boolean && (bool)payload["playing"];
                double value = 0;
                if (payload?["simTimeSeconds"] != null) value = (double)payload["simTimeSeconds"];
                else if (payload?["simTime"] != null) value = (double)payload["simTime"];
                else if (payload?["value"] != null) value = (double)payload["value"];
                else if (payload?["speed"] != null) value = (double)payload["speed"];
                string reason;
                if (!session.TryApplyCommand(kind, playing, value, out reason)) {
                    rejectCode = string.IsNullOrEmpty(reason) ? "rejected" : reason;
                    return false;
                }
                if (kind == SimCommandKind.Seek || kind == SimCommandKind.Restart || !session.Playing) {
                    lock (pendingLock) { pendingDeltaSeconds = 0; }
                    subTickProgress = 0;
                    lastSubTickSeen = session.Tick;
                }
                PublishFrameLocked();
                if (session.Playing) {
                    EnsureWorkerStarted();
                    try { wakeEvent?.Set(); } catch { /* ignore */ }
                }
                return true;
            }
        }
    }

    /// <summary>
    /// The document → session projection. Only what C's session reads (flat facts,
    /// document order), so the session has no reference to Persistence or Newtonsoft.
    /// </summary>
    public static class StationSessionProjection {
        public static StationSessionSetup Setup(StationDocument document, StationIndex index, string sessionId) {
            return new StationSessionSetup {
                Document = Document(document, index),
                Day = Day(document.Day),
                Seed = unchecked((uint)document.Seed),
                StartSimTime = StationClock.ReferenceBootSeconds,
                StartPlaying = false,
                Speed = 1,
                SessionId = sessionId,
            };
        }

        public static StationDayData Day(StationDay day) {
            if (day == null) return StationDayData.Default;
            var raw = new StationDayData(
                new DaySpan((int)Math.Round(day.Service.From), (int)Math.Round(day.Service.To)),
                new PeakSpans(
                    new DaySpan((int)Math.Round(day.MorningPeak.From), (int)Math.Round(day.MorningPeak.To)),
                    new DaySpan((int)Math.Round(day.EveningPeak.From), (int)Math.Round(day.EveningPeak.To))),
                new DayDemand(
                    new DemandKnobs(day.Workday.AmPeak, day.Workday.PmPeak, day.Workday.Sharpness),
                    new DemandKnobs(day.Offday.AmPeak, day.Offday.PmPeak, day.Offday.Sharpness)),
                new SimCalendar(new SimDate(day.EpochYear, day.EpochMonth, day.EpochDay), day.Holidays != null ? ToArray(day.Holidays) : null));
            return StationClock.NormalizeDay(raw);
        }

        public static StationCellFact CellFact(StationCellRecord cell) {
            return new StationCellFact {
                X = cell.X, Y = cell.Y, Z = cell.Z,
                Solid = cell.IsSolid,
                Zone = ZoneIndex(cell.Zone),
                Speed = cell.IsSolid ? FloorSpeed(cell.FinishTop) : 0,
                PaintedGround = cell.Z == StationWalkGraphBuilder.GroundZ && cell.IsSolid && cell.HasTag("painted-ground"),
                Axis = cell.Axis,
                Plan = cell.Plan,
                Patches = cell.Patches,
            };
        }

        public static StationModuleFact ModuleFact(StationModuleRecord module, IReadOnlyList<ModuleFacts> exits = null) {
            var cfg = module.Config;
            bool hasWallFace = StationBracketFaces.TryWallFace(cfg, out var wfPose);
            double effRot = module.EffectiveRotation;
            var fact = new StationModuleFact {
                Id = module.Id, Type = module.Type,
                X = module.X, Y = module.Y, Z = module.Z, Rot = module.Rotation,
                Axis = module.Axis,
                ExactRot = effRot,
                HasExactRot = !StationBlockAxis.IsInteger(effRot),
                RailOffsetX = module.RailOffsetX,
                RailOffsetY = module.RailOffsetY,
                HasRailOffset = module.HasRailOffset,
                Diversion = module.Diversion,
                JunctionSide = module.JunctionSide,
                Align = cfg.Text("align"),
                HasWallFace = hasWallFace,
                WallFaceX = hasWallFace ? wfPose.X : 0.0,
                WallFaceY = hasWallFace ? wfPose.Y : 0.0,
                WallFaceTurn = hasWallFace ? wfPose.Turn : 0.0,
                Width = module.Width, Depth = module.Depth, Height = module.Height,
                LineId = cfg.Text("line"),
                Name = cfg.Text("name"),
                HeadHouse = module.Type == "exit" && (!cfg.Has("headHouse") || cfg.Bool("headHouse")),
                ExitStyle = module.Type == "exit" ? cfg.Text("style") : "",
                ExitWidth = module.Type == "exit" ? cfg.Int("width", 0) : 0,
                ExitBays = module.Type == "exit" ? (int)Math.Round(cfg.Number("bays", 2)) : 0,
                ExitClosed = module.Type == "exit" && cfg.Has("open") && !cfg.Bool("open"),
                HasExitInRate = module.Type == "exit" && cfg.Has("inRate"),
                ExitInRate = module.Type == "exit" ? cfg.Number("inRate", 900) : 0,
                Dir = cfg.Text("dir"),
                Side = cfg.Text("side"),
                AlightSide = module.Type == "track" ? cfg.Text("alightSide") : "",
                BoardSide = module.Type == "track" ? cfg.Text("boardSide") : "",
                Psd = module.Type == "platform-edge" ? cfg.Text("psd") : "",
                Variant = cfg.Text("variant"),
                RailId = cfg.Text("from"),
                GateDir = GateDir(cfg.Text("dir")),
                GateOpen = module.Type == "gate",
                GateHasLane = module.Type != "gate" || OpeningModuleViews.GateHasLane(cfg.Text("door")),
                Tunnel = cfg.Bool("tunnel"),
                Bridge = cfg.Bool("bridge"),
                StopperEnd = StationRailGeometry.BridgeStopperEnd(cfg.Text("bridgeStopper")),
                Block = cfg.Bool("block"),
                HasEndpoints = module.HasFrom && module.HasTo,
                RunLength = 0,
                ShopKind = module.Type == "shop" ? cfg.Text("kind") : "",
                RoomDoors = module.Type == "shop" ? ParseRoomDoors(cfg.Json("door")) : null,
                GlassFloorStanding = module.Type == "glass" && StationFootprints.GlassStandsOnFloor(cfg),
                GlassCenterAligned = module.Type == "glass" && string.Equals(cfg.Text("align"), "center", StringComparison.Ordinal),
                GlassHeight = module.Type == "glass" ? GlassHeightOf(cfg) : 0,
            };
            if ((fact.Type == "checkout" || fact.Type == "shelf" || fact.Type == "glass" ||
                 fact.Type == "xray-scanner" || (fact.Type == "desk" && fact.Variant == "screening")) &&
                StationFootprints.TryFootprint(module, out var footprint, out _)) {
                fact.Width = footprint.Length;
            }
            if (module.HasFrom) {
                fact.FromX = (int)Math.Round(module.From.Value.X);
                fact.FromY = (int)Math.Round(module.From.Value.Y);
                fact.FromZ = (int)Math.Round(module.From.Value.Z);
            }
            if (module.HasTo) {
                fact.ToX = (int)Math.Round(module.To.Value.X);
                fact.ToY = (int)Math.Round(module.To.Value.Y);
                fact.ToZ = (int)Math.Round(module.To.Value.Z);
            }
            if (fact.Type == "road") {
                var roadRec = StationRoadRecord.FromFacts(module.Facts);
                var roadEp = StationRoadDocument.Endpoints(roadRec);
                fact.HasRoadEndpoints = true;
                fact.RoadFromX = roadEp[0].X;
                fact.RoadFromY = roadEp[0].Y;
                fact.RoadToX = roadEp[1].X;
                fact.RoadToY = roadEp[1].Y;
                fact.RoadWidth = StationRoadLayout.Layout(roadRec).Width;
            }
            if (fact.Type == "lift") {
                fact.Width = cfg.Number("size", 2) == 3 ? 3 : 2;
                var riseObject = SafeLine("{\"rises\":" + cfg.Json("rises") + "}");
                var rises = new List<int>();
                if (riseObject?["rises"] is JArray riseArray)
                    foreach (var rise in riseArray) rises.Add(rise.Type == JTokenType.Integer ? (int)rise : 0);
                fact.LiftRises = rises.ToArray();
                var doors = SafeLine(cfg.Json("doors"));
                fact.LiftDoorMasks = new Dictionary<int, int>();
                if (doors != null) foreach (var entry in doors.Properties()) {
                    if (!int.TryParse(entry.Name, out int level) || entry.Value.Type != JTokenType.String) continue;
                    var side = (string)entry.Value;
                    fact.LiftDoorMasks[level] = side == "none" ? 0 : side == "back" ? 2 : side == "both" ? 3 : 1;
                }
            }
            if (fact.HasEndpoints && (fact.Type == "stair" || fact.Type == "escalator" || fact.Type == "walkway")) {
                fact.RidePath = RampWalkingLine(module, exits);
                if (fact.Type != "stair") {
                    int escWidth = StationRunGeometry.EscalatorWidth(module.Facts);
                    fact.Width = escWidth;
                    fact.RideWidth = escWidth;
                    fact.RideColumns = escWidth > 1 ? 2 : 1;
                } else {
                    double stairWidth = cfg.Number("width", StationRunGeometry.EscalatorBand);
                    fact.RideWidth = stairWidth > 0 ? stairWidth : Math.Max(1, module.Width);
                    double treadWidth = StationRunGeometry.StairTreadWidth(module.Facts);
                    fact.Width = StationRunGeometry.StairRunBlocks(treadWidth);
                    fact.RideColumns = Math.Max(1, Math.Min(3, fact.Width));
                    var flights = StationRunGeometry.StairFlights(module.Facts);
                    fact.StairFlights = Math.Max(1, flights.Count);
                    if (!fact.Block && flights.Count >= 2) {
                        var slides = StationRunGeometry.StairFlightSlides(module.Facts, flights);
                        string style = cfg.Text("style");
                        var flightFacts = new StationStairFlightFact[flights.Count];
                        for (int fi = 0; fi < flights.Count; fi++) {
                            var f = flights[fi];
                            var slide = fi < slides.Count ? slides[fi] : default;
                            flightFacts[fi] = new StationStairFlightFact {
                                FromX = (int)Math.Floor(f.From.X + 0.5),
                                FromY = (int)Math.Floor(f.From.Y + 0.5),
                                FromZ2 = (int)Math.Floor(f.From.Z * 2.0 + 0.5),
                                ToX = (int)Math.Floor(f.To.X + 0.5),
                                ToY = (int)Math.Floor(f.To.Y + 0.5),
                                ToZ2 = (int)Math.Floor(f.To.Z * 2.0 + 0.5),
                                SlideX = slide.X,
                                SlideY = slide.Y,
                                RidePath = StairFlightWalkingLine(module.Facts, f, slide, exits),
                            };
                        }
                        fact.StairFlightFacts = flightFacts;
                        var landingFacts = new StationStairLandingFact[flights.Count - 1];
                        for (int li = 0; li + 1 < flights.Count; li++) {
                            var exp = StationRunGeometry.StairLandingExposedEdges(flights, slides, style, stairWidth, treadWidth, li);
                            landingFacts[li] = new StationStairLandingFact {
                                Cx0 = exp.Cx0,
                                Cx1 = exp.Cx1,
                                Cy0 = exp.Cy0,
                                Cy1 = exp.Cy1,
                                Z2 = (int)Math.Floor(exp.Shape.Z * 2.0 + 0.5),
                                X0 = exp.Shape.X0,
                                Y0 = exp.Shape.Y0,
                                X1 = exp.Shape.X1,
                                Y1 = exp.Shape.Y1,
                                ExposedN = ConvertLandingSpans(exp.North),
                                ExposedS = ConvertLandingSpans(exp.South),
                                ExposedW = ConvertLandingSpans(exp.West),
                                ExposedE = ConvertLandingSpans(exp.East),
                            };
                        }
                        fact.StairLandingFacts = landingFacts;
                    }
                }
            }
            return fact;
        }

        static (int Lo, int Hi)[] ConvertLandingSpans(StationStairLandingSpan[] spans) {
            if (spans == null || spans.Length == 0) return Array.Empty<(int Lo, int Hi)>();
            var arr = new (int Lo, int Hi)[spans.Length];
            for (int i = 0; i < spans.Length; i++) arr[i] = (spans[i].Lo, spans[i].Hi);
            return arr;
        }

        static StationRidePath StairFlightWalkingLine(ModuleFacts m, StationStairFlight flight, StationRunPoint slide, IReadOnlyList<ModuleFacts> exits) {
            var points = new List<(double X, double Y, double Z)>(4);
            void Add(double px, double py, double pz) {
                double wx = px + .5, wy = py + .5;
                if (m != null && (m.Axis != 0 || m.HasRailOffset)) {
                    StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis,
                        m.HasRailOffset ? m.RailOffsetX : 0d, m.HasRailOffset ? m.RailOffsetY : 0d,
                        wx, wy, out wx, out wy);
                }
                var point = (wx, wy, pz + 1);
                if (points.Count == 0 || points[points.Count - 1] != point) points.Add(point);
            }
            var a = flight.From;
            var b = flight.To;
            double dx = b.X - a.X, dy = b.Y - a.Y;
            double run = Math.Sqrt(dx * dx + dy * dy);
            double trim = run > 0 ? StationRunGeometry.StairTreadTrim(run) / run : 0;
            double liftA = StationRampOpenings.ExitLandingHeight(exits, a);
            double liftB = StationRampOpenings.ExitLandingHeight(exits, b);
            Add(a.X + slide.X, a.Y + slide.Y, a.Z + liftA);
            Add(a.X + slide.X + dx * trim, a.Y + slide.Y + dy * trim, a.Z + liftA);
            Add(b.X + slide.X - dx * trim, b.Y + slide.Y - dy * trim, b.Z + liftB);
            Add(b.X + slide.X, b.Y + slide.Y, b.Z + liftB);
            return points.Count > 1 ? new StationRidePath(points.ToArray()) : null;
        }

        static StationRidePath RampWalkingLine(StationModuleRecord module, IReadOnlyList<ModuleFacts> exits) {
            var m = module.Facts;
            if (m == null || m.From.HasValue == false || m.To.HasValue == false) return null;
            var points = new List<(double X, double Y, double Z)>();
            void Add(StationRunPoint p, double lift = 0) {
                double wx = p.X + .5, wy = p.Y + .5;
                if (m.Axis != 0 || m.HasRailOffset) {
                    StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis,
                        m.HasRailOffset ? m.RailOffsetX : 0d, m.HasRailOffset ? m.RailOffsetY : 0d,
                        wx, wy, out wx, out wy);
                }
                var point = (wx, wy, p.Z + 1 + lift);
                if (points.Count == 0 || points[points.Count - 1] != point) points.Add(point);
            }

            var start = new StationRunPoint(m.From.X, m.From.Y, m.From.Z);
            var end = new StationRunPoint(m.To.X, m.To.Y, m.To.Z);
            if (module.Type == "stair") {
                Add(start, StationRampOpenings.ExitLandingHeight(exits, start));
                var flights = StationRunGeometry.StairFlights(m);
                var slides = StationRunGeometry.StairFlightSlides(m, flights);
                for (int i = 0; i < flights.Count; i++) {
                    var flight = flights[i];
                    var a = flight.From;
                    var b = flight.To;
                    double dx = b.X - a.X, dy = b.Y - a.Y;
                    double run = Math.Sqrt(dx * dx + dy * dy);
                    var slide = slides[i];
                    double trim = run > 0 && !module.Config.Bool("block") ? StationRunGeometry.StairTreadTrim(run) / run : 0;
                    double liftA = StationRampOpenings.ExitLandingHeight(exits, a);
                    double liftB = StationRampOpenings.ExitLandingHeight(exits, b);
                    Add(new StationRunPoint(a.X + slide.X, a.Y + slide.Y, a.Z), liftA);
                    Add(new StationRunPoint(a.X + slide.X + dx * trim, a.Y + slide.Y + dy * trim, a.Z), liftA);
                    Add(new StationRunPoint(b.X + slide.X - dx * trim, b.Y + slide.Y - dy * trim, b.Z), liftB);
                    Add(new StationRunPoint(b.X + slide.X, b.Y + slide.Y, b.Z), liftB);
                }
                Add(end, StationRampOpenings.ExitLandingHeight(exits, end));
            } else {
                double liftA = StationRampOpenings.ExitLandingHeight(exits, start);
                double liftB = StationRampOpenings.ExitLandingHeight(exits, end);
                StationRunGeometry.EscalatorRun(m, out var a, out var b);
                StationRunGeometry.EscalatorInclineRun(m, out var innerA, out var innerB, out _, liftB - liftA);
                Add(a, liftA);
                Add(innerA, liftA);
                Add(innerB, liftB);
                Add(b, liftB);
            }
            double railHalf = module.Type == "escalator" ? StationRunGeometry.EscalatorBalustradeWidth(m) * .5 + .03 : 0;
            return points.Count > 1 ? new StationRidePath(points.ToArray(), railHalf) : null;
        }

        static List<ModuleFacts> ExitFacts(StationDocument document, StationIndex index = null) {
            var result = new List<ModuleFacts>();
            if (index != null) {
                var exits = index.ModulesOfType("exit");
                for (int i = 0; i < exits.Count; i++) result.Add(exits[i].Facts);
                return result;
            }
            if (document != null) foreach (var m in document.Modules) if (m.Type == "exit") result.Add(m.Facts);
            return result;
        }

        public static StationSessionDelta Delta(
            StationIndexDelta delta,
            StationDocument nextDocument = null,
            StationIndex prevIndex = null,
            StationIndex nextIndex = null) {
            var result = new StationSessionDelta();
            if (delta == null) return result;
            for (int i = 0; i < delta.RemovedCells.Count; i++) {
                var key = delta.RemovedCells[i];
                result.RemovedCells.Add((key.X, key.Y, key.Z));
            }
            for (int i = 0; i < delta.ChangedCells.Count; i++) {
                result.ChangedCells.Add(CellFact(delta.ChangedCells[i]));
            }
            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                result.RemovedModules.Add(delta.RemovedModules[i]);
            }
            if (delta.RemovedModules.Count > 0 && prevIndex != null) {
                bool allInert = true;
                for (int i = 0; i < delta.RemovedModules.Count; i++) {
                    if (!prevIndex.TryGetModule(delta.RemovedModules[i], out var rm) || rm == null ||
                        StationSimulationSession.IsSimRelevantModuleType(rm.Type ?? "")) {
                        allInert = false;
                        break;
                    }
                }
                result.RemovedModulesSimInert = allInert;
            }

            if (delta.ZoneTilesChanged && nextDocument != null) {
                result.ZoneTiles = ZoneTileFacts(nextDocument);
            }
            bool hasModuleDelta = delta.ChangedModules.Count > 0 || delta.RemovedModules.Count > 0;
            bool exitChanged = false;
            if (hasModuleDelta) {
                for (int i = 0; i < delta.ChangedModules.Count; i++) {
                    if (delta.ChangedModules[i].Type == "exit") { exitChanged = true; break; }
                    if (prevIndex != null && prevIndex.TryGetModule(delta.ChangedModules[i].Id, out var pm) && pm.Type == "exit") {
                        exitChanged = true; break;
                    }
                }
                if (!exitChanged && delta.RemovedModules.Count > 0) {
                    if (prevIndex != null) {
                        for (int i = 0; i < delta.RemovedModules.Count; i++) {
                            if (prevIndex.TryGetModule(delta.RemovedModules[i], out var rm) && rm.Type == "exit") {
                                exitChanged = true; break;
                            }
                        }
                    } else {
                        exitChanged = true;
                    }
                }
            }

            var exits = delta.ChangedModules.Count > 0 || exitChanged ? ExitFacts(nextDocument, nextIndex) : null;
            HashSet<string> addedChangedIds = null;
            List<ModuleFacts> touchedExits = null;
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var cm = delta.ChangedModules[i];
                result.ChangedModules.Add(ModuleFact(cm, exits));
                if (exitChanged) {
                    (addedChangedIds ??= new HashSet<string>(StringComparer.Ordinal)).Add(cm.Id);
                    if (cm.Type == "exit" && cm.Facts != null) (touchedExits ??= new List<ModuleFacts>(2)).Add(cm.Facts);
                    if (prevIndex != null && prevIndex.TryGetModule(cm.Id, out var pm) && pm.Type == "exit" && pm.Facts != null) {
                        (touchedExits ??= new List<ModuleFacts>(2)).Add(pm.Facts);
                    }
                }
            }
            if (exitChanged && prevIndex != null) {
                for (int i = 0; i < delta.RemovedModules.Count; i++) {
                    if (prevIndex.TryGetModule(delta.RemovedModules[i], out var rm) && rm.Type == "exit" && rm.Facts != null) {
                        (touchedExits ??= new List<ModuleFacts>(2)).Add(rm.Facts);
                    }
                }
            }
            if (exitChanged && nextIndex != null && touchedExits != null && touchedExits.Count > 0) {
                // Only stair/escalator/walkway runs whose endpoints touch a changed/removed exit can change RidePath.
                bool RampTouchesExit(StationModuleRecord rm) {
                    var m = rm?.Facts;
                    if (m == null || !m.From.HasValue || !m.To.HasValue) return false;
                    var start = new StationRunPoint(m.From.X, m.From.Y, m.From.Z);
                    var end = new StationRunPoint(m.To.X, m.To.Y, m.To.Z);
                    if (StationRampOpenings.ExitLandingHeight(touchedExits, start) > 0 ||
                        StationRampOpenings.ExitLandingHeight(touchedExits, end) > 0) return true;
                    if (rm.Type == "stair") {
                        var flights = StationRunGeometry.StairFlights(m);
                        for (int f = 0; f < flights.Count; f++) {
                            if (StationRampOpenings.ExitLandingHeight(touchedExits, flights[f].From) > 0 ||
                                StationRampOpenings.ExitLandingHeight(touchedExits, flights[f].To) > 0) return true;
                        }
                    }
                    return false;
                }
                void ReprojectRampType(string rampType) {
                    var ramps = nextIndex.ModulesOfType(rampType);
                    for (int i = 0; i < ramps.Count; i++) {
                        var rm = ramps[i];
                        if (!RampTouchesExit(rm)) continue;
                        if (addedChangedIds != null && !addedChangedIds.Add(rm.Id)) continue;
                        result.ChangedModules.Add(ModuleFact(rm, exits));
                    }
                }
                ReprojectRampType("stair");
                ReprojectRampType("escalator");
                ReprojectRampType("walkway");
            }
            if (nextDocument != null && hasModuleDelta) {
                if (exitChanged && (prevIndex == null || nextIndex == null)) {
                    var ordered = new List<StationModuleFact>(nextDocument.Modules.Count);
                    for (int i = 0; i < nextDocument.Modules.Count; i++) {
                        ordered.Add(ModuleFact(nextDocument.Modules[i], exits));
                    }
                    result.OrderedModules = ordered;
                } else if (result.ChangedModules.Count > 0) {
                    bool needsExplicitOrder = true;
                    var prevDoc = prevIndex?.Document;
                    if (prevDoc != null) {
                        int prevCount = prevDoc.ModuleCount;
                        int nextCount = nextDocument.ModuleCount;
                        int newCount = 0;
                        bool tailMatches = true;
                        for (int i = 0; i < result.ChangedModules.Count; i++) {
                            string id = result.ChangedModules[i].Id ?? "";
                            if (!prevIndex.TryGetModule(id, out _)) {
                                int tailIdx = prevCount + newCount;
                                if (delta.RemovedModules.Count > 0 || tailIdx >= nextCount ||
                                    !string.Equals(nextDocument.Modules[tailIdx].Id, id, StringComparison.Ordinal)) {
                                    tailMatches = false;
                                    break;
                                }
                                newCount++;
                            }
                        }
                        if (delta.RemovedModules.Count == 0 && tailMatches && nextCount == prevCount + newCount) {
                            needsExplicitOrder = false;
                            if (newCount == result.ChangedModules.Count) result.AppendOnlyModules = true;
                            else if (newCount == 0) result.InPlaceUpdateOnly = true;
                        } else if (delta.RemovedModules.Count > 0 && newCount == 0 && nextCount == prevCount - delta.RemovedModules.Count) {
                            needsExplicitOrder = false;
                        }
                    }
                    if (needsExplicitOrder) {
                        var ids = new string[nextDocument.Modules.Count];
                        for (int i = 0; i < ids.Length; i++) {
                            ids[i] = nextDocument.Modules[i].Id;
                        }
                        result.OrderedModuleIds = ids;
                    }
                }
            }
            if (nextDocument != null && (prevIndex?.Document == null || !SameLineRecords(prevIndex.Document.Lines, nextDocument.Lines))) {
                result.Lines = Lines(nextDocument);
            }
            StationEditTrace.AddScanned(
                delta.RemovedCells.Count + delta.ChangedCells.Count +
                delta.RemovedModules.Count + delta.ChangedModules.Count);
            return result;
        }

        static bool SameLineRecords(IReadOnlyList<StationLineRecord> a, IReadOnlyList<StationLineRecord> b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!ReferenceEquals(a[i], b[i]) &&
                    !string.Equals(a[i]?.RawJson, b[i]?.RawJson, StringComparison.Ordinal)) {
                    return false;
                }
            }
            return true;
        }

        public static List<StationLineFact> Lines(StationDocument document) {
            var projected = new List<StationLineFact>(document?.Lines.Count ?? 0);
            if (document == null) return projected;
            foreach (var line in document.Lines) {
                var fact = new StationLineFact {
                    Id = line.Id, Direction = line.Direction, Psd = line.Psd ?? "",
                    HeadwayPeak = 150, HeadwayOffpeak = 240, HeadwayLate = 480,
                    Stock = line.Stock, Cars = line.Cars,
                    // −1 = the document authors no wave, so the service options' fallback
                    // applies; an authored 0 means "nobody gets off here".
                    AlightPerTrain = -1, ModelScale = 1,
                };
                var raw = SafeLine(line.RawJson);
                var profile = raw?["headwayProfile"];
                if (profile != null) {
                    fact.HeadwayPeak = Number(profile["peak"], fact.HeadwayPeak);
                    fact.HeadwayOffpeak = Number(profile["offpeak"], fact.HeadwayOffpeak);
                    fact.HeadwayLate = Number(profile["late"], fact.HeadwayLate);
                }
                // The live line's own alighting wave and model scale: a fixed
                // `options.AlightPerTrain` seated a wave the document never asked for.
                if (raw?["alightPerTrain"] != null) {
                    fact.AlightPerTrain = (int)Math.Round(Number(raw["alightPerTrain"], 0));
                    fact.AuthoredAlight = true;
                }
                fact.ModelScale = Number(raw?["modelScale"], StationTrainPose.DefaultScale);
                if (fact.Cars <= 0) fact.Cars = 6;
                projected.Add(fact);
            }
            return projected;
        }

        public static StationSessionDocument Document(StationDocument document, StationIndex index) {
            var projected = new StationSessionDocument {
                StationId = document.Source.Hash ?? "",
                LevelBase = document.LevelBase,
            };
            foreach (var cell in document.Cells) {
                projected.Cells.Add(CellFact(cell));
            }
            var exits = ExitFacts(document, index);
            foreach (var module in document.Modules) {
                projected.Modules.Add(ModuleFact(module, exits));
            }
            projected.Lines.AddRange(Lines(document));
            projected.ZoneTiles = ZoneTileFacts(document);
            return projected;
        }

        public static List<StationZoneTileFact> ZoneTileFacts(StationDocument document) {
            var list = new List<StationZoneTileFact>();
            var tiles = document?.ZoneTiles;
            if (tiles == null || tiles.Count == 0) return list;
            for (int i = 0; i < tiles.Count; i++) {
                var t = tiles[i];
                if (t == null || string.IsNullOrEmpty(t.Zone)) continue;
                list.Add(new StationZoneTileFact(t.Axis, t.X, t.Y, t.Z, ZoneIndex(t.Zone)));
            }
            return list;
        }

        /// <summary>
        /// The save's zone label as the session's integer index. The session only uses
        /// the index as an identity; the fare-line rule itself is off in the source
        /// (`ZONE_LINES_BLOCK`), so no crossing decision depends on this mapping yet.
        /// </summary>
        public static int ZoneIndex(string zone) {
            // Matches game/src/sim/types.ts ZONES = ['none', 'outside', 'unpaid', 'paid', 'platform', 'restricted'].
            switch (zone) {
                case "outside": return StationWalkGraphBuilder.ZoneOutside;
                case "unpaid": return 2;
                case "paid": return 3;
                case "platform": return 4;
                case "restricted": return 5;
                default: return 0;
            }
        }

        public static void TopFinishBehaviour(string finishId, out double speed, out bool cover, out bool isTrack) {
            string raw = string.IsNullOrEmpty(finishId) ? "floor.concrete" : finishId;
            isTrack = string.Equals(raw, "floor.track", StringComparison.Ordinal);
            string baseId = BaseFinishId(raw);
            switch (baseId) {
                case "floor.track":
                case "floor.soil":
                    speed = 0.0;
                    cover = false;
                    return;
                case "floor.concrete":
                    speed = 0.9;
                    cover = false;
                    return;
                case "ceil.baffle":
                case "ceil.baffle-cross":
                case "ceil.metal-strips":
                case "ceil.metal-strips-cross":
                case "ceil.triangular-lattice":
                case "ceil.triangular-lattice-cross":
                case "ceil.metal":
                case "ceil.steel":
                    speed = 1.0;
                    cover = true;
                    return;
                case "floor.granite":
                case "floor.marble":
                case "floor.limestone":
                case "floor.sandstone":
                case "floor.slate":
                case "floor.softwood":
                case "floor.hardwood":
                case "floor.tile":
                case "floor.obsidian":
                case "floor.gravel":
                case "floor.asphalt":
                case "wall.plaster":
                case "wall.enamel":
                case "wall.ceramic":
                case "wall.stainless":
                case "wall.aluminum":
                case "wall.soil":
                case "roof.aluzinc":
                case "roof.tile":
                    speed = 1.0;
                    cover = false;
                    return;
                default:
                    speed = 0.9;
                    cover = false;
                    return;
            }
        }

        public static double FloorSpeed(string finishTop) {
            TopFinishBehaviour(finishTop, out double speed, out _, out _);
            return speed;
        }

        internal static bool IsKnownStockFinish(string baseId) {
            switch (baseId) {
                case "floor.concrete":
                case "floor.granite":
                case "floor.marble":
                case "floor.limestone":
                case "floor.sandstone":
                case "floor.slate":
                case "floor.softwood":
                case "floor.hardwood":
                case "floor.tile":
                case "floor.obsidian":
                case "floor.gravel":
                case "floor.asphalt":
                case "floor.track":
                case "floor.soil":
                case "ceil.baffle":
                case "ceil.baffle-cross":
                case "ceil.metal-strips":
                case "ceil.metal-strips-cross":
                case "ceil.triangular-lattice":
                case "ceil.triangular-lattice-cross":
                case "ceil.metal":
                case "ceil.steel":
                case "wall.plaster":
                case "wall.enamel":
                case "wall.ceramic":
                case "wall.stainless":
                case "wall.aluminum":
                case "wall.soil":
                case "roof.aluzinc":
                case "roof.tile":
                    return true;
                default:
                    return false;
            }
        }

        internal static string BaseFinishId(string finishId) {
            if (string.IsNullOrEmpty(finishId)) return "floor.concrete";
            int hash = finishId.IndexOf('#');
            if (hash < 0) return finishId;
            string hex = finishId.Substring(hash + 1);
            if (hex.Length == 0) return finishId;
            for (int i = 0; i < hex.Length; i++) {
                char c = hex[i];
                bool isHex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!isHex) return finishId;
            }
            return finishId.Substring(0, hash);
        }

        static int GateDir(string direction) => direction == "in" ? 1 : direction == "out" ? -1 : 0;

        static JObject SafeLine(string raw) {
            if (string.IsNullOrEmpty(raw)) return null;
            try { return JObject.Parse(raw); } catch (Exception) { return null; }
        }

        static int GlassHeightOf(ModuleConfig cfg) {
            int ch = cfg.Int("curtainHeight", 0);
            if (ch > 0) return ch;
            string variant = cfg.Text("variant");
            if (!string.IsNullOrEmpty(variant)) {
                int xIdx = variant.IndexOf('x');
                if (xIdx >= 0 && int.TryParse(variant.Substring(xIdx + 1), out int vh) && vh > 0) return vh;
            }
            return 4;
        }

        static (int X, int Y)[] ParseRoomDoors(string raw) {
            if (string.IsNullOrEmpty(raw)) return null;
            try {
                if (!(JToken.Parse(raw) is JArray arr) || arr.Count == 0) return null;
                var list = new List<(int X, int Y)>(arr.Count);
                for (int i = 0; i < arr.Count; i++) {
                    if (arr[i] is JArray pair && pair.Count >= 2) {
                        list.Add(((int)Math.Round((double)pair[0]), (int)Math.Round((double)pair[1])));
                    }
                }
                return list.Count > 0 ? list.ToArray() : null;
            } catch (Exception) {
                return null;
            }
        }

        static double Number(JToken token, double fallback) {
            if (token == null) return fallback;
            if (token.Type == JTokenType.Integer || token.Type == JTokenType.Float) return (double)token;
            return fallback;
        }

        static string[] ToArray(IReadOnlyList<string> values) {
            var array = new string[values.Count];
            for (int i = 0; i < values.Count; i++) array[i] = values[i];
            return array;
        }
    }

    /// <summary>
    /// Classifies an edited document against the previously committed document into
    /// <see cref="StationDocumentEditKind.DayOnly"/>, <see cref="StationDocumentEditKind.Cosmetic"/>,
    /// or <see cref="StationDocumentEditKind.Structural"/> (<c>populationEdit.ts</c>,
    /// <c>cosmeticEdit.ts</c>, <c>decorInert.ts</c>, <c>finishes.ts</c>). Fails closed to
    /// <see cref="StationDocumentEditKind.Structural"/> on any unclassified simulation input.
    /// </summary>
    public static class StationEditClassifier {
        static readonly HashSet<string> InertModuleTypes = new HashSet<string>(StringComparer.Ordinal) {
            "urinal", "mirror", "tactile", "floor-mark", "billboard", "calligraphy", "linemap",
            "sign", "tv", "monitor", "clock", "cctv", "light", "vent", "traffic-light", "street-lamp", "rail-signal",
            "guidepost", "parked-vehicle", "busstop", "bin",
            "extinguisher", "exit-light", "sidewalk", "lawn", "tree", "building", "tunnel-fixture",
        };

        static readonly HashSet<string> KnownRootKeys = new HashSet<string>(StringComparer.Ordinal) {
            "format", "formatVersion", "gameVersion", "savedAt",
            "name", "nameEn", "city", "cityStyle", "skyStyle", "seed", "levelBase", "storeyHeight",
            "day", "service", "peaks", "demand", "calendar", "static",
        };

        static readonly HashSet<string> CosmeticLineKeys = new HashSet<string>(StringComparer.Ordinal) {
            "name", "nameEn", "color", "colour",
            "upTerminus", "downTerminus", "upTerminusEn", "downTerminusEn",
            "upNextStation", "upNextStationEn", "downNextStation", "downNextStationEn",
        };

        static readonly HashSet<string> ServiceOrCosmeticLineKeys = new HashSet<string>(StringComparer.Ordinal) {
            "name", "nameEn", "color", "colour",
            "upTerminus", "downTerminus", "upTerminusEn", "downTerminusEn",
            "upNextStation", "upNextStationEn", "downNextStation", "downNextStationEn",
            "headwayProfile", "alightPerTrain",
        };

        public static bool IsSimInertDecorModule(StationModuleRecord module) {
            if (module == null) return false;
            if (string.Equals(module.Type, "hanger", StringComparison.Ordinal)) {
                return string.Equals(module.Config.Text("mount"), "roof", StringComparison.Ordinal);
            }
            if (module.Type == "desk") return module.Config.Text("variant") != "screening";
            if (string.Equals(module.Type, "psd-end", StringComparison.Ordinal)) {
                return string.Equals(module.Config.Text("variant"), "cover", StringComparison.Ordinal);
            }
            if (string.Equals(module.Type, "glass", StringComparison.Ordinal)) {
                return !StationFootprints.GlassStandsOnFloor(module.Config);
            }
            return InertModuleTypes.Contains(module.Type ?? "");
        }

        public static StationDocumentEditKind ClassifyLocal(StationReadResult before, StationReadResult after) {
            using var editSample = StationEditProfiling.Measure("StationEdit.ClassifyLocal");
            if (before == null || after == null || !ReferenceEquals(after.LocalParent, before) || after.LocalDelta == null)
                return Classify(before?.Document, after?.Document);
            if (before.Document.Seed != after.Document.Seed ||
                before.Document.LevelBase != after.Document.LevelBase ||
                before.Document.StoreyHeight != after.Document.StoreyHeight) {
                return StationDocumentEditKind.Structural;
            }
            if (!SameExtraRootTrees(before.Envelope, after.Envelope)) return StationDocumentEditKind.Structural;
            bool lineServiceChanged = false;
            if (!SameLinesExact(before.Document.Lines, after.Document.Lines)) {
                if (SameLinesPresentationOnly(before.Document.Lines, after.Document.Lines) ||
                    SameLinesExceptUnused(before.Document, after.Document)) {
                    // Purely cosmetic line metadata or adding/removing an empty unused line.
                } else if (SameLinesServiceOrCosmeticOnly(before.Document.Lines, after.Document.Lines)) {
                    lineServiceChanged = true;
                } else {
                    return StationDocumentEditKind.Structural;
                }
            }
            var delta = after.LocalDelta;
            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var module = before.Index.GetModule(delta.RemovedModules[i]);
                StationEditTrace.AddScanned(1);
                if (module != null && !IsSimInertDecorModule(module)) return StationDocumentEditKind.Structural;
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var module = delta.ChangedModules[i];
                var old = before.Index.GetModule(module.Id);
                StationEditTrace.AddScanned(1);
                if (old != null &&
                    string.Equals(old.Type, "exit", StringComparison.Ordinal) &&
                    string.Equals(module.Type, "exit", StringComparison.Ordinal) &&
                    SameExitExceptSettings(old.RawJson, module.RawJson)) {
                    continue;
                }
                if (!IsSimInertDecorModule(module) || (old != null && !IsSimInertDecorModule(old))) return StationDocumentEditKind.Structural;
            }
            if (delta.RemovedCells.Count > 0) return StationDocumentEditKind.Structural;
            for (int i = 0; i < delta.ChangedCells.Count; i++) {
                var nextCell = delta.ChangedCells[i];
                var oldCell = before.Index.GetCell(nextCell.Key);
                StationEditTrace.AddScanned(1);
                if (oldCell == null || !IsCellChangeCosmetic(oldCell, nextCell)) return StationDocumentEditKind.Structural;
            }
            before.Index.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out var x0, out var y0, out var x1, out var y1);
            after.Index.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out var nx0, out var ny0, out var nx1, out var ny1);
            if (x0 != nx0 || y0 != ny0 || x1 != nx1 || y1 != ny1) return StationDocumentEditKind.Structural;
            return lineServiceChanged ? StationDocumentEditKind.DayOnly : StationDocumentEditKind.Cosmetic;
        }

        public static StationDocumentEditKind Classify(StationDocument before, StationDocument after) =>
            ClassifyCore(before, after, before != null && after != null && SameExtraRootMetadata(before, after));

        static bool SameExtraRootMetadata(StationDocument before, StationDocument after) {
            if (before.RawRootJson != null && after.RawRootJson != null) {
                if (string.Equals(before.RawRootJson, after.RawRootJson, StringComparison.Ordinal)) return true;
                return SameExtraRootFields(before.RawRootJson, after.RawRootJson);
            }
            return SameExtraRootFields(before.NormalizedJson, after.NormalizedJson);
        }

        static StationDocumentEditKind ClassifyCore(StationDocument before, StationDocument after, bool extraRootsEqual) {
            if (before == null || after == null) return StationDocumentEditKind.Structural;
            if (before.Seed != after.Seed ||
                before.LevelBase != after.LevelBase ||
                before.StoreyHeight != after.StoreyHeight) {
                return StationDocumentEditKind.Structural;
            }
            if (!extraRootsEqual) {
                return StationDocumentEditKind.Structural;
            }

            var beforeDay = StationSessionProjection.Day(before.Day);
            var afterDay = StationSessionProjection.Day(after.Day);
            bool dayChanged = !DayEquals(beforeDay, afterDay);

            bool cellsExact = SameCellsExact(before.Cells, after.Cells);
            bool cellsCosmetic = cellsExact || (!dayChanged && SameCellsCosmetic(before.Cells, after.Cells));
            if (!cellsCosmetic) return StationDocumentEditKind.Structural;

            bool linesExact = SameLinesExact(before.Lines, after.Lines);
            bool linesCosmetic = linesExact || SameLinesPresentationOnly(before.Lines, after.Lines) || SameLinesExceptUnused(before, after);
            bool linesServiceOnly = !linesCosmetic && SameLinesServiceOrCosmeticOnly(before.Lines, after.Lines);
            if (!linesCosmetic && !linesServiceOnly) return StationDocumentEditKind.Structural;

            bool modulesExact = SameModulesExact(before.Modules, after.Modules);
            bool modulesExitLabelsOnly = modulesExact || SameModulesExitNamesOnly(before.Modules, after.Modules);
            bool modulesInertOnly = false;
            if (!modulesExitLabelsOnly && !dayChanged && !linesServiceOnly && cellsExact && linesExact &&
                string.Equals(before.Name, after.Name, StringComparison.Ordinal) &&
                string.Equals(before.NameEn, after.NameEn, StringComparison.Ordinal)) {
                modulesInertOnly = IsSimInertModuleEdit(before, after);
            }
            if (!modulesExitLabelsOnly && !modulesInertOnly) {
                return StationDocumentEditKind.Structural;
            }

            if (dayChanged || linesServiceOnly) {
                return cellsExact && modulesExitLabelsOnly
                    ? StationDocumentEditKind.DayOnly
                    : StationDocumentEditKind.Structural;
            }
            return StationDocumentEditKind.Cosmetic;
        }

        static bool SameExtraRootFields(string beforeJson, string afterJson) {
            if (string.Equals(beforeJson, afterJson, StringComparison.Ordinal)) return true;
            try {
                var a = string.IsNullOrEmpty(beforeJson) ? new JObject() : JObject.Parse(beforeJson);
                var b = string.IsNullOrEmpty(afterJson) ? new JObject() : JObject.Parse(afterJson);
                return SameExtraRootTrees(a, b);
            } catch (Exception) {
                return false;
            }
        }

        static bool SameExtraRootTrees(JObject a, JObject b) {
            if (a == null || b == null) return false;
            foreach (var prop in a.Properties()) {
                if (KnownRootKeys.Contains(prop.Name)) continue;
                if (!JToken.DeepEquals(prop.Value, b[prop.Name])) return false;
            }
            foreach (var prop in b.Properties()) {
                if (KnownRootKeys.Contains(prop.Name)) continue;
                if (!JToken.DeepEquals(a[prop.Name], prop.Value)) return false;
            }
            return true;
        }

        static bool DayEquals(StationDayData a, StationDayData b) {
            if (a.Service.From != b.Service.From || a.Service.To != b.Service.To) return false;
            if (a.Peaks.Early.From != b.Peaks.Early.From || a.Peaks.Early.To != b.Peaks.Early.To) return false;
            if (a.Peaks.Late.From != b.Peaks.Late.From || a.Peaks.Late.To != b.Peaks.Late.To) return false;
            if (a.Demand.Workday.AmPeak != b.Demand.Workday.AmPeak ||
                a.Demand.Workday.PmPeak != b.Demand.Workday.PmPeak ||
                a.Demand.Workday.Sharpness != b.Demand.Workday.Sharpness) return false;
            if (a.Demand.Offday.AmPeak != b.Demand.Offday.AmPeak ||
                a.Demand.Offday.PmPeak != b.Demand.Offday.PmPeak ||
                a.Demand.Offday.Sharpness != b.Demand.Offday.Sharpness) return false;
            if (a.Calendar.Epoch != b.Calendar.Epoch) return false;
            var ha = a.Calendar.Holidays ?? Array.Empty<string>();
            var hb = b.Calendar.Holidays ?? Array.Empty<string>();
            if (ha.Length != hb.Length) return false;
            for (int i = 0; i < ha.Length; i++) {
                if (!string.Equals(ha[i], hb[i], StringComparison.Ordinal)) return false;
            }
            return true;
        }

        static bool SameCellsExact(IReadOnlyList<StationCellRecord> a, IReadOnlyList<StationCellRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!SameCellExact(a[i], b[i])) return false;
            }
            return true;
        }

        static bool SameCellExact(StationCellRecord a, StationCellRecord b) {
            if (ReferenceEquals(a, b)) return true;
            if (a.X != b.X || a.Y != b.Y || a.Z != b.Z) return false;
            if (!string.Equals(a.Shape, b.Shape, StringComparison.Ordinal)) return false;
            if (!string.Equals(a.Fill, b.Fill, StringComparison.Ordinal)) return false;
            if (!string.Equals(a.Zone, b.Zone, StringComparison.Ordinal)) return false;
            if (!string.Equals(a.Room, b.Room, StringComparison.Ordinal)) return false;
            if (!SameStringList(a.Tags, b.Tags)) return false;
            if (a.Finish.Count != b.Finish.Count) return false;
            foreach (var kv in a.Finish) {
                if (!b.Finish.TryGetValue(kv.Key, out string bv) || !string.Equals(kv.Value, bv, StringComparison.Ordinal)) {
                    return false;
                }
            }
            if (!string.Equals(a.RawJson, b.RawJson, StringComparison.Ordinal)) {
                return SameJsonExcept(a.RawJson, b.RawJson, null);
            }
            return true;
        }

        static bool SameCellsCosmetic(IReadOnlyList<StationCellRecord> a, IReadOnlyList<StationCellRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!IsCellChangeCosmetic(a[i], b[i])) return false;
            }
            return true;
        }

        static bool IsCellChangeCosmetic(StationCellRecord oldCell, StationCellRecord nextCell) {
            if (SameCellExact(oldCell, nextCell)) return true;
            if (oldCell.X != nextCell.X || oldCell.Y != nextCell.Y || oldCell.Z != nextCell.Z) return false;
            if (!string.Equals(oldCell.Shape, nextCell.Shape, StringComparison.Ordinal)) return false;
            if (!string.Equals(oldCell.Fill, nextCell.Fill, StringComparison.Ordinal)) return false;
            if (!string.Equals(oldCell.Zone, nextCell.Zone, StringComparison.Ordinal)) return false;
            if (!string.Equals(oldCell.Room, nextCell.Room, StringComparison.Ordinal)) return false;
            if (!SameStringList(oldCell.Tags, nextCell.Tags)) return false;
            if (!SameJsonExcept(oldCell.RawJson, nextCell.RawJson, new HashSet<string>(StringComparer.Ordinal) { "finish" })) {
                return false;
            }
            string oldTop = string.IsNullOrEmpty(oldCell.FinishTop) ? "floor.concrete" : oldCell.FinishTop;
            string nextTop = string.IsNullOrEmpty(nextCell.FinishTop) ? "floor.concrete" : nextCell.FinishTop;
            string oldBase = StationSessionProjection.BaseFinishId(oldTop);
            string nextBase = StationSessionProjection.BaseFinishId(nextTop);
            if (!StationSessionProjection.IsKnownStockFinish(oldBase) ||
                !StationSessionProjection.IsKnownStockFinish(nextBase)) {
                if (!string.Equals(oldTop, nextTop, StringComparison.Ordinal)) return false;
            }
            StationSessionProjection.TopFinishBehaviour(oldTop, out double oldSpeed, out bool oldCover, out bool oldTrack);
            StationSessionProjection.TopFinishBehaviour(nextTop, out double nextSpeed, out bool nextCover, out bool nextTrack);
            return oldSpeed == nextSpeed && oldCover == nextCover && oldTrack == nextTrack;
        }

        static bool SameLinesExact(IReadOnlyList<StationLineRecord> a, IReadOnlyList<StationLineRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!string.Equals(a[i].RawJson, b[i].RawJson, StringComparison.Ordinal) &&
                    !SameJsonExcept(a[i].RawJson, b[i].RawJson, null)) {
                    return false;
                }
            }
            return true;
        }

        static bool SameLinesPresentationOnly(IReadOnlyList<StationLineRecord> a, IReadOnlyList<StationLineRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                var la = a[i];
                var lb = b[i];
                if (!string.Equals(la.Id, lb.Id, StringComparison.Ordinal)) return false;
                if (!string.Equals(la.Stock, lb.Stock, StringComparison.Ordinal)) return false;
                if (la.Cars != lb.Cars) return false;
                if (!string.Equals(la.Power, lb.Power, StringComparison.Ordinal)) return false;
                if (!string.Equals(la.Psd, lb.Psd, StringComparison.Ordinal)) return false;
                if (!string.Equals(la.Direction, lb.Direction, StringComparison.Ordinal)) return false;
                if (!SameJsonExcept(la.RawJson, lb.RawJson, CosmeticLineKeys)) return false;
            }
            return true;
        }

        static bool SameLinesServiceOrCosmeticOnly(IReadOnlyList<StationLineRecord> a, IReadOnlyList<StationLineRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                var la = a[i];
                var lb = b[i];
                if (!string.Equals(la.Id, lb.Id, StringComparison.Ordinal)) return false;
                if (!string.Equals(la.Stock, lb.Stock, StringComparison.Ordinal)) return false;
                if (la.Cars != lb.Cars) return false;
                if (!string.Equals(la.Power, lb.Power, StringComparison.Ordinal)) return false;
                if (!string.Equals(la.Psd, lb.Psd, StringComparison.Ordinal)) return false;
                if (!string.Equals(la.Direction, lb.Direction, StringComparison.Ordinal)) return false;
                if (!SameJsonExcept(la.RawJson, lb.RawJson, ServiceOrCosmeticLineKeys)) return false;
            }
            return true;
        }

        static bool SameLinesExceptUnused(StationDocument before, StationDocument after) {
            var beforeById = new Dictionary<string, StationLineRecord>(StringComparer.Ordinal);
            for (int i = 0; i < before.Lines.Count; i++) beforeById[before.Lines[i].Id] = before.Lines[i];
            var afterById = new Dictionary<string, StationLineRecord>(StringComparer.Ordinal);
            for (int i = 0; i < after.Lines.Count; i++) afterById[after.Lines[i].Id] = after.Lines[i];
            var usedLines = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < before.Modules.Count; i++) {
                var m = before.Modules[i];
                if (m.Type == "track" || m.Type == "platform-edge") {
                    string lid = m.Config.Text("line");
                    if (!string.IsNullOrEmpty(lid)) usedLines.Add(lid);
                }
            }
            for (int i = 0; i < after.Modules.Count; i++) {
                var m = after.Modules[i];
                if (m.Type == "track" || m.Type == "platform-edge") {
                    string lid = m.Config.Text("line");
                    if (!string.IsNullOrEmpty(lid)) usedLines.Add(lid);
                }
            }
            foreach (var kv in beforeById) {
                if (!afterById.TryGetValue(kv.Key, out var next)) {
                    if (usedLines.Contains(kv.Key)) return false;
                    continue;
                }
                if (!string.Equals(kv.Value.Stock, next.Stock, StringComparison.Ordinal) ||
                    kv.Value.Cars != next.Cars ||
                    !string.Equals(kv.Value.Power, next.Power, StringComparison.Ordinal) ||
                    !string.Equals(kv.Value.Psd, next.Psd, StringComparison.Ordinal) ||
                    !string.Equals(kv.Value.Direction, next.Direction, StringComparison.Ordinal) ||
                    !SameJsonExcept(kv.Value.RawJson, next.RawJson, CosmeticLineKeys)) {
                    return false;
                }
            }
            foreach (var kv in afterById) {
                if (!beforeById.ContainsKey(kv.Key) && usedLines.Contains(kv.Key)) return false;
            }
            return true;
        }

        static bool SameModulesExact(IReadOnlyList<StationModuleRecord> a, IReadOnlyList<StationModuleRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!SameModuleExact(a[i], b[i])) return false;
            }
            return true;
        }

        static bool SameModuleExact(StationModuleRecord a, StationModuleRecord b) {
            if (ReferenceEquals(a, b)) return true;
            if (!string.Equals(a.Id, b.Id, StringComparison.Ordinal)) return false;
            if (!string.Equals(a.Type, b.Type, StringComparison.Ordinal)) return false;
            if (a.X != b.X || a.Y != b.Y || a.Z != b.Z || a.ExactZ != b.ExactZ) return false;
            if (a.Rotation != b.Rotation || a.Width != b.Width || a.Depth != b.Depth || a.Height != b.Height) return false;
            if (a.CeilingAnchored != b.CeilingAnchored) return false;
            if (a.From != b.From || a.To != b.To) return false;
            if (!SameStringList(a.Tags, b.Tags)) return false;
            if (!string.Equals(a.RawJson, b.RawJson, StringComparison.Ordinal)) {
                return SameJsonExcept(a.RawJson, b.RawJson, null);
            }
            return true;
        }

        static bool SameModulesExitNamesOnly(IReadOnlyList<StationModuleRecord> a, IReadOnlyList<StationModuleRecord> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                var ma = a[i];
                var mb = b[i];
                if (SameModuleExact(ma, mb)) continue;
                if (!string.Equals(ma.Type, "exit", StringComparison.Ordinal) ||
                    !string.Equals(mb.Type, "exit", StringComparison.Ordinal)) {
                    return false;
                }
                if (!SameExitExceptSettings(ma.RawJson, mb.RawJson)) return false;
            }
            return true;
        }

        internal static bool SameExitExceptSettings(string beforeRaw, string afterRaw, bool allowName = true) {
            try {
                var a = JObject.Parse(beforeRaw);
                var b = JObject.Parse(afterRaw);
                var cfgA = a["cfg"] as JObject != null ? (JObject)a["cfg"].DeepClone() : new JObject();
                var cfgB = b["cfg"] as JObject != null ? (JObject)b["cfg"].DeepClone() : new JObject();
                if (allowName) {
                    cfgA.Remove("name");
                    cfgB.Remove("name");
                }
                cfgA.Remove("inRate");
                cfgB.Remove("inRate");
                cfgA.Remove("open");
                cfgB.Remove("open");
                var rootA = (JObject)a.DeepClone();
                var rootB = (JObject)b.DeepClone();
                rootA["cfg"] = cfgA;
                rootB["cfg"] = cfgB;
                return JToken.DeepEquals(rootA, rootB);
            } catch (Exception) {
                return false;
            }
        }

        static bool IsSimInertModuleEdit(StationDocument before, StationDocument after) {
            var afterById = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
            for (int i = 0; i < after.Modules.Count; i++) {
                var mod = after.Modules[i];
                if (string.IsNullOrEmpty(mod.Id) || afterById.ContainsKey(mod.Id)) return false;
                afterById[mod.Id] = mod;
            }
            bool changed = false;
            for (int i = 0; i < before.Modules.Count; i++) {
                var oldMod = before.Modules[i];
                if (!afterById.TryGetValue(oldMod.Id, out StationModuleRecord nextMod)) {
                    if (!IsSimInertDecorModule(oldMod)) return false;
                    changed = true;
                    continue;
                }
                afterById.Remove(nextMod.Id);
                if (SameModuleExact(oldMod, nextMod)) continue;
                if (!IsSimInertDecorModule(oldMod) || !IsSimInertDecorModule(nextMod)) return false;
                changed = true;
            }
            foreach (var added in afterById.Values) {
                if (!IsSimInertDecorModule(added)) return false;
                changed = true;
            }
            if (!changed) return true;
            GroundWindow(before, out int bx0, out int by0, out int bx1, out int by1);
            GroundWindow(after, out int ax0, out int ay0, out int ax1, out int ay1);
            return bx0 == ax0 && by0 == ay0 && bx1 == ax1 && by1 == ay1;
        }

        internal static void GroundWindow(StationDocument doc, out int x0, out int y0, out int x1, out int y1) {
            StationIndex.ComputePaddedGroundWindow(doc, StationIndex.DefaultGroundMargin, out x0, out y0, out x1, out y1);
        }

        static bool SameJsonExcept(string beforeRaw, string afterRaw, HashSet<string> ignoredKeys) {
            if (string.IsNullOrEmpty(beforeRaw) || string.IsNullOrEmpty(afterRaw)) return false;
            try {
                var a = JObject.Parse(beforeRaw);
                var b = JObject.Parse(afterRaw);
                if (ignoredKeys != null) {
                    foreach (string key in ignoredKeys) {
                        a.Remove(key);
                        b.Remove(key);
                    }
                }
                return JToken.DeepEquals(a, b);
            } catch (Exception) {
                return false;
            }
        }

        static bool SameStringList(IReadOnlyList<string> a, IReadOnlyList<string> b) {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!string.Equals(a[i], b[i], StringComparison.Ordinal)) return false;
            }
            return true;
        }
    }
}
