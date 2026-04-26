export const LOAD_LAYER_ORDER = [
  "progression",
  "background",
  "event",
  "milestone",
  "raw",
] as const

export type LoadLayer = (typeof LOAD_LAYER_ORDER)[number]
