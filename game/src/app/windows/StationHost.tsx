import { createContext, useContext } from 'react'
import type { ExampleStationId } from '../../data/exampleStationIds.ts'
import type { UpscalingMode } from '../../render/upscaling.ts'

export type ModelDetailProfile = 'ultra' | 'high' | 'balanced' | 'low'
export type ModelDetailSetting = ModelDetailProfile | 'auto'
export const MODEL_DETAIL_SETTINGS: readonly ModelDetailSetting[] = ['auto', 'low', 'balanced', 'high', 'ultra']

export type AntiAliasingMode = 'off' | 'fxaa' | 'smaa' | 'msaa2' | 'msaa4'
export type AntiAliasingSetting = AntiAliasingMode | 'auto'
export const ANTI_ALIASING_MODES: readonly AntiAliasingMode[] = ['off', 'fxaa', 'smaa', 'msaa2', 'msaa4']
export const ANTI_ALIASING_SETTINGS: readonly AntiAliasingSetting[] = ['auto', 'off', 'fxaa', 'smaa', 'msaa2', 'msaa4']

export interface ModelDetailState {
  setting: ModelDetailSetting
  resolved: ModelDetailProfile
  autoResolved?: ModelDetailProfile
}

export interface AntiAliasingState {
  setting: AntiAliasingSetting
  resolved: AntiAliasingMode
  autoResolved?: AntiAliasingMode
}

/**
 * The station runtime that owns the document. In the Three/TS app there is no
 * host: the store itself is the document owner, and every control keeps its
 * existing `useStore` path. In the Unity player the host is the C# station
 * session, so New, the example menu, file Open and Save must ask it instead of
 * mutating the React store — the committed revision lives in C# (`11 A6`).
 */
export interface StationHost {
  newStation(): void
  openDemo(id: ExampleStationId): void
  openSave(text: string): void
  save(): void
  /** True when running inside the native desktop Unity executable/Editor overlay rather than a web browser. */
  desktop?: boolean
  modelDetail?(profile?: ModelDetailSetting): Promise<ModelDetailState>
  upscaling?(mode?: UpscalingMode): Promise<UpscalingMode>
  antialiasing?(mode?: AntiAliasingSetting): Promise<AntiAliasingState>
  /** Desktop Unity player hook to open the interactive benchmark route in-place. */
  openBenchmark?(): void
  /** Unity shell hook to return from the active station to the Start Screen (with save-first confirmation). */
  returnToStartScreen?(): void
  /** Authoritative undo/redo driven by the C# edit history when the host owns the document. */
  undo?(): void
  redo?(): void
  getHistory?(): { canUndo: boolean; canRedo: boolean }
  subscribeHistory?(listener: () => void): () => void
  /** An edit the host does not implement yet: shown, not attempted. */
  unsupported?(feature: string): void
}

const StationHostContext = createContext<StationHost | null>(null)

export const StationHostProvider = StationHostContext.Provider

export function useStationHost(): StationHost | null {
  return useContext(StationHostContext)
}
