// Exercise the actual MCP server over STDIO with an isolated, fictional dataset.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const server = spawn(process.execPath, [
  '--import', './packages/memory/src/graph-core/eval/register-typescript.mjs', 'apps/mcp/server.ts',
], {
  cwd: new URL('../', import.meta.url),
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, CONTINUUM_MEMORY_MCP_GRAPH_DEMO: '1',
    CONTINUUM_MEMORY_MCP_DATA_PATH: join(tmpdir(), 'continuum-demo-' + randomUUID() + '.json') },
  timeout: 45000,
})
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
let nextId = 0
function send(message) {
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
}
async function request(method, params) {
  const id = ++nextId
  send({ id, method, params })
  const { value, done } = await lines.next()
  assert(!done, 'MCP server stopped before replying to ' + method)
  const reply = JSON.parse(value)
  assert.equal(reply.id, id)
  assert(!reply.error, reply.error?.message)
  return reply.result
}
try {
  await request('initialize', { protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: { name: 'graph-recall-demo', version: '1.0.0' } })
  send({ method: 'notifications/initialized' })
  const { tools } = await request('tools/list', {})
  assert(tools.some(t => t.name === 'recall_graph'))
  for (const [query, maxHops, status, expected] of [
    ['为什么公交停运？', 1, 'relation-evidence', ['道路积水导致公交停运。', '设备故障也导致公交停运。']],
    ['为什么公交停运？', 2, 'relation-evidence', ['道路积水导致公交停运。', '设备故障也导致公交停运。', '暴雨导致道路积水。']],
    ['为什么行程取消？', 2, 'target-only', []],
    ['为什么公交停运，以及暴雨导致了什么？', 2, 'needs-clarification', []],
  ]) {
    const result = await request('tools/call', { name: 'recall_graph', arguments: { query, maxHops } })
    assert(!result.isError, result.content[0].text)
    const data = JSON.parse(result.content[0].text)
    assert.equal(data.dataMode, 'fictional-reviewed-demo')
    assert.equal(data.assessment?.status ?? data.status, status)
    const citations = data.relationCitations ?? []
    assert.deepEqual(citations.flatMap(c => c.sources.map(s => s.text)).sort(), expected.sort())
    console.log('\n' + query, 'maxHops=' + maxHops, status)
    for (const { citation, sources } of citations) {
      assert(citation)
      for (const source of sources) console.log('  ' + citation, source.text)
    }
  }
} finally {
  server.stdin.end()
}
