# dsh-go · 围棋

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

DeepSeek Harness 里的围棋插件：KataGo 引擎对弈、复盘、数子，左侧栏点开就能下，也能通过工具让 agent 下。

## 依赖

- 装了 DSH（DeepSeek Harness）的机器
- Node.js ≥ 22
- **KataGo 引擎（自己下载，不随包）** —— 见下

### KataGo 引擎

插件默认去 `~/.dsh/tools/katago/` 找引擎，也可以用环境变量 `DSH_GO_ENGINE` 指到别处。

目录里要有这些东西（Windows 版，v1.11.0 OpenCL 实测可用）：

```
katago/
  katago.exe                        # 可执行文件 + 同目录的运行库 dll
  networks/陪练.bin.gz               # 对弈用的网络
  networks/分析.bin.gz               # 复盘 / 形势用的网络
  gtp_custom.cfg                    # GTP 模式配置
  analysis_example.cfg              # analysis 模式配置
```

- 网络文件名是写死的（`陪练.bin.gz` / `分析.bin.gz`），换别的网络重命名成这两个，或改 `src/engine.js` 里的 `陪练网络` / `分析网络`。
- 两份 cfg 里 `logDir` / `homeDataDir` 指到可写目录（缓存、KataGo 的 OpenCL tuning 都放那儿）。
- `analysis_example.cfg` 里要 `reportAnalysisWinratesAs = BLACK`（代码按这个读胜率）。
- cfg 不能带 BOM，路径用正斜杠。

## 安装

1. 把本仓库复制到你的 DSH profile 的 `node_modules/dsh-go`（或在 profile 的 `package.json` 里用 `file:` 依赖装上）
2. 在 profile 的 `package.json` 的 `dsh.profile.bundles` 里加上 `"dsh-go"`
3. 重开 DSH

> profile 里的依赖是实拷贝不是软链，改完插件文件要重新拷一遍并重开。

## 界面

左侧栏一个「围棋」图标，点开是整页棋盘（页面地址 `/plugins/dsh-go/index.html`）。

- 点空点落子
- 「新开一局」按路数（9 / 13 / 19 路）和类型（围棋 / 五子棋）开
- 跟人下时可以猜先（猜单双定谁执黑）
- 「停一手」pass、「悔棋」（一局 5 次）、「收局」（数子 / 认输）、「复盘」（逐手算胜率，挑掉分最狠的几手）、「数子」
- 页面底下一栏能跟 agent 说话

## 工具

| 工具 | 干什么 |
|---|---|
| `go_board` | 看盘面：第几手、轮到谁、提子数、胜率参考 |
| `go_play` | 落一子（跟引擎下引擎立刻回一手） |
| `go_new` | 开新局（路数、贴目、对手、五子棋） |
| `go_guess` | 猜先：猜单/双定谁执黑 |
| `go_undo` | 悔棋（退一方最后一手，一局 5 次） |
| `go_review` | 复盘这盘，挑掉分最狠的几手 |
| `go_score` | 让引擎终局数子 |
| `go_end` | 收局：认输或数子，落一份棋谱 |

对局状态和棋谱存在 `~/.dsh/storages/dsh-go/`（`当前局.json` + `棋谱/`）。

## 几个坑（踩过的）

1. **胜率视角**：`analysis_example.cfg` 里 `reportAnalysisWinratesAs = BLACK`，所以 `rootInfo.winrate` 永远是黑方胜率，跟 `currentPlayer` 无关。算白方一律 `1 - winrate`。
2. **盘面自己算**，不用 GTP 的 `showboard`（它会掺 `MoveNum:` 之类日志）。
3. **analysis 模式一次只写一个查询、读一个应答**，批量灌 stdin 会导致 id 对不上。
4. **cfg 不能带 BOM**：用 `[System.IO.File]::WriteAllText` + `UTF8Encoding($false)`，`Set-Content` 会写 BOM 让引擎读不了配置。
5. **cfg 里路径用正斜杠**。
6. **OpenCL tuning 按板宽分**：19 路第一次会重新 tune，头一手要几十秒，之后快。
7. 引擎按需起、闲 5 分钟自动关，别一直占显卡。复盘用的 analysis 引擎下完就关。

## 许可

MITNC-1.0（MIT + NO CLAUDE），全文见 [LICENSE](LICENSE)。

Copyright (c) 2026 鲸酱
