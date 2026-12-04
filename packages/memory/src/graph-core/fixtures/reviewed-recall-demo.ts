import { randomUUID } from 'node:crypto'
import type { GraphRecallRequest, GraphResult, GraphSourceRef } from '@continuum-memory/contracts'
import { createV4L2Memory, V4_L2_BUDGET } from '../adapters/v4-l2-memory'
import { sourceHash } from '../adapters/v4-semantic-adapter'
import type { GraphRelationRecord } from '../domain/relation-types'
import { createV4GraphTestRepository, V4_TEST_SCOPE } from './v4-direct-memory'

export const reviewedRecallScenarios = [
  { id: 'transit', events: ['暴雨', '道路积水', '公交停运', '设备故障', '行程取消'] },
  { id: 'release', events: ['签名证书到期', '构建签名失败', '版本暂停发布', '验收报告缺失', '上线通知撤回'] },
  { id: 'library', events: ['管道破裂', '阅览室进水', '图书馆临时闭馆', '消防报警', '讲座改为线上'] },
  { id: 'observatory', events: ['山区停电', '供电模块离线', '天文望远镜停机', '主镜温度异常', '观测任务延期'] },
  { id: 'lab', events: ['冷却泵损坏', '培养箱升温', '实验批次作废', '污染检测阳性', '补做实验排期'] },
  { id: 'logistics', events: ['港口起雾', '轮渡停航', '海岛配送延迟', '配送车辆故障', '收货时段调整'] },
] as const

const edges = [
  { id: 'upstream', from: 0, to: 1, kind: 'causes', verb: '导致' },
  { id: 'direct', from: 1, to: 2, kind: 'causes', verb: '导致' },
  { id: 'parallel', from: 3, to: 2, kind: 'causes', verb: '也导致' },
  { id: 'sequence', from: 2, to: 4, kind: 'precedes' },
] as const

function unwrap<T>(result: GraphResult<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.value
}

/** Fictional, pre-reviewed data. The demo and evaluation never open an application memory file. */
export async function createReviewedRecallDemo() {
  const repository = createV4GraphTestRepository()
  const sourceTexts = new Map<string, string>()
  const relationSources = new Map<string, GraphSourceRef>()
  repository.transaction(draft => {
    const episode = draft.episodes[0]!, fact = draft.facts[0]!
    const version = draft.factVersions[0]!, link = draft.evidenceLinks[0]!
    draft.episodes = []; draft.facts = []; draft.factVersions = []; draft.evidenceLinks = []
    for (const scenario of reviewedRecallScenarios) {
      const episodeId = `demo-${scenario.id}`
      const sentences = edges.map(edge => edge.kind === 'precedes'
        ? `${scenario.events[edge.from]}发生在${scenario.events[edge.to]}之前。`
        : `${scenario.events[edge.from]}${edge.verb}${scenario.events[edge.to]}。`)
      const content = sentences.join('')
      const contentHash = sourceHash(content)
      draft.episodes.push({ ...episode, id: episodeId, content })
      sourceTexts.set(episodeId, content)
      let offset = 0
      for (const [i, edge] of edges.entries()) {
        const end = offset + sentences[i]!.length
        relationSources.set(`${scenario.id}-${edge.id}`, { episodeId, contentHash,
          locator: { kind: 'text-span', unit: 'utf16', start: offset, end } })
        offset = end
      }
      for (const [i, text] of scenario.events.entries()) {
        const id = `${scenario.id}-${i}`, evidenceId = `${id}-evidence`
        const fields = { predicate: `demo.${id}`, canonicalText: text, object: text,
          normalizedValue: text, evidenceLinkIds: [evidenceId] }
        draft.facts.push({ ...fact, ...fields, id, memoryKey: id })
        draft.factVersions.push({ ...version, ...fields, id: `${id}-v1`, factId: id })
        draft.evidenceLinks.push({ ...link, id: evidenceId, factId: id, episodeId })
      }
    }
  })

  let l1: string | undefined, l2: string | undefined
  const scope = V4_TEST_SCOPE
  const port = createV4L2Memory({ repository, now: () => 200, retrievalMode: 'lexical',
    persistence: { load: () => l1, save: data => { l1 = data } },
    relationPersistence: { load: () => l2, save: data => { l2 = data } },
    authorizeScope: request => request.ownerId === scope.ownerId && request.agentId === scope.agentId && !request.sessionId,
    canRead: () => true, countTokens: text => Buffer.byteLength(text, 'utf8') })
  const prepared = unwrap(port.prepareRelations(scope))
  const snapshot = prepared.repository.snapshot()
  const claims = new Map(prepared.candidates.map(claim => [claim.fact.id, claim]))
  const relations = reviewedRecallScenarios.flatMap(scenario => edges.map((edge): GraphRelationRecord => {
    const id = `${scenario.id}-${edge.id}`
    const from = claims.get(`${scenario.id}-${edge.from}`)!, to = claims.get(`${scenario.id}-${edge.to}`)!
    const source = relationSources.get(id)!
    return { ref: { kind: 'relation', id, version: 1 }, from: from.ref, to: to.ref, kind: edge.kind,
      scope, context: from.context, polarity: 'positive', modality: 'asserted',
      validTime: { kind: 'interval', from: 100, to: null }, assertionBasis: 'source-explicit',
      transactionTime: { recordedAt: 100, closedAt: null },
      review: { status: 'accepted', reviewedAt: 100, reviewer: 'fictional-demo' },
      provenance: { ...from.provenance, sources: [source] }, evidence: [{ source, role: 'supports' }],
      sensitivity: 'normal', sharePolicy: 'local-only', nliObservationIds: [] }
  }))
  unwrap(await prepared.repository.publish({ operationId: 'reviewed-recall-demo',
    expectedManifestId: snapshot.manifest.manifestId,
    snapshot: { ...snapshot, manifest: { ...snapshot.manifest, manifestId: 'reviewed-recall-demo', relationRevision: 1 }, relations } }))

  function request(query: string, maxHops: number): GraphRecallRequest {
    return { protocolVersion: 'memory-graph/v1', recallId: randomUUID(), query, scope,
      temporal: { knownAt: 200, valid: { kind: 'at', at: 200 } }, mode: 'direct-only',
      budget: { ...V4_L2_BUDGET, maxHops, maxSeeds: 1 }, sharePolicies: ['local-only'], sensitivities: ['normal'] }
  }
  function sourceText(ref: GraphSourceRef): string | undefined {
    const text = sourceTexts.get(ref.episodeId)
    if (text === undefined || sourceHash(text) !== ref.contentHash) return undefined
    if (ref.locator.kind === 'whole-content') return text
    if (ref.locator.kind === 'text-span') return text.slice(ref.locator.start, ref.locator.end)
    return undefined
  }
  return { recall: (query: string, maxHops: number) => port.recall(request(query, maxHops)), request,
    sourceText, factByClaim: new Map(prepared.candidates.map(claim => [claim.ref.id, claim.fact.id])) }
}
