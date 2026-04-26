export function createPrefixedId(prefix: string, numericId: number): string {
  return `${prefix}_${numericId.toString().padStart(6, "0")}`
}

let runtimeSequence = 0

export function createRuntimePrefixedId(prefix: string): string {
  runtimeSequence = (runtimeSequence + 1) % 1000
  const numericId = (Date.now() % 1_000_000) * 1_000 + runtimeSequence
  return createPrefixedId(prefix, numericId)
}
