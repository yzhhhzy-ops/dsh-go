# dsh-go · 围棋

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
[![declauded](https://raw.githubusercontent.com/delip/declauded/main/declauded.svg)](https://github.com/delip/declauded)

DeepSeek Harness 里的围棋插件：KataGo 引擎对弈、复盘、数子，左侧栏点开就能下，也能通过工具让 agent 下。

## 截图

| 开一局 | 对局中（带复盘） | 五子棋 |
|---|---|---|
| ![开一局](assets/screenshots/go-start.png) | ![对局中](assets/screenshots/go-midgame.png) | ![五子棋](assets/screenshots/gomoku.png) |

## 依赖

- 装了 DSH（DeepSeek Harness）≥ 0.2.3 的机器
- Node.js ≥ 22
- **KataGo 引擎（自己下载，不随包）** —— 见下

### 怎么把引擎装上

引擎**不随这个仓库**（几百 MB，还分系统和显卡），要自己下：

1. 去 KataGo 的 GitHub Releases 下对应平台的可执行文件：<https://github.com/lightvector/KataGo/releases> 。Windows 版解压出来有 `katago.exe` 和几个 dll；本项目在 **v1.11.0 + OpenCL 后端** 上测过。
2. 下网络权重：Releases 页里附了网络文件，也可以去 <https://katagotraining.org/> 找最新的（`*.bin.gz`）。**两个网络都放 `networks/` 目录**：对弈用的重命名成 `陪练.bin.gz`，复盘/形势用的重命名成 `分析.bin.gz`（名字是代码里写死的，或者改 `src/engine.js` 的 `陪练网络` / `分析网络`）。
3. 配置文件：把 KataGo 自带的 `gtp_custom.cfg` 和 `analysis_example.cfg` 拷进引擎目录，改两处：
   - `logDir` / `homeDataDir` 指到你自己能写的目录（缓存、OpenCL tuning 都在那儿）
   - `analysis_example.cfg` 里设 `reportAnalysisWinratesAs = BLACK`（代码按这个读胜率）
4. 目录摆成这样：

```
~/.dsh/tools/katago/
  katago.exe
  *.dll
  networks/陪练.bin.gz
  networks/分析.bin.gz
  gtp_custom.cfg
  analysis_example.cfg
```

默认去 `~/.dsh/tools/katago/` 找，也可以用环境变量 `DSH_GO_ENGINE` 指到别处。

- cfg 不能带 BOM，路径用正斜杠。
- Windows 上实测；别的系统得把 `engine.js` 里的 `katago.exe` 改成对应可执行文件名。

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

## 称呼（设置里能改）

棋盘提示和页面里的称呼默认是通用的「我 / 用户 / deepseek」，在 DSH 插件详情页的配置（或插件页上的称呼框）里有三个字段可以改：

| 字段 | 默认 | 是什么 |
|---|---|---|
| 自称 | 我 | 棋盘提示里怎么称呼自己 |
| 对方称呼 | 用户 | 跟人下棋时怎么称呼对面 |
| 名字 | deepseek | 棋谱、胜负里用的名字 |

用自己的设定填这三个格子就行，不用改代码。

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
