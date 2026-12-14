# Codex 本地 MCP 验证入口

`server.ts` 通过 STDIO 向 Codex 提供 `remember`、`recall`、`list`、`forget` 四个工具，复用现有 V3 记忆存储、内容安全检查和召回逻辑。作用域固定为 `ownerId=local-user`、`agentId=codex`；工具参数不能切换到其他用户或 Agent。`remember` 会尝试本地 UIE-base，并在返回值中标出未审核建议；模型失败时回退规则，但明确提交的原句仍按原有手动写入语义保存。UIE 建议不存入图。

启动前必须设置 `CONTINUUM_MEMORY_MCP_DATA_PATH`，并用 Node.js 和 `tsx` 运行 `server.ts`。本验证入口把数据存为本地 JSON 明文，因此只用于虚构测试数据；`forget` 是逻辑删除，记录仍保留在文件中。它不会自动读取或保存 Codex 对话。

在 Codex 中把它注册为 STDIO MCP 服务后，新会话可调用上述四个工具。注册命令应指向本机实际的 Node.js、`tsx/dist/cli.mjs` 和 `server.ts` 绝对路径，并通过 `--env CONTINUUM_MEMORY_MCP_DATA_PATH=...` 指定独立测试数据文件。

## 图召回演示

在仓库根目录安装依赖后，使用 Node.js 24 运行 `node scripts/graph-recall-demo.mjs`。这个[示例客户端](../../scripts/graph-recall-demo.mjs)为子进程设置独立的临时数据路径和演示开关，调用真实 STDIO 服务，检查下面四组查询的状态与引用。无需配置模型或连接自己的记忆库。

额外设置 `CONTINUUM_MEMORY_MCP_GRAPH_DEMO=1` 后，`tools/list` 会列出只读 `recall_graph`。
该工具调用现有 V4/L2 检索，读取独立的虚构内存图，并返回路径、关系引用、原文片段与检索覆盖状态。
默认工具列表仍提供原有 V3 操作。`remember` 和 `forget` 操作的是 V3 测试文件，图演示数据每次启动重新构建。

| 调用参数 | 可检查的返回结果 |
| --- | --- |
| `{"query":"为什么公交停运？","maxHops":2}` | 返回道路积水、设备故障两个直接原因及暴雨的上游路径，可逐条核对关系引用与原文。 |
| `{"query":"为什么公交停运？","maxHops":1}` | 返回直接原因，同时暴露深度边界。 |
| `{"query":"为什么行程取消？","maxHops":2}` | 返回已知事件及 `target-only`，已记录的先后关系不会当作原因。 |
| `{"query":"为什么公交停运，以及暴雨导致了什么？"}` | 返回 `needs-clarification`。 |

对照报告的生成方法见 [图召回跳数对照](../../packages/memory/src/graph-core/eval/README.md#图召回跳数对照)。
