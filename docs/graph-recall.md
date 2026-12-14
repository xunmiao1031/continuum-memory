# 图记忆召回 | 从问题到可引用的证据

[项目首页](../README.md) · [图检索评测](../packages/memory/src/graph-core/eval/README.md) · [MCP 演示](../apps/mcp/README.md) · [重排逐题明细](graph-recall-pairs.md)

我负责从已分类、可回查来源的记忆中召回事实与因果证据。相关提交包括[多跳评测与 MCP 演示](https://github.com/xunmiao1031/continuum-memory/commit/e456804df5a8df35055646c788c92bfb964d717a)和[人物与属性约束](https://github.com/xunmiao1031/continuum-memory/commit/f4a4533d648bf889706906eaa2149ff36378a222)。

召回模块要判断哪些事实与当前问题有关、哪些关系可以沿用，以及哪些问题缺少证据。

## 一、同一个人的两条记忆，应该选哪一条？

用户问 **“小林做什么工作？”** [合成数据](../packages/memory/src/graph-core/fixtures/cross-topic-recall.ts)中有“小林的职业是产品经理”和“小林喜欢喝咖啡”两条记录。只判断人物身份，两条事实仍然都进入重排。进一步要求谓词为职业，候选中只剩 `lin-job`，过滤掉了 `lin-drink`。

```mermaid
flowchart TD
    Q[用户问题] --> S[限定会话范围、时间和可见版本]
    S --> T{查询意图}
    T -->|人物事实| A[匹配身份与属性]
    A --> B[候选召回与重排]
    T -->|关系| C[定位起点、关系类型与方向]
    C --> D[有界广度优先遍历]
    B --> E[核对原文、权限与版本]
    D --> E
    E --> F[返回事实、关系路径和引用]
```

图中展示两类问题的主要处理步骤。身份与属性筛选是可选策略，仅覆盖部分中文单人问法，具体开关见[人物筛选说明](l1-person-target.md)。不同实验使用不同入口，下文的跳数对照不使用向量模型。

### 约束条件能少算多少对？

固定 BGE 中文向量模型、交叉编码器和预算，对 31 道合成题分别评估。21 道有金标准证据且适合评估候选覆盖的题用于统计评分对数。29 道常规题用于核对最终证据集合。两个分母对应不同问题。

| 策略 | 重排评分对数 | 标注证据完整进入候选池 | 最终证据集合完全匹配 |
| --- | ---: | ---: | ---: |
| H 基线 | 147 | 21/21 | 24/29 |
| J 仅身份 | 147 | 21/21 | 24/29 |
| K 身份与属性 | 122 | 21/21 | 25/29 |

**评分对数减少 17.0%**，计算为 (147 − 122) / 147。变化集中在 6 道题上。该指标衡量交叉编码器的输入量，无法据此推算端到端延迟。

**仍会失败的例子**。问“我干哪一行”时，职业证据已进入候选池，最终筛选却没有返回证据。K 的 4 道未完全匹配题都有类似现象。下一步可在独立改写集上分析重排分数、筛选阈值与误删率，再决定是否调整策略。

[身份和属性匹配源码](../packages/memory/src/graph-core/recall/direct-person-target.ts) · [回归测试](../packages/memory/src/graph-core/eval/direct-person-target.test.ts) · [逐题评分对数](graph-recall-pairs.md)

## 二、为什么公交停运？

```mermaid
flowchart LR
    A[暴雨] -->|导致| B[道路积水]
    B -->|导致| C[公交停运]
    D[设备故障] -->|导致| C
    C -.->|时间先后| E[行程取消]
```

追溯原因时，从“公交停运”沿已审核的因果边反向搜索。第一跳找到道路积水、设备故障，第二跳补齐暴雨到道路积水的路径。系统保留逐跳依据，不生成“暴雨直接导致公交停运”的新边。

相反，问 **“为什么行程取消？”** 时，图里只有时间顺序。演示工具仅返回目标事件及 `target-only` 状态。一次提出两个竞争意图时返回 `needs-clarification`。桌面端的[可回答性判断](graph-answerability.md)属于另一层处理。

### 比较跳数

6 个虚构场景，30 条事实，24 条审核关系，每个场景配 8 道模板题。固定词法检索、起点上限、节点与边数预算，改变最大遍历深度。每题在各跳数下各运行一次，共 144 条记录。

| 最大跳数 | 完整路径命中 | 标注关系召回率 | 边界检查 |
| ---: | ---: | ---: | ---: |
| 0 | 0/36 | 0% | 12/12 |
| 1 | 12/36 | 69.23% | 12/12 |
| 2 | 36/36 | 100% | 12/12 |

完整命中要求起点、方向、全部标注路径正确，且无多余关系。对照题检查时间先后与因果的区分、复合意图的澄清。该测试验证预设图上的遍历逻辑，无法据此判断真实对话的抽取质量、最终答案正确率或相对向量检索的优势。

[场景与事实](../packages/memory/src/graph-core/fixtures/reviewed-recall-demo.ts) · [解析关系方向](../packages/memory/src/graph-core/recall/query-plan.ts) · [遍历与预算](../packages/memory/src/graph-core/recall/graph-recall-service.ts) · [评测脚本](../packages/memory/src/graph-core/eval/run-reviewed-hop-comparison.mjs)

## 三、让 Agent 调用检索

安装依赖后，在根目录运行 `node scripts/graph-recall-demo.mjs` 即可看到以下结果。脚本通过 STDIO 发起初始化、列出工具并调用 `recall_graph`，核对状态和原文引用。

```text
为什么公交停运？ maxHops=2 relation-evidence
  R1 道路积水导致公交停运。
  R2 设备故障也导致公交停运。
  R3 暴雨导致道路积水。
```

如果要用自己的 MCP 客户端，按 [MCP 服务说明](../apps/mcp/README.md) 设置独立测试文件并启用 `CONTINUUM_MEMORY_MCP_GRAPH_DEMO=1`，通过 STDIO 调用只读工具 `recall_graph`。下面给出工具参数。

```json
{"query":"为什么公交停运？","maxHops":2}
```

[工具实现](../apps/mcp/graph-demo.ts)限制跳数为 0 至 2，拒绝多余字段，校验引用并返回来源片段。该工具读取虚构内存图，和 V3 的写入工具使用不同数据源。

## 四、复现实验

在 Node.js 24、pnpm 9 环境下运行以下命令。报告文件名需使用新路径。

```sh
git clone --branch feat/graph-core https://github.com/xunmiao1031/continuum-memory.git
cd continuum-memory
pnpm install --frozen-lockfile
node scripts/graph-recall-demo.mjs
node packages/memory/src/graph-core/eval/run-reviewed-hop-comparison.mjs --output reviewed-hop-report.json
```

报告中的 `actualPaths` 记录真实遍历顺序，`missingEdges` 与 `unexpectedEdges` 可用于定位错误。

人物筛选实验另外需要已校验的本地 [BGE 向量模型](entity-vector-local-recall.md)和[交叉编码器](local-cross-encoder-experiment.md)。为环境变量 `BGE_DIR`、`RERANKER_DIR` 分别指定模型目录后，在 PowerShell 运行以下命令。

```powershell
node packages/memory/src/graph-core/eval/run-cross-topic-model.mjs --model-dir "$env:BGE_DIR" --reranker-dir "$env:RERANKER_DIR" --target-ablation --min-logit 0 --report l1-target-ablation.json
node scripts/graph-recall-stats.mjs l1-target-ablation.json
```

本次对照使用 Xenova/bge-small-zh-v1.5 与 Xenova/bge-reranker-base 的 q8 模型。脚本只统计 `candidateCoverageApplicable` 为真的题，核对三组题号与标注相同后，逐题累加 `pairScores[].pairs`。不要将私有记忆、个人模型路径或原始调试日志提交到仓库。
