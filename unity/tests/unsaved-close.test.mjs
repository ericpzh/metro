import test from 'node:test'
import assert from 'node:assert/strict'
import { readHostUnsaved, stationBridge } from '../../game/src/unity-web/stationBridge.ts'
import { attachUnsavedBeforeUnload } from '../../game/src/unity-web/unsavedClose.ts'

function fakeWindow() {
  const listeners = new Map()
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) ?? []) fn(event)
    },
  }
}

test('stationBridge tracks authoritative unsaved state across commit, ack, and closePrompt', () => {
  const sent = []
  stationBridge.register({
    SendMessage(_obj, _method, json) { sent.push(JSON.parse(json)) },
  })
  const prompts = []
  const offPrompt = stationBridge.onClosePrompt(open => prompts.push(open))
  try {
    const sid = stationBridge.getSnapshot().sessionId
    assert.equal(readHostUnsaved(stationBridge.getSnapshot()), false)

    // Initial commit is clean.
    stationBridge.receive(JSON.stringify({
      schemaVersion: 2,
      kind: 'commit',
      id: 'c-load',
      sessionId: sid,
      revision: 1,
      accepted: true,
      code: null,
      payload: {
        stationEpoch: 1,
        sourceId: 'zoo',
        unsaved: false,
      },
    }))
    assert.equal(readHostUnsaved(stationBridge.getSnapshot()), false)

    // Edit commit marks unsaved true.
    stationBridge.receive(JSON.stringify({
      schemaVersion: 2,
      kind: 'commit',
      id: 'c-edit',
      sessionId: sid,
      revision: 2,
      accepted: true,
      code: null,
      payload: {
        stationEpoch: 1,
        sourceId: 'zoo',
        unsaved: true,
      },
    }))
    assert.equal(readHostUnsaved(stationBridge.getSnapshot()), true)

    // Out-of-band closePrompt for active session is delivered; stale session is ignored.
    stationBridge.receive(JSON.stringify({
      schemaVersion: 2,
      kind: 'closePrompt',
      sessionId: 'stale-session',
      payload: { open: true },
    }))
    assert.deepEqual(prompts, [])

    stationBridge.receive(JSON.stringify({
      schemaVersion: 2,
      kind: 'closePrompt',
      sessionId: sid,
      payload: { open: true, unsaved: true },
    }))
    assert.deepEqual(prompts, [true])

    // station.save ack folds unsaved: false immediately into snapshot state.
    stationBridge.receive(JSON.stringify({
      schemaVersion: 2,
      kind: 'ack',
      id: 'c-save',
      sessionId: sid,
      revision: 2,
      accepted: true,
      code: 'ok',
      payload: { revision: 2, unsaved: false },
    }))
    assert.equal(readHostUnsaved(stationBridge.getSnapshot()), false)
  } finally {
    offPrompt()
    stationBridge.unregister()
  }
})

test('attachUnsavedBeforeUnload warns on browser close only when enabled and unsaved', () => {
  const win = fakeWindow()
  let unsaved = false
  const detach = attachUnsavedBeforeUnload({
    enabled: true,
    isUnsaved: () => unsaved,
    windowTarget: win,
  })
  assert.equal(win.listenerCount('beforeunload'), 1)

  const cleanEvent = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true } }
  win.dispatch('beforeunload', cleanEvent)
  assert.equal(cleanEvent.prevented, false)
  assert.equal(cleanEvent.returnValue, undefined)

  unsaved = true
  const dirtyEvent = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true } }
  win.dispatch('beforeunload', dirtyEvent)
  assert.equal(dirtyEvent.prevented, true)
  assert.equal(dirtyEvent.returnValue, '')

  detach()
  assert.equal(win.listenerCount('beforeunload'), 0)

  // Disabled mode (desktop overlay / benchmark) attaches nothing.
  const detachDisabled = attachUnsavedBeforeUnload({
    enabled: false,
    isUnsaved: () => true,
    windowTarget: win,
  })
  assert.equal(win.listenerCount('beforeunload'), 0)
  detachDisabled()
})
