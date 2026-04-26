import type { BridgeExecutor } from "./bridge-executor"

export class BridgeExecutorRegistry {
  private readonly executors = new Map<string, BridgeExecutor>()

  public register(executorId: string, executor: BridgeExecutor): void {
    this.executors.set(executorId, executor)
  }

  public get(executorId: string): BridgeExecutor {
    const executor = this.executors.get(executorId)
    if (!executor) {
      throw new Error(`Bridge executor not found: ${executorId}`)
    }

    return executor
  }
}
