import * as fs from "node:fs"
import * as path from "node:path"
import type * as vscode from "vscode"
import { BackgroundService } from "../services/background-service"
import { AccountService } from "../services/account-service"
import { CliAgentService } from "../services/cli-agent-service"
import { SecretStorageAccountCredentialVault } from "../services/account-credential-vault"
import { SecretStorageCompactionCredentialVault } from "../services/compaction-credential-vault"
import { BridgeExecutionService } from "../services/bridge-execution-service"
import { CompressionSchedulerService } from "../services/compression-scheduler-service"
import { CompressionService } from "../services/compression-service"
import { ConfigService } from "../services/config-service"
import { AgentRuntimeService } from "../services/agent-runtime-service"
import { HistoryService } from "../services/history-service"
import { LoadingService } from "../services/loading-service"
import { MemoryService } from "../services/memory-service"
import { FileBridgeService } from "../services/file-bridge-service"
import { ProjectService } from "../services/project-service"
import { StateService } from "../services/state-service"
import { WindowRuntimeService } from "../services/window-runtime-service"
import { AgentStore } from "../stores/agent-store"
import { AccountStore } from "../stores/account-store"
import { BackgroundStore } from "../stores/background-store"
import { CompressionJobStore } from "../stores/compression-job-store"
import { ConfigStore } from "../stores/config-store"
import { openDatabase, type DatabaseContext } from "../stores/db"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { ProjectStore } from "../stores/project-store"
import { CompressionWorker } from "../workers/compression-worker"
import { MockBridgeExecutor } from "../../integrations/bridge/mock-bridge-executor"
import { BridgeExecutorRegistry } from "../../integrations/bridge/bridge-executor-registry"
import { HttpCompressionClient } from "../../integrations/compression/http-compression-client"
import { repairStoredCliProviderBindings } from "../providers/cli-provider-normalization"

export interface PluginApp {
  database: DatabaseContext
  stores: {
    messages: MessageStore
    history: HistoryStore
    agents: AgentStore
    accounts: AccountStore
    projects: ProjectStore
    backgrounds: BackgroundStore
    jobs: CompressionJobStore
    config: ConfigStore
  }
  services: {
    memory: MemoryService
    accounts: AccountService
    cliAgent: CliAgentService
    fileBridge: FileBridgeService
    bridgeExecution: BridgeExecutionService
    history: HistoryService
    loading: LoadingService
    compression: CompressionService
    compressionScheduler: CompressionSchedulerService
    config: ConfigService
    background: BackgroundService
    project: ProjectService
    agentRuntime: AgentRuntimeService
    state: StateService
    windowRuntime: WindowRuntimeService
  }
  workers: {
    compression: CompressionWorker
  }
  dbPath: string
}

let cachedApp: PluginApp | null = null

export function getOrCreatePluginApp(context: vscode.ExtensionContext): PluginApp {
  if (cachedApp !== null) {
    return cachedApp
  }

  fs.mkdirSync(context.globalStorageUri.fsPath, { recursive: true })
  const dbPath = path.join(context.globalStorageUri.fsPath, "vs-plugin.sqlite")
  const bridgeBaseDir = path.join(context.globalStorageUri.fsPath, "bridges")
  const database = openDatabase(dbPath)

  const messageStore = new MessageStore(database)
  const historyStore = new HistoryStore(database)
  const agentStore = new AgentStore(database)
  const accountStore = new AccountStore(database)
  const projectStore = new ProjectStore(database)
  const backgroundStore = new BackgroundStore(database)
  const compressionJobStore = new CompressionJobStore(database)
  const configStore = new ConfigStore(database)
  repairStoredCliProviderBindings(accountStore, agentStore)
  const accountCredentialVault = new SecretStorageAccountCredentialVault(context.secrets)
  const compactionCredentialVault = new SecretStorageCompactionCredentialVault(context.secrets)

  const accountService = new AccountService(accountStore, accountCredentialVault, agentStore)
  const historyService = new HistoryService(historyStore)
  const compressionClient = new HttpCompressionClient()
  const configService = new ConfigService(configStore, compactionCredentialVault)
  const compressionService = new CompressionService(
    compressionClient,
    messageStore,
    historyStore,
    configStore,
    projectStore,
    accountService,
    compactionCredentialVault,
    configService
  )
  const loadingService = new LoadingService(
    agentStore,
    backgroundStore,
    historyStore,
    messageStore,
    configStore,
    configService
  )
  const memoryService = new MemoryService(messageStore, historyStore, configStore, configService)
  const fileBridgeService = new FileBridgeService(
    bridgeBaseDir,
    loadingService,
    memoryService,
    messageStore,
    historyService
  )
  const bridgeExecutorRegistry = new BridgeExecutorRegistry()
  bridgeExecutorRegistry.register("mock-bridge-executor", new MockBridgeExecutor())
  const bridgeExecutionService = new BridgeExecutionService(
    fileBridgeService,
    configStore,
    bridgeExecutorRegistry
  )
  const compressionSchedulerService = new CompressionSchedulerService(
    historyStore,
    compressionJobStore,
    configStore,
    configService
  )
  const backgroundService = new BackgroundService(backgroundStore)
  const projectService = new ProjectService(
    configStore,
    backgroundStore,
    agentStore,
    historyStore,
    messageStore,
    projectStore,
    accountStore
  )
  const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
  const stateService = new StateService(
    messageStore,
    historyStore,
    agentStore,
    backgroundStore,
    compressionJobStore,
    fileBridgeService,
    configStore,
    projectStore
  )
  const compressionWorker = new CompressionWorker(
    compressionJobStore,
    compressionService,
    historyService
  )
  const cliAgentService = new CliAgentService(
    agentStore,
    messageStore,
    configStore,
    projectStore,
    loadingService,
    memoryService,
    compressionSchedulerService,
    dbPath,
    configService
  )

  const windowRuntimeService = new WindowRuntimeService(
    projectService,
    memoryService,
    compressionSchedulerService,
    compressionWorker,
    agentRuntimeService,
    configService,
    stateService,
    fileBridgeService,
    bridgeExecutionService,
    accountService
  )

  cachedApp = {
    database,
    stores: {
      messages: messageStore,
      history: historyStore,
      agents: agentStore,
      accounts: accountStore,
      projects: projectStore,
      backgrounds: backgroundStore,
      jobs: compressionJobStore,
      config: configStore,
    },
    services: {
      memory: memoryService,
      accounts: accountService,
      cliAgent: cliAgentService,
      fileBridge: fileBridgeService,
      bridgeExecution: bridgeExecutionService,
      history: historyService,
      loading: loadingService,
      compression: compressionService,
      compressionScheduler: compressionSchedulerService,
      config: configService,
      background: backgroundService,
      project: projectService,
      agentRuntime: agentRuntimeService,
      state: stateService,
      windowRuntime: windowRuntimeService,
    },
    workers: {
      compression: compressionWorker,
    },
    dbPath,
  }

  return cachedApp
}
