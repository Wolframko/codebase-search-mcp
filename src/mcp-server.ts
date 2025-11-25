#!/usr/bin/env node
/**
 * MCP server implementation for codebase search
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { OpenAiEmbedder } from './core/embedder.js'
import { QdrantVectorStore } from './core/vector-store.js'
import { SearchService } from './search-service.js'
import { CONSTANTS } from './types.js'

const { DEFAULT_SEARCH_MIN_SCORE, DEFAULT_MAX_SEARCH_RESULTS } = CONSTANTS

// Get configuration from environment variables
const QDRANT_URL = process.env.QDRANT_URL || 'http://localhost:6333'
const QDRANT_API_KEY = process.env.QDRANT_API_KEY
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || ''
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'text-embedding-3-small'
const WORKSPACE_PATH = process.env.WORKSPACE_PATH || process.cwd()

// Determine vector size based on model
function getVectorSize(model: string): number {
  if (model.includes('text-embedding-3-large')) {
    return 3072
  } else if (model.includes('text-embedding-3-small')) {
    return 1536
  } else if (model.includes('text-embedding-ada-002')) {
    return 1536
  }
  // Default to text-embedding-3-small size
  return 1536
}

const VECTOR_SIZE = getVectorSize(EMBEDDING_MODEL)

/**
 * Creates and starts the MCP server
 */
async function main() {
  // Validate required environment variables
  if (!OPENAI_API_KEY) {
    console.error('Error: OPENAI_API_KEY environment variable is required')
    process.exit(1)
  }

  // Initialize components
  const embedder = new OpenAiEmbedder(OPENAI_API_KEY, EMBEDDING_MODEL)
  const vectorStore = new QdrantVectorStore(WORKSPACE_PATH, QDRANT_URL, VECTOR_SIZE, QDRANT_API_KEY)
  const searchService = new SearchService(embedder, vectorStore)

  // Validate embedder configuration
  const validation = await embedder.validateConfiguration()
  if (!validation.valid) {
    console.error(`Error: Embedder validation failed: ${validation.error}`)
    process.exit(1)
  }

  // Initialize vector store
  try {
    await vectorStore.initialize()
  } catch (error) {
    console.error('Error: Failed to initialize vector store:', error)
    process.exit(1)
  }

  // Check if index has data
  const hasData = await vectorStore.hasIndexedData()
  if (!hasData) {
    console.error(
      'Warning: No indexed data found. Please run the ingest command first to index your codebase.',
      { isTTY: true }
    )
  }

  // Create MCP server
  const server = new Server(
    {
      name: 'codebase-search',
      version: '0.0.1',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  )

  // Define the search_codebase tool
  const searchCodebaseTool: Tool = {
    name: 'search_codebase',
    description: `Semantic search across the codebase using vector embeddings. Searches by meaning rather than exact text matches.

Parameters:
- query (required): Natural language search query describing what you're looking for
- path (optional): Limit search to specific subdirectory (relative to workspace root)
- minScore (optional): Minimum similarity score threshold (0.0-1.0, default: ${DEFAULT_SEARCH_MIN_SCORE})
- maxResults (optional): Maximum number of results to return (default: ${DEFAULT_MAX_SEARCH_RESULTS})

Example: Search for authentication logic in the backend
{"query": "user authentication and password hashing", "path": "backend/auth"}`,
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query describing what code you want to find',
        },
        path: {
          type: 'string',
          description: 'Optional subdirectory to limit the search scope (relative to workspace root)',
        },
        minScore: {
          type: 'number',
          description: `Minimum similarity score threshold (0.0-1.0, default: ${DEFAULT_SEARCH_MIN_SCORE})`,
          minimum: 0,
          maximum: 1,
        },
        maxResults: {
          type: 'number',
          description: `Maximum number of results to return (default: ${DEFAULT_MAX_SEARCH_RESULTS})`,
          minimum: 1,
          maximum: 100,
        },
      },
      required: ['query'],
    },
  }

  // Handle list tools request
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: [searchCodebaseTool],
    }
  })

  // Handle tool call request
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === 'search_codebase') {
      const args = request.params.arguments as {
        query: string
        path?: string
        minScore?: number
        maxResults?: number
      }

      try {
        const results = await searchService.search({
          query: args.query,
          directoryPrefix: args.path,
          minScore: args.minScore || DEFAULT_SEARCH_MIN_SCORE,
          maxResults: args.maxResults || DEFAULT_MAX_SEARCH_RESULTS,
        })

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  query: args.query,
                  resultsCount: results.length,
                  results: results.map((r) => ({
                    filePath: r.filePath,
                    score: Math.round(r.score * 1000) / 1000, // Round to 3 decimal places
                    startLine: r.startLine,
                    endLine: r.endLine,
                    codeChunk: r.codeChunk,
                  })),
                },
                null,
                2
              ),
            },
          ],
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error)
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Search failed: ${errorMessage}`,
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        }
      }
    }

    throw new Error(`Unknown tool: ${request.params.name}`)
  })

  // Start the server
  const transport = new StdioServerTransport()
  await server.connect(transport)

  console.error('Codebase Search MCP Server running on stdio')
  console.error(`Workspace: ${WORKSPACE_PATH}`)
  console.error(`Qdrant URL: ${QDRANT_URL}`)
  console.error(`Embedding Model: ${EMBEDDING_MODEL}`)
}

// Run the server
main().catch((error) => {
  console.error('Fatal error:', error)
  process.exit(1)
})

