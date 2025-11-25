#!/usr/bin/env node
/**
 * CLI entry point
 */
import { createIngestCLI } from './cli/ingest.js'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import * as path from 'path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const program = createIngestCLI()

// Add serve command
program
  .command('serve')
  .description('Start the MCP server for codebase search')
  .action(() => {
    // Run the MCP server
    const mcpServerPath = path.join(__dirname, 'mcp-server.js')
    const child = spawn('node', [mcpServerPath], {
      stdio: 'inherit',
      env: process.env,
    })

    child.on('error', (error) => {
      console.error('Failed to start MCP server:', error)
      process.exit(1)
    })

    child.on('exit', (code) => {
      process.exit(code || 0)
    })
  })

program.parse(process.argv)

