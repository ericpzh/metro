using System;
using System.Collections.Generic;
using System.Reflection;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.Tests {
    /// <summary>
    /// Deterministic EditMode regressions for Unity unsaved-change tracking,
    /// <c>station.save</c> / <c>app.close.*</c> router commands, outbound close-prompt
    /// publishing, and <see cref="StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges"/>.
    /// </summary>
    public sealed class StationClosePromptTests {
        static readonly MethodInfo HostAwake =
            typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);

        GameObject hostGo;
        StationGameHost host;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationToolSelection.Reset();
            hostGo = new GameObject("ClosePromptTestHost");
            host = hostGo.AddComponent<StationGameHost>();
            HostAwake.Invoke(host, null);
        }

        [TearDown]
        public void TearDown() {
            StationEditSession.Reset();
            StationToolSelection.Reset();
            if (hostGo != null) Object.DestroyImmediate(hostGo);
            hostGo = null;
            host = null;
        }

        static string CommandJson(string type, JObject payload = null, string id = "c-1", string sessionId = "s-close") {
            var cmd = new JObject {
                ["schemaVersion"] = StationCommandRouter.SchemaVersion,
                ["id"] = id,
                ["sessionId"] = sessionId,
                ["type"] = type,
                ["payload"] = payload ?? new JObject(),
            };
            return cmd.ToString(Newtonsoft.Json.Formatting.None);
        }

        void ApplyCellEdit(int x, int y, int z, string cmdId) {
            var patch = new StationCellPatch();
            patch.Add(StationCellWrite.Set(new StationCellKey(x, y, z), isVoid: false));
            Assert.IsTrue(StationEditSession.TryApplyCells(host, patch, "block", cmdId, out var res, out var code),
                $"cell edit {cmdId} should succeed (code={code})");
            Assert.IsTrue(res.Accepted);
        }

        [Test]
        public void FreshLoadIsCleanAndEditsUndoSaveTrackUnsavedState() {
            Assert.IsFalse(host.HasUnsavedChanges, "unloaded host has no unsaved changes");

            var newRes = host.NewStation(new JObject { ["name"] = "Test Station", ["city"] = "guangzhou" });
            Assert.IsTrue(newRes.Accepted);
            Assert.IsFalse(host.HasUnsavedChanges, "fresh NewStation starts clean");
            Assert.AreEqual(false, (bool)host.BuildStatePayload()["unsaved"]);

            // Edit makes the station unsaved.
            ApplyCellEdit(0, 0, 0, "edit-1");
            Assert.IsTrue(host.HasUnsavedChanges, "edit marks station unsaved");
            Assert.AreEqual(true, (bool)host.BuildStatePayload()["unsaved"]);

            // Reading the document via station.save { includeDocument: true } (before file picker confirms) must NOT clear unsaved.
            var readReply = JObject.Parse(host.SendForTest(CommandJson("station.save", new JObject { ["includeDocument"] = true }, id: "c-read")));
            Assert.AreEqual("ack", (string)readReply["kind"]);
            Assert.IsTrue((bool)readReply["payload"]["unsaved"], "includeDocument read-only save must keep unsaved true");
            Assert.IsTrue(host.HasUnsavedChanges);

            // Stale savedRevision must NOT clear unsaved.
            var staleReply = JObject.Parse(host.SendForTest(CommandJson("station.save", new JObject {
                ["markSaved"] = true,
                ["savedRevision"] = host.CurrentRevision - 1,
            }, id: "c-stale")));
            Assert.IsTrue((bool)staleReply["payload"]["unsaved"], "stale savedRevision must not clear unsaved");
            Assert.IsTrue(host.HasUnsavedChanges);

            // Matching savedRevision clears unsaved.
            int savedRev = host.CurrentRevision;
            var saveReply = JObject.Parse(host.SendForTest(CommandJson("station.save", new JObject {
                ["markSaved"] = true,
                ["savedRevision"] = savedRev,
            }, id: "c-save")));
            Assert.AreEqual("ack", (string)saveReply["kind"]);
            Assert.IsFalse((bool)saveReply["payload"]["unsaved"]);
            Assert.IsFalse(host.HasUnsavedChanges, "explicit save marks current revision clean");

            // A second edit makes it unsaved again.
            ApplyCellEdit(1, 0, 0, "edit-2");
            Assert.IsTrue(host.HasUnsavedChanges, "edit after save marks station unsaved");

            // Undoing back to the saved state restores clean status.
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var undoCode), $"undo back to saved: {undoCode}");
            Assert.IsFalse(host.HasUnsavedChanges, "undoing back to the saved state makes station clean again");

            // Undoing past the saved state makes it unsaved (differs from the saved file).
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out undoCode), $"undo past saved: {undoCode}");
            Assert.IsTrue(host.HasUnsavedChanges, "undoing past the saved state marks station unsaved");

            // Redoing back to the saved state makes it clean again.
            Assert.IsTrue(StationEditSession.TryRedo(host, out _, out var redoCode), $"redo to saved: {redoCode}");
            Assert.IsFalse(host.HasUnsavedChanges, "redoing back to saved state restores clean");

            // Redoing past the saved state makes it unsaved again.
            Assert.IsTrue(StationEditSession.TryRedo(host, out _, out redoCode), $"redo past saved: {redoCode}");
            Assert.IsTrue(host.HasUnsavedChanges, "redoing past saved state marks station unsaved");

            // Opening a fresh station resets unsaved to clean.
            var openJson = host.SaveDocument();
            var openRes = host.OpenDocument(openJson, "file");
            Assert.IsTrue(openRes.Accepted);
            Assert.IsFalse(host.HasUnsavedChanges, "opening a saved file starts clean");
        }

        [Test]
        public void ClosePromptPublishingAndAppCloseCommandsWorkEndToEnd() {
            host.NewStation(new JObject { ["name"] = "Close Test", ["city"] = "guangzhou" });
            host.NoteClientSession("s-close");
            ApplyCellEdit(0, 0, 0, "edit-close");

            var outbound = new List<JObject>();
            host.ReplyPublished += raw => outbound.Add(JObject.Parse(raw));

            Assert.IsTrue(host.PublishClosePrompt(true), "PublishClosePrompt reports delivered when listener attached");
            Assert.AreEqual(1, outbound.Count);
            Assert.AreEqual("closePrompt", (string)outbound[0]["kind"]);
            Assert.AreEqual("s-close", (string)outbound[0]["sessionId"]);
            Assert.IsTrue((bool)outbound[0]["payload"]["open"]);
            Assert.IsTrue((bool)outbound[0]["payload"]["unsaved"]);

            int cancelCount = 0;
            int quitCount = 0;
            host.CloseCancelled += () => cancelCount++;
            host.QuitRequested += () => quitCount++;

            var cancelReply = JObject.Parse(host.SendForTest(CommandJson("app.close.cancel", id: "c-cancel")));
            Assert.AreEqual("ack", (string)cancelReply["kind"]);
            Assert.AreEqual(false, (bool)cancelReply["payload"]["open"]);
            Assert.AreEqual(1, cancelCount);
            Assert.AreEqual(0, quitCount);

            var quitReply = JObject.Parse(host.SendForTest(CommandJson("app.close.quit", id: "c-quit")));
            Assert.AreEqual("ack", (string)quitReply["kind"]);
            Assert.AreEqual(true, (bool)quitReply["payload"]["quitting"]);
            Assert.AreEqual(1, cancelCount);
            Assert.AreEqual(1, quitCount);
        }

        [Test]
        public void DesktopQuitGateBlocksOnlyUnsavedInteractiveStandaloneSessions() {
            // Unsaved standalone session with live UI -> block quit and prompt.
            Assert.IsTrue(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(
                quitApproved: false,
                isEditor: false,
                isBatchMode: false,
                isAutomatedTestScene: false,
                isBenchmark: false,
                hasUnsavedChanges: true,
                canShowPrompt: true,
                nativeModalDialogOpen: false));

            // Clean / saved station -> allow immediate close.
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(
                quitApproved: false,
                isEditor: false,
                isBatchMode: false,
                isAutomatedTestScene: false,
                isBenchmark: false,
                hasUnsavedChanges: false,
                canShowPrompt: true,
                nativeModalDialogOpen: false));

            // Already approved (user chose Save & quit or Quit without saving) -> allow close.
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(
                quitApproved: true,
                isEditor: false,
                isBatchMode: false,
                isAutomatedTestScene: false,
                isBenchmark: false,
                hasUnsavedChanges: true,
                canShowPrompt: true,
                nativeModalDialogOpen: false));

            // Never block Editor, batch mode, automated test scenes, or benchmarks.
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(false, true, false, false, false, true, true, false));
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(false, false, true, false, false, true, true, false));
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(false, false, false, true, false, true, true, false));
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(false, false, false, false, true, true, true, false));

            // Never trap the user if the WebView2 UI worker is not available to display the modal.
            Assert.IsFalse(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(false, false, false, false, false, true, false, false));

            // Keep the window alive while a native OS SaveFileDialog is open.
            Assert.IsTrue(StationDesktopUiPresenter.ShouldBlockQuitForUnsavedChanges(false, false, false, false, false, false, false, true));
        }
    }
}
