# 人物事实召回实验明细

数字为交叉编码器实际评分的查询与候选对数。H 为基线，J 加身份约束，K 加身份和属性约束。仅统计三组共同的候选覆盖评测题。

| 合成题 ID | H | J | K |
| --- | ---: | ---: | ---: |
| city-colloquial | 7 | 7 | 1 |
| city-direct | 7 | 7 | 7 |
| city-rewrite | 7 | 7 | 1 |
| drink-colloquial | 9 | 9 | 9 |
| drink-direct | 7 | 7 | 2 |
| drink-negative | 7 | 7 | 7 |
| drink-rewrite | 9 | 9 | 9 |
| job-colloquial | 7 | 7 | 1 |
| job-direct | 7 | 7 | 7 |
| job-rewrite | 7 | 7 | 7 |
| meeting-direct | 9 | 9 | 9 |
| meeting-rewrite | 9 | 9 | 9 |
| milk-direct | 7 | 7 | 7 |
| multiple | 7 | 7 | 7 |
| negative-question | 7 | 7 | 7 |
| other-job | 2 | 2 | 1 |
| other-person | 2 | 2 | 1 |
| past | 7 | 7 | 7 |
| project-direct | 7 | 7 | 7 |
| project-rewrite | 9 | 9 | 9 |
| updated | 7 | 7 | 7 |
| 评分对数合计 | 147 | 147 | 122 |
| 标注证据全部进入候选池的题数 | 21/21 | 21/21 | 21/21 |

K 相对 H 减少 17.0% 的评分对。
