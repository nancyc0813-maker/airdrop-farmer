# 撸毛助手 · Airdrop Farmer · Trợ lý săn Airdrop · 에어드랍 파밍 도우미 · エアドロップ助手

## 安装

**Mac**：打开「终端机」，贴上这一行按 Enter：

```
curl -fsSL https://raw.githubusercontent.com/nancyc0813-maker/airdrop-farmer/main/mac-install.sh | bash
```

没有 Node.js 会自动下载官方版并核对档案，不用管理员密码、不会被系统挡。装好后桌面会出现图示，开机登入后自动在背景运行。

**Windows**：先装 Node.js（LTS）：https://nodejs.org ；再按本页绿色的「Code」→「Download ZIP」，全部解压后双击 `①双击安装（Windows）.bat`。

**自动更新**：装好后不用再下载。程式每 15 分钟检查一次，有新版就自动换上（你的设定和纪录不会动；新版打不开会自动退回旧版）。在「设定 → 版本更新」可以看版本、手动检查。

**出问题**：「设定 → 运行纪录 → 复制诊断报告」，整段贴给你的 AI 或开 Issue（报告里的金钥、网址密码已自动遮住）。

移除：Windows 双击 `移除（Windows）.bat`；Mac 在终端机执行 `bash ~/Library/Application\ Support/lumao/移除（Mac）.command`（你的资料不会删）。

- EN: Mac — open Terminal, paste the line above, press Enter (Node.js is downloaded and verified automatically, no admin password). Windows — install Node.js, Code → Download ZIP, extract, double-click the .bat. Updates install automatically.
- VI: Mac — mở Terminal, dán dòng lệnh ở trên rồi nhấn Enter. Windows — cài Node.js, Code → Download ZIP, giải nén, nhấp đúp file .bat. Tự động cập nhật.
- KO: Mac — 터미널에 위 명령 한 줄을 붙여넣고 Enter. Windows — Node.js 설치 후 Code → Download ZIP, 압축 해제, .bat 더블클릭. 자동 업데이트.
- JA: Mac — ターミナルに上の 1 行を貼り付けて Enter。Windows — Node.js をインストールし、Code → Download ZIP、解凍して .bat をダブルクリック。自動アップデート。

🔒 不碰私钥；只有你开「自动任务」时才会透过你自己的钱包插件或 OKX／币安官方 AI 钱包签名，每一笔先过安全规则，高风险动作一定要你亲自批准；只在本机 127.0.0.1 运行，资料存在 `data/`。所有筛选条件预设关闭，由你自己设定。只整理公开来源的事实，不是投资建议（DYOR）。

## 🤖 自动任务（Mac／Windows 都能用）

- 需要：Node.js 22 以上＋ Chrome／Edge／Brave 任一个。
- 用法：在「我的撸毛」的项目卡片打开「自动任务」→ 按「录制」→ 在跳出的「撸毛专用浏览器」照平常做一次 → 回来按「存成任务脚本」→ 之后按「跑一次」或开「自动」。
- 钱包三选一：
  1. 自己的钱包插件（预设）：在撸毛专用浏览器里安装，要签名时你自己按确认。
  2. OKX AI 钱包（可全自动）：终端执行 `npx -y @okxweb3/onchainos-installer install`，再 `onchainos wallet login 你的邮箱`。
  3. 币安 AI 钱包（只做链上交易，网站登入大多不行）：`npm install -g @binance/agentic-wallet`，`baw auth signin`，并在币安 App 打开开发者模式。
- 安全规则：紧急全停、每笔／每天金额上限、陌生网站先问你、无上限授权／Permit／转币给别人一律要你亲自批准、遇到验证码或找不到按钮就停下来等你（不会假装完成）、每一步存截图。不破解验证码、不做多开防侦测。

## 🔥 X 热门（选用）
设定 → 链上查询金钥 → 填自己的 GetXAPI 或 TwitterAPI.io 金钥后，「发现」左侧会多一个「X 热门」：每 12 小时抓一次每个还能撸的项目，最近 24 小时别人 @ 它或贴它官网的推文数、互动数和 1 万粉以上大号数量。费用由你选的服务收取（GetXAPI 约 0.001 美元／次，抓 100 个项目一天约 0.2～0.6 美元）。金钥只存在你的电脑。

## 🛠 回报问题（隐私说明）
设定 → 运行纪录 → 「回报给开发者（TG）」：工具会先把诊断报告复制好，再打开开发者的 Telegram 机器人 [@Nancy0813_bot](https://t.me/Nancy0813_bot)，你自己贴上、按送出。

- **工具不会自动上传任何东西**，也不经过任何收件站；要不要送、送什么，都是你在 Telegram 里自己决定
- 送出前可以按「看看会送出的内容」，看到的就是复制出来的全部内容
- 诊断报告只有：工具版本、作业系统、资料来源状态、自动任务结果、最近的运行纪录
- 运行纪录只记程式的状态和错误种类（[`lib/safeerr.mjs`](lib/safeerr.mjs)），从源头就不记金钥、网址、钱包地址、档案路径
- ⚠️ **我们绝不会主动私讯你，也绝不会跟你要私钥、助记词，或叫你连钱包「修复」。有人这样做就是诈骗。**
