// Node 24+. Runs the existing V4/L2 ports against fictional reviewed evidence.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import './register-typescript.mjs'

const { createReviewedRecallDemo, reviewedRecallScenarios } = await import('../fixtures/reviewed-recall-demo.ts')
const { buildGraphEvidencePrompt } = await import('../../../../core/src/prompt/graph-evidence-prompt.ts')

const { values: { output } } = parseArgs({ options: { output: { type: 'string' } } })
const demo = await createReviewedRecallDemo()
const cases = reviewedRecallScenarios.flatMap(({ id, events: [start, , target, , later] }) => {
  const paths = (...relations) => relations.map(path => path.map(edge => `${id}-${edge}`))
  const causes = paths(['direct', 'upstream'], ['parallel'])
  return [
    ['cause', `为什么${target}？`, 2, 'in', causes],
    ['cause-result-form', `${target}是因为什么导致的？`, 2, 'in', causes],
    ['cause-prefix-form', `是什么原因导致了${target}？`, 2, 'in', causes],
    ['effect', `${start}导致了什么？`, 0, 'out', paths(['upstream', 'direct'])],
    ['before', `${later}之前发生了什么？`, 4, 'in', paths(['sequence'])],
    ['after', `${target}之后发生了什么？`, 2, 'out', paths(['sequence'])],
    ['no-cause', `为什么${later}？`, 4, 'in', []],
    ['ambiguous', `为什么${target}，以及${start}导致了什么？`, null, null, []],
  ].map(([category, query, seed, direction, expectedPaths]) => ({ id: `${id}/${category}`, category, query,
    expectedSeed: seed === null ? null : `${id}-${seed}`, direction, expectedPaths }))
})

const key = ref => `${ref.id}@${ref.version}`
function deliveredPaths(context) {
  if (!context) return []
  const paths = new Map(context.paths.map(path => [JSON.stringify([key(path.root), key(path.target)]), path]))
  return context.paths.filter(path => path.depth).map(path => {
    const edges = []
    for (let current = path; current?.via; current = paths.get(JSON.stringify([key(current.root), key(current.parent)])))
      edges.unshift(current.via.id)
    return edges
  })
}

const measurements = []
for (const [index, test] of cases.entries()) {
  const expectedEdges = [...new Set(test.expectedPaths.flat())]
  for (const shift of [0, 1, 2]) {
    const hops = (index + shift) % 3
    const start = performance.now()
    const result = await demo.recall(test.query, hops)
    const row = { ...test, hops, elapsedMs: performance.now() - start, answerable: expectedEdges.length > 0 }
    if (!result.ok) {
      measurements.push({ ...row, error: result.error,
        controlPassed: test.category === 'ambiguous' && result.error.code === 'unsupported-capability'
          && result.error.message.includes('multiple-targets') })
      continue
    }
    const { evidence, trace } = result.value
    buildGraphEvidencePrompt(result.value) // Also checks exact path and evidence references.
    const relations = evidence.relations ?? [], actualEdges = relations.map(relation => relation.ref.id)
    const seeds = trace.candidateRefs.map(ref => demo.factByClaim.get(ref.id) ?? ref.id)
    const actualPaths = deliveredPaths(evidence.relationRecall)
    const seedMatches = seeds.length === 1 && seeds[0] === test.expectedSeed
    const directionMatches = evidence.relationRecall?.direction === test.direction
    const missingEdges = expectedEdges.filter(edge => !actualEdges.includes(edge))
    const unexpectedEdges = actualEdges.filter(edge => !expectedEdges.includes(edge))
    const allPathsFound = test.expectedPaths.every(expected => actualPaths.some(actual =>
      actual.length === expected.length && actual.every((edge, i) => edge === expected[i])))
    const fullChain = row.answerable && seedMatches && directionMatches && allPathsFound && unexpectedEdges.length === 0
    measurements.push({ ...row, seeds, actualEdges, actualPaths, missingEdges, unexpectedEdges, seedMatches,
      directionMatches, fullChain, matchedEdges: expectedEdges.length - missingEdges.length, expectedEdges: expectedEdges.length,
      selectedClaims: evidence.claims.map(claim => demo.factByClaim.get(claim.ref.id) ?? claim.ref.id),
      controlPassed: test.category === 'no-cause' && seedMatches && directionMatches && actualEdges.length === 0,
      stopReason: trace.stopReason, searchScope: trace.searchScope, evidenceBytes: trace.usage.evidenceTokens })
  }
}

function summarize(rows) {
  const answerable = rows.filter(row => row.answerable)
  const controls = rows.filter(row => !row.answerable)
  const times = rows.map(row => row.elapsedMs).sort((a, b) => a - b)
  const expected = answerable.reduce((sum, row) => sum + new Set(row.expectedPaths.flat()).size, 0)
  const matched = answerable.reduce((sum, row) => sum + (row.matchedEdges ?? 0), 0)
  const returned = rows.reduce((sum, row) => sum + (row.actualEdges?.length ?? 0), 0)
  return { queries: rows.length, answerableQueries: answerable.length, controlQueries: controls.length,
    exactSeeds: answerable.filter(row => row.seedMatches).length,
    fullChains: answerable.filter(row => row.fullChain).length,
    passedControls: controls.filter(row => row.controlPassed).length,
    unexpectedErrors: rows.filter(row => row.error && !row.controlPassed).length,
    relationRecall: expected ? matched / expected : null, relationPrecision: returned ? matched / returned : null,
    p95RecallMs: times[Math.ceil(times.length * 0.95) - 1] ?? null }
}

const sha256 = value => createHash('sha256').update(value).digest('hex')
const code = [import.meta.url, new URL('../fixtures/reviewed-recall-demo.ts', import.meta.url),
  new URL('../recall/query-plan.ts', import.meta.url), new URL('../recall/graph-recall-service.ts', import.meta.url),
  new URL('../adapters/v4-l2-memory.ts', import.meta.url)]
const report = { schema: 'reviewed-hop-comparison/v1', node: process.version, datasetHash: sha256(JSON.stringify(cases)),
  sourceHashes: Object.fromEntries(code.map(url => [url.toString().split('/').at(-1), sha256(readFileSync(new URL(url)))])),
  configuration: { retrieval: 'lexical', graph: 'fictional pre-reviewed V4/L2', evidenceCounter: 'UTF-8 bytes',
    sharedBudget: { ...demo.request(cases[0].query, 2).budget, maxHops: 'varies by arm' },
    scope: 'retrieval only; no extraction, model answering, private memories, or production latency claim' },
  summary: [0, 1, 2].map(hops => {
    const rows = measurements.filter(row => row.hops === hops)
    return { hops, ...summarize(rows), byCategory: Object.fromEntries(
      [...new Set(rows.map(row => row.category))].map(category => [category, summarize(rows.filter(row => row.category === category))])) }
  }), measurements }
if (output) writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' })
process.stdout.write(`${JSON.stringify(output ? report.summary.map(({ byCategory, ...row }) => row) : report, null, 2)}\n`)
