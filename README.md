# codebase-search-mcp

Semantic code search powered by vector embeddings and MCP (Model Context Protocol). Search your codebase by meaning, not just keywords.

Originally extracted from the [Roo-Code](https://github.com/RooVetGit/Roo-Code) project.

## Features

- 🔍 **Semantic Search**: Find code by describing what it does, not just matching text
- 🚀 **MCP Server**: Integrates with Claude and other MCP-compatible tools
- 📦 **CLI Ingestion**: Easy command-line interface for indexing codebases
- 🔄 **Incremental Updates**: Only re-indexes changed files
- 🌳 **Smart Parsing**: Uses Tree-sitter for AST-based code chunking
- 💾 **Qdrant Vector Store**: Fast and scalable vector similarity search
- 🤖 **OpenAI Embeddings**: Powered by state-of-the-art language models

## Prerequisites

- **Qdrant**: Vector database for storing embeddings
  - Run locally: `docker run -p 6333:6333 qdrant/qdrant`
  - Or use [Qdrant Cloud](https://cloud.qdrant.io/)
- **OpenAI API Key**: For generating embeddings
  - Get one at [platform.openai.com](https://platform.openai.com/api-keys)

## Installation

```bash
# Install the package
npm install -g codebase-search-mcp

# Or use npx to run directly
npx codebase-search-mcp --help
```

## Quick Start

### 1. Index Your Codebase

```bash
npx codebase-search-mcp ingest /path/to/your/project \
  --openai-api-key sk-... \
  --qdrant-url http://localhost:6333
```

Or use environment variables:

```bash
export OPENAI_API_KEY=sk-...
export QDRANT_URL=http://localhost:6333

npx codebase-search-mcp ingest /path/to/your/project
```

### 2. Start the MCP Server

Add to your MCP client configuration (e.g., Claude Desktop's `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "codebase-search": {
      "command": "npx",
      "args": ["codebase-search-mcp", "serve"],
      "env": {
        "WORKSPACE_PATH": "/path/to/your/project",
        "QDRANT_URL": "http://localhost:6333",
        "OPENAI_API_KEY": "sk-..."
      }
    }
  }
}
```

### 3. Search Your Code

In your MCP client (e.g., Claude), you can now use the `search_codebase` tool:

```javascript
{
  "query": "user authentication and password hashing",
  "path": "backend/auth",  // optional: limit to specific directory
  "minScore": 0.7,        // optional: similarity threshold
  "maxResults": 15        // optional: max results
}
```

## CLI Reference

### Ingest Command

Index a codebase for semantic search:

```bash
npx codebase-search-mcp ingest <directory> [options]
```

**Options:**

- `--openai-api-key <key>`: OpenAI API key (or use `OPENAI_API_KEY` env var)
- `--qdrant-url <url>`: Qdrant server URL (default: `http://localhost:6333`)
- `--qdrant-api-key <key>`: Qdrant API key (optional, for cloud instances)
- `--model <model>`: Embedding model (default: `text-embedding-3-small`)
- `--cache-dir <path>`: Cache directory (default: `~/.codebase-search-cache`)
- `--batch-size <size>`: Batch size for embeddings (default: 60)

**Example:**

```bash
npx codebase-search-mcp ingest ./my-project \
  --openai-api-key sk-proj-... \
  --model text-embedding-3-large \
  --batch-size 100
```

### MCP Server

Run the MCP server on stdio:

```bash
npx codebase-search-mcp serve
```

The server is typically started by your MCP client. See the Quick Start section for configuration.

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `OPENAI_API_KEY` | OpenAI API key (required) | - |
| `QDRANT_URL` | Qdrant server URL | `http://localhost:6333` |
| `QDRANT_API_KEY` | Qdrant API key (optional) | - |
| `EMBEDDING_MODEL` | OpenAI embedding model | `text-embedding-3-small` |
| `WORKSPACE_PATH` | Workspace root directory | Current directory |
| `CACHE_DIR` | Cache directory path | `~/.codebase-search-cache` |

## Supported File Types

The following languages are supported via Tree-sitter:

- **Web**: JavaScript, TypeScript, JSX, TSX, HTML, CSS, Vue
- **Backend**: Python, Go, Rust, Java, C, C++, C#, Ruby, PHP
- **Functional**: OCaml, Elixir, Elisp
- **Other**: Swift, Kotlin, Lua, Scala, Solidity, Zig, TOML, Markdown

Respects `.gitignore` patterns automatically.

## Architecture

```
┌─────────────────┐
│   MCP Client    │
│  (Claude, etc)  │
└────────┬────────┘
         │ MCP Protocol
┌────────▼─────────────────────┐
│   MCP Server                 │
│  (search_codebase tool)      │
└────────┬─────────────────────┘
         │
┌────────▼─────────────────────┐
│   Search Service             │
│  • Query embedding           │
│  • Vector similarity search  │
└──┬──────────────────────┬────┘
   │                      │
┌──▼──────────┐  ┌────────▼──────┐
│   OpenAI    │  │    Qdrant     │
│  Embeddings │  │ Vector Store  │
└─────────────┘  └───────────────┘
```

```
┌─────────────────┐
│   CLI Ingest    │
└────────┬────────┘
         │
┌────────▼─────────────────────┐
│   Directory Scanner          │
│  • File discovery            │
│  • Incremental updates       │
│  • Parallel processing       │
└──┬──────────────────────┬────┘
   │                      │
┌──▼──────────┐  ┌────────▼──────┐
│   Parser    │  │     Cache     │
│ Tree-sitter │  │  File hashes  │
└──┬──────────┘  └───────────────┘
   │
┌──▼──────────┐
│  Embedder   │
│   + Store   │
└─────────────┘
```

## Advanced Usage

### Programmatic API

```typescript
import {
  OpenAiEmbedder,
  QdrantVectorStore,
  SearchService,
} from 'codebase-search-mcp'

// Initialize components
const embedder = new OpenAiEmbedder(apiKey, 'text-embedding-3-small')
const vectorStore = new QdrantVectorStore(workspacePath, qdrantUrl, 1536)
const searchService = new SearchService(embedder, vectorStore)

// Initialize
await vectorStore.initialize()

// Search
const results = await searchService.search({
  query: 'HTTP request handler middleware',
  directoryPrefix: 'src/api',
  minScore: 0.75,
  maxResults: 10,
})

console.log(results)
```

### Custom Embedding Models

Supported OpenAI models:
- `text-embedding-3-small` (1536 dimensions, default)
- `text-embedding-3-large` (3072 dimensions, higher quality)
- `text-embedding-ada-002` (1536 dimensions, legacy)

```bash
npx codebase-search-mcp ingest . \
  --model text-embedding-3-large
```

## Troubleshooting

### No indexed data found

Make sure to run the `ingest` command before starting the MCP server:

```bash
npx codebase-search-mcp ingest /path/to/project
```

### Qdrant connection failed

Ensure Qdrant is running:

```bash
docker run -p 6333:6333 qdrant/qdrant
```

Check the URL is correct (default: `http://localhost:6333`).

### OpenAI API errors

Verify your API key is valid and has sufficient credits. Check rate limits if you're processing large codebases.

### Vector dimension mismatch

If you change embedding models, the vector store will automatically detect the dimension mismatch and recreate the collection. You'll need to re-run the ingest command.

## Performance Tips

1. **Batch Size**: Increase `--batch-size` for faster indexing (uses more memory)
2. **Model Selection**: `text-embedding-3-small` is faster and cheaper than `large`
3. **Incremental Updates**: The cache ensures only changed files are re-indexed
4. **Qdrant Cloud**: Use a hosted Qdrant instance for production workloads

## License

Apache-2.0

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Credits

This package was originally extracted from the [Roo-Code](https://github.com/RooVetGit/Roo-Code) project and adapted as a standalone MCP server.

