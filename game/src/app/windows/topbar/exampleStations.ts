import { useStore } from '../../store.ts'
import { EXAMPLE_STATION_META } from './exampleStationMeta.ts'

// Each example owns its preview and loader so adding a station does not change
// the selection menu or the top-bar button (§9.2).
export const EXAMPLE_STATIONS = [
  {
    ...EXAMPLE_STATION_META[0]!,
    load: (): void => useStore.getState().loadReference(),
  },
  {
    ...EXAMPLE_STATION_META[1]!,
    load: (): void => useStore.getState().loadReference('tanwei'),
  },
  {
    ...EXAMPLE_STATION_META[2]!,
    load: (): void => useStore.getState().loadReference('tianhe'),
  },
] as const
