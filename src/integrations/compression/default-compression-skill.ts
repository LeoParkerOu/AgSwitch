import type { Message } from "../../core/types/memory"
import type { MilestoneEntry } from "../../core/types/history"
import type { CompressionJob } from "../../core/types/job"

export function buildRawToMilestonePrompt(messages: Message[]): string {
  return [
    "Summarize the following raw project conversation into one milestone.",
    "Keep the summary concise, factual, and implementation-oriented.",
    "",
    ...messages.map((message) => `[${message.id}] ${message.role}: ${message.content}`),
  ].join("\n")
}

export function buildMilestonesToProgressionPrompt(milestones: MilestoneEntry[]): string {
  return [
    "Summarize the following milestones into one higher-level progression.",
    "Keep the output focused on project evolution and major decisions.",
    "",
    ...milestones.map(
      (milestone) => `[${milestone.id}] ${milestone.title}\n${milestone.summary}`
    ),
  ].join("\n")
}

export function buildCompressionSystemPrompt(job: CompressionJob): string {
  return `Compression job type: ${job.type}. Produce a short title and a compact summary.`
}
