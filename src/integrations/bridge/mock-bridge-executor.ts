import type {
  BridgeExecutionRequest,
  BridgeExecutionResponse,
  BridgeExecutor,
} from "./bridge-executor"

export class MockBridgeExecutor implements BridgeExecutor {
  public async executeTask(request: BridgeExecutionRequest): Promise<BridgeExecutionResponse> {
    const recentMessages = request.task.context.rawMessages
      .slice(-3)
      .map((message) => message.content)
      .join(" | ")

    const background = request.task.context.background?.summary ?? "No background provided."

    return {
      status: "completed",
      content: [
        `Mock executor completed task "${request.task.title}".`,
        `Prompt: ${request.task.prompt}`,
        `Background: ${background}`,
        `Recent: ${recentMessages || "No recent raw messages."}`,
      ].join(" "),
    }
  }
}
