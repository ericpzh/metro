export const EXAMPLE_STATION_IDS = ['zoo', 'tanwei', 'tianhe'] as const
export type ExampleStationId = (typeof EXAMPLE_STATION_IDS)[number]
