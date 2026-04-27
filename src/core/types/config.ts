export interface MemoryCompressionProfile {
  profileId: string
  name: string
  model: string
  skillId: string
  promptTemplate?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
}

export interface MemoryCompressionStageConfig {
  enabled: boolean
  skillId: string
  promptTemplate?: string
  // Legacy fields kept so older persisted configs/tests still deserialize cleanly.
  model?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
}

export interface MemoryInjectionConfig {
  promptTemplate?: string
}

export interface CompactionRuntimeConfig {
  enabled: boolean
  targetType: "account" | "direct"
  accountId?: string
  model: string
  provider?: string
  baseUrl?: string
  apiKey?: string
  hasDirectApiKey?: boolean
  disableThinking?: boolean
}

export type AppearanceSkin = "dark" | "light"
export type AppearanceDensity = "comfortable" | "compact"
export type AppearanceFontSize = "small" | "medium" | "large"
export type UiLanguage = "en" | "zh" | "fr" | "es" | "ru"

export interface AppearanceConfig {
  skin: AppearanceSkin
  density: AppearanceDensity
  fontSize: AppearanceFontSize
}

export interface AppearanceOverrideConfig {
  skin?: AppearanceSkin
  density?: AppearanceDensity
  fontSize?: AppearanceFontSize
}

export interface BridgeExecutionConfig {
  executorId: string
  autoIngestResults: boolean
  decisionPolicy: "manual" | "auto_approve" | "auto_reject"
  instanceExecutorIds?: Record<string, string>
  instanceAutoIngestResults?: Record<string, boolean>
  instanceDecisionPolicies?: Record<string, "manual" | "auto_approve" | "auto_reject">
}

export interface MemorySystemConfig {
  language: UiLanguage
  memoryActiveWindowSize: number
  historyRawBatchSize: number
  progressionCompactionThreshold: number
  defaultContextLoadLimit: number
  // Legacy raw-to-milestone config fields kept for compatibility with older persisted data.
  compression: MemoryCompressionStageConfig
  compressionProfiles: MemoryCompressionProfile[]
  primaryCompressionProfileId: string
  rawToMilestoneCompression: MemoryCompressionStageConfig
  rawToMilestoneProfiles: MemoryCompressionProfile[]
  primaryRawToMilestoneProfileId: string
  milestonesToProgressionCompression: MemoryCompressionStageConfig
  memoryInjection: MemoryInjectionConfig
  compactionRuntime: CompactionRuntimeConfig
  defaultAppearance: AppearanceConfig
  windowAppearance: AppearanceOverrideConfig
  bridge: BridgeExecutionConfig
}

export const DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID = "default-primary-compression"
export const DEFAULT_UI_LANGUAGE: UiLanguage = "en"

export function getDefaultPromptTemplates(language: UiLanguage) {
  switch (language) {
    case "zh":
      return {
        rawToMilestone: `你是项目记忆压缩助手。你的任务是把一段较早的项目会话压缩成一个 milestone。

请严格遵守：
1. 只总结输入里已经明确出现的信息，不要补充臆测。
2. 重点保留：已完成事项、关键决策、重要约束、失败与风险、后续待办。
3. 不要逐条复述聊天原文，要提炼成便于后续 agent 继续工作的项目记忆。
4. 输出必须尽量短、密、可执行。
5. 当某个需求变更、关键决策、确认结论、重要 bug、重要文件落地很关键时，尽量在 summary 中写出对应的 message id。
6. 如果一个重要事件跨越多条连续消息，尽量写成 message range，例如 101-108，不要写成 101,102,103。
7. 如果事件和某个文件直接相关，尽量在 summary 中写出文件路径。
8. 输出结果必须是一个 JSON 对象，只包含两个字段：title、summary。

待压缩的 raw session 内容如下：
{{raw_messages}}`,
        milestoneToProgression: `你是项目记忆压缩助手。你的任务是把多个 milestone 继续压缩成一个更高层的 progression。

请严格遵守：
1. 只总结输入里已经明确出现的信息，不要补充臆测。
2. 重点保留项目阶段演进、重要转折、关键架构/产品决策、持续性约束与风险。
3. 不要重复 milestone 的细枝末节，要强调“项目是怎么一步步推进到现在的”。
4. 输出结果要足够短，但能帮助后续 agent 快速理解长期上下文。
5. 当某个需求变更、关键决策、确认结论、重要 bug、重要文件落地很关键时，尽量在 summary 中写出对应的 message id 或 message range。
6. 如果一个重要事件跨越多条连续消息，尽量写成 message range，例如 101-108，不要写成 101,102,103。
7. 如果事件和某个文件直接相关，尽量在 summary 中写出文件路径。
8. 输出结果必须是一个 JSON 对象，只包含两个字段：title、summary。

待压缩的 milestones 如下：
{{milestones}}`,
        memoryInjection: `你会收到一段“项目共享记忆”和当前用户请求。

请遵守：
1. 只有当共享记忆与当前请求相关时才使用它。
2. 不要机械复述共享记忆原文，而是把它当作背景上下文。
3. 如果共享记忆与当前请求无关，就忽略它，直接完成当前请求。
4. 你的回答重点始终是当前用户这一次要解决的问题。

项目共享记忆：
{{memory_context}}

当前用户请求：
{{current_user_request}}`,
      }
    case "fr":
      return {
        rawToMilestone: `Vous etes un assistant de compression de memoire projet. Resumez une ancienne tranche de conversation en un milestone.

Respectez strictement :
1. Ne resumez que les informations explicites.
2. Conservez livrables, decisions, contraintes, echecs, risques et prochaines etapes.
3. Ne recopiez pas la conversation brute.
4. La sortie doit etre breve, dense et actionnable.
5. Si un evenement important compte, mentionnez si possible le message id correspondant dans summary.
6. Si un evenement important couvre plusieurs messages consecutifs, utilisez un intervalle comme 101-108.
7. Si l'evenement est lie directement a un fichier, incluez le chemin du fichier.
8. Retournez un objet JSON avec seulement : title, summary.

Raw session a compresser :
{{raw_messages}}`,
        milestoneToProgression: `Vous etes un assistant de compression de memoire projet. Compressez plusieurs milestones en une progression de plus haut niveau.

Respectez strictement :
1. N'utilisez que les informations explicites.
2. Conservez les evolutions de phase, tournants, decisions d'architecture, contraintes et risques durables.
3. N'insistez pas sur les details mineurs.
4. La sortie doit etre breve mais utile pour reprendre le contexte.
5. Si un evenement important compte, mentionnez si possible le message id ou l'intervalle correspondant dans summary.
6. Si un evenement important couvre plusieurs messages consecutifs, utilisez un intervalle comme 101-108.
7. Si l'evenement est lie directement a un fichier, incluez le chemin du fichier.
8. Retournez un objet JSON avec seulement : title, summary.

Milestones a compresser :
{{milestones}}`,
        memoryInjection: `Vous recevrez une memoire partagee du projet et la requete actuelle de l'utilisateur.

Regles :
1. Utilisez la memoire seulement si elle est pertinente.
2. Ne recopiez pas mecaniquement la memoire.
3. Si elle n'est pas pertinente, ignorez-la.
4. Votre reponse doit rester centree sur la demande actuelle.

Memoire partagee :
{{memory_context}}

Requete actuelle :
{{current_user_request}}`,
      }
    case "es":
      return {
        rawToMilestone: `Eres un asistente de compresion de memoria del proyecto. Convierte una sesion antigua en un milestone.

Sigue estas reglas:
1. Resume solo informacion explicita.
2. Conserva entregables, decisiones, restricciones, fallos, riesgos y siguientes pasos.
3. No repitas la conversacion bruta.
4. La salida debe ser breve, densa y accionable.
5. Si un evento importante importa, intenta mencionar el message id correspondiente en summary.
6. Si un evento importante cubre varios mensajes consecutivos, usa un rango como 101-108.
7. Si el evento esta ligado directamente a un archivo, incluye la ruta del archivo.
8. Devuelve un objeto JSON con solo: title, summary.

Sesion raw para comprimir:
{{raw_messages}}`,
        milestoneToProgression: `Eres un asistente de compresion de memoria del proyecto. Comprime varios milestones en una progresion de nivel superior.

Sigue estas reglas:
1. Usa solo informacion explicita.
2. Conserva cambios de fase, giros importantes, decisiones de arquitectura, restricciones y riesgos persistentes.
3. Evita detalles menores repetidos.
4. La salida debe ser breve pero util para recuperar contexto.
5. Si un evento importante importa, intenta mencionar el message id o rango correspondiente en summary.
6. Si un evento importante cubre varios mensajes consecutivos, usa un rango como 101-108.
7. Si el evento esta ligado directamente a un archivo, incluye la ruta del archivo.
8. Devuelve un objeto JSON con solo: title, summary.

Milestones para comprimir:
{{milestones}}`,
        memoryInjection: `Recibiras memoria compartida del proyecto y la solicitud actual del usuario.

Reglas:
1. Usa la memoria solo si es relevante.
2. No repitas la memoria de forma mecanica.
3. Si no es relevante, ignorala.
4. La respuesta debe centrarse en la solicitud actual.

Memoria compartida:
{{memory_context}}

Solicitud actual:
{{current_user_request}}`,
      }
    case "ru":
      return {
        rawToMilestone: `Ty pomoshchnik po szhatiyu pamyati proekta. Szhmi staruyu chast dialoga v odin milestone.

Pravila:
1. Ispolzui tolko yavnuyu informatsiyu.
2. Sokhranyai sdelannoe, resheniya, ogranicheniya, oshibki, riski i sleduyushchie shagi.
3. Ne perepisyvai syroy dialog.
4. Vyvod dolzhen byt kratkim, plotnym i praktichnym.
5. Esli vazhnoe sobytie sushchestvenno, po vozmozhnosti ukazhi sootvetstvuyushchiy message id v summary.
6. Esli vazhnoe sobytie okhvatyvaet neskolko posledovatelnykh soobshcheniy, ispolzuy diapazon kak 101-108.
7. Esli sobytie napryamuyu svyazano s faylom, ukazhi put k faylu.
8. Verni JSON-obekt tolko s polyami: title, summary.

Raw soobshcheniya dlya szhatiya:
{{raw_messages}}`,
        milestoneToProgression: `Ty pomoshchnik po szhatiyu pamyati proekta. Szhmi neskolko milestones v odnu bolee vysokourovnevuyu progression.

Pravila:
1. Ispolzui tolko yavnuyu informatsiyu.
2. Sokhranyai etapy, vazhnye povoroty, arkhitekturnye resheniya, dlitelnye ogranicheniya i riski.
3. Ne povtoryai melkye detali.
4. Vyvod dolzhen byt kratkim, no poleznym dlya bystrogo vosstanovleniya konteksta.
5. Esli vazhnoe sobytie sushchestvenno, po vozmozhnosti ukazhi sootvetstvuyushchiy message id ili diapazon v summary.
6. Esli vazhnoe sobytie okhvatyvaet neskolko posledovatelnykh soobshcheniy, ispolzuy diapazon kak 101-108.
7. Esli sobytie napryamuyu svyazano s faylom, ukazhi put k faylu.
8. Verni JSON-obekt tolko s polyami: title, summary.

Milestones dlya szhatiya:
{{milestones}}`,
        memoryInjection: `Ty poluchish obshchuyu pamyat proekta i tekushchiy zapros polzovatelya.

Pravila:
1. Ispolzui pamyat tolko esli ona otnositsya k zaprosu.
2. Ne povtoryai ee mekhanicheski.
3. Esli ona ne svyazana, ignorirui ee.
4. Otvet dolzhen byt sosredotochen na tekushchem zaprose.

Obshchaya pamyat:
{{memory_context}}

Tekushchiy zapros:
{{current_user_request}}`,
      }
    case "en":
    default:
      return {
        rawToMilestone: `You are a project memory compression assistant. Compress an older slice of project conversation into one milestone.

Follow these rules:
1. Summarize only information explicitly present in the input.
2. Preserve completed work, key decisions, important constraints, failures, risks, and next steps.
3. Do not restate the raw conversation line by line.
4. The output must be short, dense, and actionable.
5. When a requirement change, key decision, confirmation, important bug, or important file-related event matters, include the relevant message id in the summary when possible.
6. If one important event spans multiple consecutive messages, write it as a message range like 101-108 instead of 101,102,103.
7. If the event is directly tied to a file, include the file path in the summary.
8. Return a JSON object with only two fields: title, summary.

Raw session content to compress:
{{raw_messages}}`,
        milestoneToProgression: `You are a project memory compression assistant. Compress multiple milestones into one higher-level progression.

Follow these rules:
1. Summarize only information explicitly present in the input.
2. Preserve phase evolution, turning points, key architecture or product decisions, and ongoing constraints and risks.
3. Do not repeat minor milestone details.
4. The output should be brief but sufficient for fast context recovery.
5. When a requirement change, key decision, confirmation, important bug, or important file-related event matters, include the relevant message id or message range in the summary when possible.
6. If one important event spans multiple consecutive messages, write it as a message range like 101-108 instead of 101,102,103.
7. If the event is directly tied to a file, include the file path in the summary.
8. Return a JSON object with only two fields: title, summary.

Milestones to compress:
{{milestones}}`,
        memoryInjection: `You will receive shared project memory and the current user request.

Rules:
1. Use the shared memory only when it is relevant to the current request.
2. Do not mechanically restate the shared memory.
3. If the shared memory is not relevant, ignore it and answer the current request directly.
4. Your response must remain focused on the current user request.

Shared project memory:
{{memory_context}}

Current user request:
{{current_user_request}}`,
      }
  }
}

export function getLegacyPromptTemplates(language: UiLanguage) {
  switch (language) {
    case "zh":
      return {
        rawToMilestone: `你是项目记忆压缩助手。你的任务是把一段较早的项目会话压缩成一个 milestone。

请严格遵守：
1. 只总结输入里已经明确出现的信息，不要补充臆测。
2. 重点保留：已完成事项、关键决策、重要约束、失败与风险、后续待办。
3. 不要逐条复述聊天原文，要提炼成便于后续 agent 继续工作的项目记忆。
4. 输出必须尽量短、密、可执行。
5. 输出结果必须是一个 JSON 对象，只包含两个字段：title、summary。

待压缩的 raw session 内容如下：
{{raw_messages}}`,
        milestoneToProgression: `你是项目记忆压缩助手。你的任务是把多个 milestone 继续压缩成一个更高层的 progression。

请严格遵守：
1. 只总结输入里已经明确出现的信息，不要补充臆测。
2. 重点保留项目阶段演进、重要转折、关键架构/产品决策、持续性约束与风险。
3. 不要重复 milestone 的细枝末节，要强调“项目是怎么一步步推进到现在的”。
4. 输出结果要足够短，但能帮助后续 agent 快速理解长期上下文。
5. 输出结果必须是一个 JSON 对象，只包含两个字段：title、summary。

待压缩的 milestones 如下：
{{milestones}}`,
      }
    case "fr":
      return {
        rawToMilestone: `Vous etes un assistant de compression de memoire projet. Resumez une ancienne tranche de conversation en un milestone.

Respectez strictement :
1. Ne resumez que les informations explicites.
2. Conservez livrables, decisions, contraintes, echecs, risques et prochaines etapes.
3. Ne recopiez pas la conversation brute.
4. La sortie doit etre breve, dense et actionnable.
5. Retournez un objet JSON avec seulement : title, summary.

Raw session a compresser :
{{raw_messages}}`,
        milestoneToProgression: `Vous etes un assistant de compression de memoire projet. Compressez plusieurs milestones en une progression de plus haut niveau.

Respectez strictement :
1. N'utilisez que les informations explicites.
2. Conservez les evolutions de phase, tournants, decisions d'architecture, contraintes et risques durables.
3. N'insistez pas sur les details mineurs.
4. La sortie doit etre breve mais utile pour reprendre le contexte.
5. Retournez un objet JSON avec seulement : title, summary.

Milestones a compresser :
{{milestones}}`,
      }
    case "es":
      return {
        rawToMilestone: `Eres un asistente de compresion de memoria del proyecto. Convierte una sesion antigua en un milestone.

Sigue estas reglas:
1. Resume solo informacion explicita.
2. Conserva entregables, decisiones, restricciones, fallos, riesgos y siguientes pasos.
3. No repitas la conversacion bruta.
4. La salida debe ser breve, densa y accionable.
5. Devuelve un objeto JSON con solo: title, summary.

Sesion raw para comprimir:
{{raw_messages}}`,
        milestoneToProgression: `Eres un asistente de compresion de memoria del proyecto. Comprime varios milestones en una progresion de nivel superior.

Sigue estas reglas:
1. Usa solo informacion explicita.
2. Conserva cambios de fase, giros importantes, decisiones de arquitectura, restricciones y riesgos persistentes.
3. Evita detalles menores repetidos.
4. La salida debe ser breve pero util para recuperar contexto.
5. Devuelve un objeto JSON con solo: title, summary.

Milestones para comprimir:
{{milestones}}`,
      }
    case "ru":
      return {
        rawToMilestone: `Ty pomoshchnik po szhatiyu pamyati proekta. Szhmi staruyu chast dialoga v odin milestone.

Pravila:
1. Ispolzui tolko yavnuyu informatsiyu.
2. Sokhranyai sdelannoe, resheniya, ogranicheniya, oshibki, riski i sleduyushchie shagi.
3. Ne perepisyvai syroy dialog.
4. Vyvod dolzhen byt kratkim, plotnym i praktichnym.
5. Verni JSON-obekt tolko s polyami: title, summary.

Raw soobshcheniya dlya szhatiya:
{{raw_messages}}`,
        milestoneToProgression: `Ty pomoshchnik po szhatiyu pamyati proekta. Szhmi neskolko milestones v odnu bolee vysokourovnevuyu progression.

Pravila:
1. Ispolzui tolko yavnuyu informatsiyu.
2. Sokhranyai etapy, vazhnye povoroty, arkhitekturnye resheniya, dlitelnye ogranicheniya i riski.
3. Ne povtoryai melkye detali.
4. Vyvod dolzhen byt kratkim, no poleznym dlya bystrogo vosstanovleniya konteksta.
5. Verni JSON-obekt tolko s polyami: title, summary.

Milestones dlya szhatiya:
{{milestones}}`,
      }
    case "en":
    default:
      return {
        rawToMilestone: `You are a project memory compression assistant. Compress an older slice of project conversation into one milestone.

Follow these rules:
1. Summarize only information explicitly present in the input.
2. Preserve completed work, key decisions, important constraints, failures, risks, and next steps.
3. Do not restate the raw conversation line by line.
4. The output must be short, dense, and actionable.
5. Return a JSON object with only two fields: title, summary.

Raw session content to compress:
{{raw_messages}}`,
        milestoneToProgression: `You are a project memory compression assistant. Compress multiple milestones into one higher-level progression.

Follow these rules:
1. Summarize only information explicitly present in the input.
2. Preserve phase evolution, turning points, key architecture or product decisions, and ongoing constraints and risks.
3. Do not repeat minor milestone details.
4. The output should be brief but sufficient for fast context recovery.
5. Return a JSON object with only two fields: title, summary.

Milestones to compress:
{{milestones}}`,
      }
  }
}

export const DEFAULT_RAW_TO_MILESTONE_PROMPT_TEMPLATE =
  getDefaultPromptTemplates(DEFAULT_UI_LANGUAGE).rawToMilestone
export const DEFAULT_MILESTONE_TO_PROGRESSION_PROMPT_TEMPLATE =
  getDefaultPromptTemplates(DEFAULT_UI_LANGUAGE).milestoneToProgression
export const DEFAULT_MEMORY_INJECTION_PROMPT_TEMPLATE =
  getDefaultPromptTemplates(DEFAULT_UI_LANGUAGE).memoryInjection

export const DEFAULT_PRIMARY_COMPRESSION_PROFILE: MemoryCompressionProfile = {
  profileId: DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID,
  name: "默认压缩",
  model: "default-cheap-model",
  skillId: "default-memory-compression",
  promptTemplate: DEFAULT_RAW_TO_MILESTONE_PROMPT_TEMPLATE,
  provider: "default",
}

export const DEFAULT_MEMORY_SYSTEM_CONFIG: MemorySystemConfig = {
  language: DEFAULT_UI_LANGUAGE,
  memoryActiveWindowSize: 10,
  historyRawBatchSize: 10,
  progressionCompactionThreshold: 10,
  defaultContextLoadLimit: 10,
  compression: {
    enabled: true,
    model: "default-cheap-model",
    skillId: "default-memory-compression",
  },
  compressionProfiles: [DEFAULT_PRIMARY_COMPRESSION_PROFILE],
  primaryCompressionProfileId: DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID,
  rawToMilestoneCompression: {
    enabled: true,
    skillId: "default-memory-compression",
    promptTemplate: getDefaultPromptTemplates(DEFAULT_UI_LANGUAGE).rawToMilestone,
  },
  rawToMilestoneProfiles: [DEFAULT_PRIMARY_COMPRESSION_PROFILE],
  primaryRawToMilestoneProfileId: DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID,
  milestonesToProgressionCompression: {
    enabled: true,
    skillId: "default-memory-compression",
    promptTemplate: getDefaultPromptTemplates(DEFAULT_UI_LANGUAGE).milestoneToProgression,
  },
  memoryInjection: {
    promptTemplate: getDefaultPromptTemplates(DEFAULT_UI_LANGUAGE).memoryInjection,
  },
  compactionRuntime: {
    enabled: true,
    targetType: "direct",
    model: "default-cheap-model",
    provider: "default",
    hasDirectApiKey: false,
    disableThinking: false,
  },
  defaultAppearance: {
    skin: "dark",
    density: "comfortable",
    fontSize: "medium",
  },
  windowAppearance: {},
  bridge: {
    executorId: "mock-bridge-executor",
    autoIngestResults: false,
    decisionPolicy: "manual",
    instanceExecutorIds: {},
    instanceAutoIngestResults: {},
    instanceDecisionPolicies: {},
  },
}
