/**
 * Search service combining embedder and vector store for semantic code search
 */
import * as path from 'path'
import type { IEmbedder, IVectorStore, SearchOptions, SearchResult } from './types.js'

export class SearchService {
  constructor(
    private readonly embedder: IEmbedder,
    private readonly vectorStore: IVectorStore
  ) {}

  /**
   * Searches the code index for relevant content
   * @param options Search options including query, directory filter, score threshold, and max results
   * @returns Array of search results
   */
  async search(options: SearchOptions): Promise<SearchResult[]> {
    const { query, directoryPrefix, minScore, maxResults } = options

    try {
      // Generate embedding for query
      const embeddingResponse = await this.embedder.createEmbeddings([query])
      const vector = embeddingResponse?.embeddings[0]
      
      if (!vector) {
        throw new Error('Failed to generate embedding for query')
      }

      // Handle directory prefix normalization
      let normalizedPrefix: string | undefined = undefined
      if (directoryPrefix) {
        normalizedPrefix = path.normalize(directoryPrefix)
      }

      // Perform search
      const results = await this.vectorStore.search(vector, normalizedPrefix, minScore, maxResults)

      // Transform results to SearchResult format
      return results
        .filter((result) => result.payload) // Only keep results with valid payload
        .map((result) => ({
          filePath: result.payload!.filePath,
          score: result.score,
          startLine: result.payload!.startLine,
          endLine: result.payload!.endLine,
          codeChunk: result.payload!.codeChunk,
        }))
    } catch (error) {
      console.error('[SearchService] Error during search:', error)
      throw error
    }
  }
}

