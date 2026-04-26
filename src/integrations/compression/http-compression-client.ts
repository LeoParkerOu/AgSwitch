import type {
  CompressionClient,
  CompressionRequest,
  CompressionResponse,
} from "./compression-client"

export class HttpCompressionClient implements CompressionClient {
  public async compress(request: CompressionRequest): Promise<CompressionResponse> {
    const provider = (request.provider || "openai").trim().toLowerCase()
    if (!request.model?.trim()) {
      throw new Error("Compaction model is required.")
    }

    if (!request.apiKey?.trim()) {
      throw new Error("Compaction API key is required for direct/API compaction calls.")
    }

    if (provider === "anthropic") {
      return this.compressViaAnthropic(request)
    }
    if (provider === "gemini") {
      return this.compressViaGemini(request)
    }

    return this.compressViaOpenAiCompatible(request, provider)
  }

  private async compressViaOpenAiCompatible(
    request: CompressionRequest,
    provider: string
  ): Promise<CompressionResponse> {
    const endpoint = `${trimTrailingSlash(resolveOpenAiCompatibleBaseUrl(provider, request.baseUrl))}/chat/completions`
    const body: Record<string, unknown> = {
      model: request.model,
      messages: [
        { role: "system", content: request.systemPrompt },
        { role: "user", content: request.userPrompt },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
      stream: false,
    }
    applyDisableThinking(body, provider, request.disableThinking)
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${request.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    })

    const bodyText = await response.text()
    if (!response.ok) {
      throw new Error(parseHttpError("Compaction request failed", response.status, bodyText))
    }

    const parsed = JSON.parse(bodyText) as Record<string, unknown>
    const content = extractOpenAiCompatibleText(parsed)
    const payload = parseCompressionPayload(content)
    if (!payload) {
      throw new Error("Compaction provider returned an invalid JSON payload.")
    }
    return payload
  }

  private async compressViaAnthropic(request: CompressionRequest): Promise<CompressionResponse> {
    const endpoint = `${trimTrailingSlash(request.baseUrl || "https://api.anthropic.com")}/v1/messages`
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "x-api-key": request.apiKey!,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: 800,
        temperature: 0.1,
        system: request.systemPrompt,
        messages: [{ role: "user", content: request.userPrompt }],
      }),
    })

    const bodyText = await response.text()
    if (!response.ok) {
      throw new Error(parseHttpError("Anthropic compaction request failed", response.status, bodyText))
    }

    const parsed = JSON.parse(bodyText) as Record<string, unknown>
    const content = extractAnthropicText(parsed)
    const payload = parseCompressionPayload(content)
    if (!payload) {
      throw new Error("Anthropic returned an invalid compaction payload.")
    }
    return payload
  }

  private async compressViaGemini(request: CompressionRequest): Promise<CompressionResponse> {
    const baseUrl =
      trimTrailingSlash(request.baseUrl || "https://generativelanguage.googleapis.com/v1beta")
    const endpoint = `${baseUrl}/models/${encodeURIComponent(request.model!)}:generateContent?key=${encodeURIComponent(request.apiKey!)}`
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: request.systemPrompt }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: request.userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    })

    const bodyText = await response.text()
    if (!response.ok) {
      throw new Error(parseHttpError("Gemini compaction request failed", response.status, bodyText))
    }

    const parsed = JSON.parse(bodyText) as Record<string, unknown>
    const content = extractGeminiText(parsed)
    const payload = parseCompressionPayload(content)
    if (!payload) {
      throw new Error("Gemini returned an invalid compaction payload.")
    }
    return payload
  }
}

function applyDisableThinking(
  body: Record<string, unknown>,
  provider: string,
  disableThinking?: boolean
): void {
  if (!disableThinking) {
    return
  }

  switch (provider) {
    case "minimax":
      body.enable_thinking = false
      body.thinking_budget = 0
      break
    case "openrouter":
      body.reasoning = { enabled: false }
      break
    case "qwen":
      body.enable_thinking = false
      break
    default:
      break
  }
}

function resolveOpenAiCompatibleBaseUrl(provider: string, override?: string): string {
  if (override?.trim()) {
    return override.trim()
  }

  switch (provider) {
    case "openai":
      return "https://api.openai.com/v1"
    case "openrouter":
      return "https://openrouter.ai/api/v1"
    case "deepseek":
      return "https://api.deepseek.com/v1"
    case "moonshot":
      return "https://api.moonshot.cn/v1"
    case "qwen":
      return "https://dashscope.aliyuncs.com/compatible-mode/v1"
    case "minimax":
      return "https://api.minimaxi.com/v1"
    case "custom":
      throw new Error("Custom provider requires a Base URL.")
    default:
      return "https://api.openai.com/v1"
  }
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "")
}

function extractOpenAiCompatibleText(payload: Record<string, unknown>): string {
  const choices = Array.isArray(payload.choices) ? payload.choices : []
  const first = choices[0]
  if (!first || typeof first !== "object") {
    return ""
  }
  const message = (first as Record<string, unknown>).message
  if (!message || typeof message !== "object") {
    return ""
  }
  const content = (message as Record<string, unknown>).content
  return typeof content === "string" ? content : ""
}

function extractAnthropicText(payload: Record<string, unknown>): string {
  const content = Array.isArray(payload.content) ? payload.content : []
  return content
    .map((item) => {
      if (!item || typeof item !== "object") return ""
      const record = item as Record<string, unknown>
      return record.type === "text" && typeof record.text === "string" ? record.text : ""
    })
    .join("")
}

function extractGeminiText(payload: Record<string, unknown>): string {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : []
  const first = candidates[0]
  if (!first || typeof first !== "object") {
    return ""
  }
  const content = (first as Record<string, unknown>).content
  if (!content || typeof content !== "object") {
    return ""
  }
  const parts = Array.isArray((content as Record<string, unknown>).parts)
    ? ((content as Record<string, unknown>).parts as unknown[])
    : []
  return parts
    .map((part) => {
      if (!part || typeof part !== "object") return ""
      const record = part as Record<string, unknown>
      return typeof record.text === "string" ? record.text : ""
    })
    .join("")
}

function parseCompressionPayload(rawText: string): CompressionResponse | null {
  const trimmed = rawText.trim()
  if (!trimmed) {
    return null
  }

  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim()
  const start = withoutFences.indexOf("{")
  const end = withoutFences.lastIndexOf("}")
  const candidate =
    start !== -1 && end !== -1 && end > start
      ? withoutFences.slice(start, end + 1)
      : withoutFences

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>
    const title = typeof parsed.title === "string" ? parsed.title.trim() : ""
    const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : ""
    if (!title || !summary) {
      return null
    }
    return { title, summary }
  } catch {
    return null
  }
}

function parseHttpError(prefix: string, status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>
    const message =
      (typeof parsed.message === "string" && parsed.message) ||
      (parsed.error && typeof parsed.error === "object" && typeof (parsed.error as Record<string, unknown>).message === "string"
        ? ((parsed.error as Record<string, unknown>).message as string)
        : undefined)
    return message ? `${prefix}: ${message}` : `${prefix}: HTTP ${status}`
  } catch {
    return bodyText.trim() ? `${prefix}: ${bodyText.trim()}` : `${prefix}: HTTP ${status}`
  }
}
