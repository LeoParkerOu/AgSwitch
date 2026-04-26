export function shouldCreateMilestone(rawEntryCount: number, batchSize: number): boolean {
  return rawEntryCount >= batchSize
}

export function shouldCreateProgression(
  milestoneCount: number,
  progressionThreshold: number
): boolean {
  return milestoneCount >= progressionThreshold * 2
}
