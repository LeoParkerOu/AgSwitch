import type {
  CompressionClient,
  CompressionRequest,
  CompressionResponse,
} from "./compression-client"

export class MockCompressionClient implements CompressionClient {
  public async compress(request: CompressionRequest): Promise<CompressionResponse> {
    const lines = request.userPrompt
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)

    return {
      title: lines[0] ?? "Generated summary",
      summary: lines.slice(1, 6).join(" ").slice(0, 300),
    }
  }
}
