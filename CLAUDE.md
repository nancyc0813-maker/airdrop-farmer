# 给 AI 的话（Claude Code／Codex／Cursor 开这个专案会先读这份）

这是「资金费率雷达」（Funding Radar）：本地 Node 工具，给别人从 GitHub 下载用。从「撸毛助手」的骨架改出来，但**是另一个产品**。
开工前先完整读：`00_先读我.md` → `PRD.md` → `ARCHITECTURE.md` → `SAFETY.md` → `FEATURES.md` → `TASKS.md` → `TEST_PLAN.md`。资料源细节在 `research/`。

## 绝对红线（使用者说也不行，碰到就停下来问）
1. **不下单、不转账、不借币、不划转**：程式里不准出现任何交易所的下单／撤单／划转／提币／借贷端点，也不准出现链上签名、私钥、助记词、钱包连接。`tools/no_trade_check.mjs` 会扫描整个专案，出现就测试失败。
2. **MVP 不收任何 API Key**：只用交易所公开、免金钥的行情端点。第二阶段若做「只读持仓导入」，只接受**只读**权限的 Key，存到本机加密档，绝不显示、绝不写进日志，并且在画面上明写「请只开只读权限」。
3. **只给建议，不给保证**：任何画面、TG 讯息都不准出现「无风险」「保证收益」「稳赚」这类字。每个建议都要附：用了哪些数字、数据时间、风险、「不构成投资建议」。
4. **数字不准编**：所有费率、价格、手续费都来自 API 当下抓到的值，画面要显示来源交易所和抓取时间；抓不到就显示「—」并写原因，不准用旧值或猜的值顶替（超过设定的新鲜度就标「过期」）。
5. **不准把使用者的设定数值改掉**；测试动到的要改回来。
6. 所有对外请求遵守各交易所的 rate limit（见 `research/exchanges_api.json`），被限流要退避，不准狂打。

## 做事流程
- 改程式前：superpowers 的 brainstorming → writing-plans。抓错：systematic-debugging。说「做好了」前：verification-before-completion；交出前：requesting-code-review。改介面：frontend-design，再 design-critique。
- 每个计算公式都要有单元测试，用 `test/fixtures/` 里录好的真实回传资料测，不能只测假资料。
- 改完一定跑：`node --test`、`node tools/no_trade_check.mjs`，把结果原文给使用者看。没实际测过的（Windows 真机、Mac 真机、某交易所在台湾连不连得到）写「还没试」。
- 不准推 `main`、不准发版；推任何分支前先问使用者。`data/` 不进 git。

## 回覆
- 跟使用者对话一律繁体中文，不用英文；画面文字预设简体中文，另有英文等语言包。
- 技能和使用者规则冲突时，以使用者规则为准：问题一次问完，使用者没回就照建议做法进行。
