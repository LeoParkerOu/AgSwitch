export interface CompressionRequest {
  systemPrompt: string
  userPrompt: string
  model?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
  disableThinking?: boolean
}

export interface CompressionResponse {
  title: string
  summary: string
}

export interface CompressionClient {
  compress(request: CompressionRequest): Promise<CompressionResponse>
}
