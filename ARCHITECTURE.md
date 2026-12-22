# 架构（从撸毛助手骨架改）

## 1. 产品定位
- 名称（暂定）：资金费率雷达 Funding Radar。
- 本地电脑版（Windows／Mac），Node 22+，只在 127.0.0.1 开服务，用浏览器 App 视窗打开（沿用撸毛助手做法）。
- 只读：抓公开行情 → 计算 → 排行／提醒／建议。**没有任何下单能力**。

## 2. 仓库
- **建议另开新仓库**（例：`nancyc0813-maker/funding-radar`），把撸毛助手的骨架复制过去再改。
  - 原因：撸毛助手已有使用者，且有自动更新；如果直接在原仓库改，下一次签名更新会把所有撸毛用户的工具整个换掉。
  - 如果使用者坚持在原仓库改：必须先发一版公告、改 `REPO` 和更新清单路径，且要使用者明确同意后才动。

## 3. 可直接沿用的模组（从 airdrop-farmer `v1.2.3-wip` 分支）
| 模组 | 用途 | 改法 |
|---|---|---|
| `run.mjs` | 守护程式、当掉自动重开、更新失败自动退回 | 原样沿用 |
| `lib/updater.mjs` | Ed25519 签名更新、SHA-256 核对 | 改 `REPO`、换一组新的签章公钥（新产品新钥） |
| `lib/store.mjs` | 原子写档＋.bak 救回 | 原样沿用 |
| `lib/tg.mjs` | 使用者自己的 TG 机器人推播 | 原样沿用，讯息格式重写 |
| `lib/safeerr.mjs`、`lib/redact.mjs` | 错误只记种类、诊断报告遮金钥 | 沿用，错误码表改成行情类 |
| `install.mjs`、`mac-install.sh`、`.bat`、`win-node.ps1` | 安装、开机自启 | 改名称与路径（避免跟撸毛助手冲突，资料夹改 `funding-radar`） |
| `ui/i18n.mjs` 架构 | 多语言 | 沿用架构，文字全部重写 |
| `server.mjs` 的 HTTP 骨架、条款同意、诊断报告、版本更新页 | 本地 API | 留骨架，业务路由全部重写 |

## 4. 必须删掉的模组（不准带进新产品）
`lib/vault.mjs`、`lib/auto/*`（gate、wallet、runner、cdp、calldata、policy、proxy、page）、`lib/evm.mjs`、`lib/onchain.mjs` 的签名相关、`lib/vendor/noble-*`、`scure-*`（私钥与签名用）、`lib/sybil.mjs`、所有空投来源 `lib/sources/*`。
→ 删完跑 `tools/no_trade_check.mjs` 确认没有残留。

## 5. 新模组
```
lib/ex/            每家交易所一个适配器（只读）：binance.mjs okx.mjs bybit.mjs bitget.mjs gate.mjs mexc.mjs hyperliquid.mjs …
  共同介面：
    listPerps()        → [{ex, sym, base, quote, settle:'USDT'|'USDC'|'COIN', intervalH, nextFundingTs, cap, floor}]
    funding(sym?)      → [{ex, sym, rate, predicted?, nextTs, intervalH, at}]
    fundingHistory(sym, from, to)
    marks()            → [{ex, sym, mark, index, oi, oiUsd, vol24hUsd, at}]
    spot()             → [{ex, sym, bid, ask, last, vol24hUsd, at}]
    borrow()?          → 公开的借贷利率（有才做）
    fees()             → 标准费率（VIP0，来源网址＋抓取日期；不能用 API 取得的就写死在 data/fees.json 并标日期，画面显示「可在设定改成你的等级」）
lib/norm.mjs       币种对齐（1000PEPE、kPEPE、PEPE 等别名表，research/ 里有）
lib/calc/          纯函数，全部要单元测试
    annualize.mjs      年化：rate × (24/intervalH) × 365（显示时同时给 8h 等值与年化，标明计算口径）
    carry.mjs          现货＋永续对冲的净收益、保本天数
    xex.mjs            跨所费率差净收益（两边结算週期不同要分开算）
    basis.mjs          基差、基差年化
    risk.mjs           爆仓距离、所需保证金、资金佔用、风险分数
lib/collector.mjs  排程抓资料（遵守各家 rate limit、退避、失败记原因）
lib/db.mjs         历史资料存 data/hist/*.ndjson（按日分档，可设定保留天数）
lib/alerts.mjs     提醒规则引擎（使用者自己设的条件，预设全关）
lib/advice.mjs     建议产生器：把计算结果转成「可以怎么做＋要注意什么」的文字（不是下单）
ui/                新介面（见 FEATURES.md 页面清单）
tools/no_trade_check.mjs  红线扫描（见 SAFETY.md）
test/fixtures/     各交易所真实回传录档
```

## 6. 资料流程
collector 按频率抓 → 写记忆体快取＋历史档 → calc 算出机会 → advice 产生建议 → UI 拉 `/api/*` 显示；alerts 比对条件 → TG 推播。
每笔数字都带 `{ex, at, src}`，画面一律显示来源与时间。

## 7. 抓取频率（预设，可在设定改）
- 资金费率与标记价格：60 秒一次（各家批次端点一次拿全部币，不逐币打）。
- 现货价格：60 秒。
- 历史资金费率：启动补抓最近 30 天，之后每次结算后补一笔。
- 手续费表：每天一次。
具体每家端点与限速见 `research/exchanges_api.json`。
