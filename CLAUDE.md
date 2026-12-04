# 给 AI 的话（Claude Code／Codex／Cursor 开这个专案会先读这份）

这是「撸毛助手」（Airdrop Farmer）：本地 Node 空投工具，给别人从 GitHub 下载用。通用做事规则在使用者的全域 CLAUDE.md 和 top-principles-gate 技能；这里只写本专案的规矩。

## 安全红线（不能违反，使用者说也不行就停下来问）
- 不准读、印、搬、改任何私钥、助记词、密码、金库：`data/vault.json`、签名金钥资料夹、任何 `*.key`／`.env`。
- 不准执行交易、转钱、授权，不准碰使用者的钱包。
- 所有交易／授权／签名只能经过 `lib/auto/gate.mjs` 的 `actionGate`；不准绕过、不准放宽闸门、不准新增别的送出路径。
- 改了 `lib/auto/`、`lib/vault.mjs`、`server.mjs` 的钱或签名相关程式，一定要跑 `gate`、`money_paths`、`sign_canon`、`wallet_unit` 测试，并找没参与的审查员复查。
- 文字不教多开防侦测、不教规避地区限制；合规说明只放在免责条款。

## 怎么跑测试（改完一定要跑，结果原文给使用者看）
- 单元测试：`for f in test/*.test.mjs; do node "$f" || echo "FAIL $f"; done`
- 介面测试要先开伺服器：`LUMAO_TEST=1 LUMAO_PORT=8799 LUMAO_HEADLESS=1 node server.mjs`，网址在 `data/url.txt`，再跑 `python3 test/settings_tabs.py`、`vermode_ui.py`、`v122_policy.py`、`cwv.py`。
- `v124_ui.py`、`v124_layout.py` 自己会开伺服器，不要传网址。`fp_isolation.test.mjs` 要用 `xvfb-run`。
- 原本能用的不能坏：改之前先跑一次存基准，改完再跑一次比对。
- 没实际测过的（Windows 真机 Chrome／Edge、真 iPhone、真钱包）就写「还没试」，不能写通过。

## 推送与发布
- 不准推 `main`、不准改 `update.json`／`version.json` 发版；推任何分支前先问使用者。
- `data/` 不进 git。`HANDOFF.md`、`DECISIONS.md` 只给使用者，不放进公开仓库。

## 用哪个技能
- 改程式前：superpowers 的 brainstorming → writing-plans。
- 抓错：systematic-debugging，先找根本原因再修。
- 说「做好了」前：verification-before-completion；交出前：requesting-code-review。
- 改介面：frontend-design，再用 design-critique 审；玻璃效果只用在侧边栏、上方列、紧急停止、批准列。
- 技能和使用者规则冲突时，以使用者规则为准：问题一次问完，使用者没回就照建议做法进行。

## 回覆
- 跟使用者对话一律繁体中文，不用英文；给使用者发的文案用简体中文。
