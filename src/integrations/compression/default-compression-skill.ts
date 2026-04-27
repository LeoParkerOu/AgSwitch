import type { Message } from "../../core/types/memory"
import type { MilestoneEntry } from "../../core/types/history"
import type { CompressionJob } from "../../core/types/job"
import type { MessageRange } from "../../core/types/memory"

export function buildRawToMilestonePrompt(messages: Message[]): string {
  return [
    "Summarize the following raw project conversation into one milestone.",
    "Keep the summary concise, factual, and implementation-oriented.",
    "When an important event matters, mention the relevant message id directly in the summary when possible.",
    "If one important event spans multiple consecutive messages, write it as a compact message range like 101-108.",
    "If attached or referenced files matter, include their file paths in the summary.",
    "",
    ...messages.map(formatMessageForCompression),
  ].join("\n")
}

export function buildMilestonesToProgressionPrompt(milestones: MilestoneEntry[]): string {
  return [
    "Summarize the following milestones into one higher-level progression.",
    "Keep the output focused on project evolution and major decisions.",
    "When an important event matters, mention the relevant message id or message range directly in the summary when possible.",
    "Prefer compact message ranges like 101-108 instead of long id lists.",
    "If files are central to the event, include their file paths in the summary.",
    "",
    ...milestones.map(
      (milestone) =>
        `[${milestone.id} | messages ${formatMessageRanges(milestone.sourceMessageRanges)}] ${milestone.title}\n${milestone.summary}`
    ),
  ].join("\n")
}

export function buildCompressionSystemPrompt(job: CompressionJob): string {
  return `Compression job type: ${job.type}. Produce a short title and a compact summary.`
}

function formatMessageForCompression(message: Message): string {
  const attachmentPaths = getMessageAttachmentPaths(message)
  const lines = [`[message ${message.id}] ${message.role}: ${message.content}`]
  if (attachmentPaths.length > 0) {
    lines.push(`attachments: ${attachmentPaths.join(", ")}`)
  }
  return lines.join("\n")
}

function getMessageAttachmentPaths(message: Message): string[] {
  const attachments = message.meta?.attachments
  if (!Array.isArray(attachments)) {
    return []
  }

  return attachments
    .map((attachment) =>
      attachment && typeof attachment === "object" && "path" in attachment
        ? String((attachment as { path?: unknown }).path || "").trim()
        : ""
    )
    .filter((path) => path.length > 0)
}

function formatMessageRanges(ranges: MessageRange[]): string {
  return ranges
    .map((range) =>
      range.startMessageId === range.endMessageId
        ? String(range.startMessageId)
        : `${range.startMessageId}-${range.endMessageId}`
    )
    .join(", ")
}
