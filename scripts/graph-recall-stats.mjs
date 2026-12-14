import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const [input] = process.argv.slice(2)
if (!input) throw new Error('Usage: node scripts/graph-recall-stats.mjs l1-target-ablation.json')
const report = JSON.parse(readFileSync(input, 'utf8'))
assert.equal(report.schema, 'cross-topic-recall/v5')
assert.equal(report.targetAblationOnly, true, 'Generate a report with --target-ablation')
const names = ['H-pair-rank-select', 'J-pair-identity', 'K-pair-identity-attribute']
const groups = names.map(name => {
  const rows = report.cases.filter(c => c.route === name && c.candidateCoverageApplicable)
  const summary = report.routes.find(route => route.id === name)
  assert.equal(rows.length, summary?.candidateCoverageTests, 'Incomplete route: ' + name)
  const byId = new Map(rows.map(c => [c.id, c]))
  assert.equal(byId.size, rows.length, 'Duplicate case in ' + name)
  return byId
})
const cases = [...groups[0].keys()].sort()
assert(cases.length, 'Missing test cases')
for (const group of groups) {
  assert.deepEqual([...group.keys()].sort(), cases)
  for (const row of group.values()) {
    assert(!row.error && !row.assessmentFailed && row.boundaryPassed, row.id)
    assert(row.pairScores.every(p => !p.error && p.pairs === p.scores.length), row.id)
    assert.deepEqual([...row.expected].sort(), [...groups[0].get(row.id).expected].sort())
  }
}
const sums = [0, 0, 0]
const covered = [0, 0, 0]
console.log('# 人物事实召回实验明细\n')
console.log('数字为交叉编码器实际评分的查询与候选对数。H 为基线，J 加身份约束，K 加身份和属性约束。仅统计三组共同的候选覆盖评测题。\n')
console.log('| 合成题 ID | H | J | K |')
console.log('| --- | ---: | ---: | ---: |')
for (const id of cases) {
  assert(/^[a-zA-Z0-9_-]+$/.test(id))
  const values = groups.map((group, i) => {
    const row = group.get(id)
    const count = row.pairScores.reduce((n, p) => n + p.pairs, 0)
    sums[i] += count
    covered[i] += Number(row.candidateCoveragePassed)
    return count
  })
  console.log('| ' + id + ' | ' + values.join(' | ') + ' |')
}
console.log('| 评分对数合计 | ' + sums.join(' | ') + ' |')
console.log('| 标注证据全部进入候选池的题数 | ' + covered.map(n => n + '/' + cases.length).join(' | ') + ' |')
assert(sums[0] > 0)
console.log('\nK 相对 H 减少 ' + ((1 - sums[2] / sums[0]) * 100).toFixed(1) + '% 的评分对。')
