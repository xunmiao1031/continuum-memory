# VectorRecord 接口草稿

保留原仓库根目录中的向量记录设计草稿，供查阅历史字段。该接口没有接入检索流程。

```ts
interface VectorRecord {
  id: string
  scope: MemoryV4Scope

  targetType:
    | 'episode'
    | 'claim'
    | 'entity'
    | 'relation'
    | 'rule'
    | 'summary'

  targetId: string
  targetVersion: number

  vector: number[]
  modelVersion: string
  dimensions: number

  contentHash: string
  projectionManifestId: string
}
```
