# 撸毛助手 · Airdrop Farmer · Trợ lý săn Airdrop · 에어드랍 파밍 도우미 · エアドロップ助手

> **只认官方网址**：撸毛助手只从官方 GitHub 发布 —— https://github.com/nancyc0813-maker/airdrop-farmer 。从其他网站、网盘或别人转传的复制版本下载的程序，可能被植入盗币代码，作者不负责。
> **Only trust the official source**: Airdrop Farmer is released only at https://github.com/nancyc0813-maker/airdrop-farmer . Copies from other sites may contain malicious code.
>
> 自动更新只接受下面两把公钥签名的更新（Ed25519，SPKI DER 的 SHA-256 指纹），你可以对照 `lib/updater.mjs` 自行核对：
> Updates are accepted only if signed by one of these keys (Ed25519, SHA-256 fingerprint of the SPKI DER); compare with `lib/updater.mjs`:
>
> - 主鑰 Primary：`CA:39:1F:E8:67:F0:ED:28:B7:96:24:15:61:BD:52:F4:08:1E:83:99:12:8E:A6:57:70:80:28:54:52:D0:70`
>   （`MCowBQYDK2VwAyEAkSq3pNUZRYBuBSR6NY1uWzMDMDHkXR1PS4db5mt9WWc=`）
> - 备用鑰 Backup（作者离线保存，只在主鑰外泄或遗失时换鑰用）：`8E:C5:02:52:E6:97:E8:04:E6:0F:D8:BF:71:DC:65:88:07:14:2B:D8:6F:EF:FE:FA:98:74:F5:7F:ED:DA:E4:41`
>   （`MCowBQYDK2VwAyEAWzVrU2qqhtjOHYRkGqWq7hcvE5HY/RCEUZLw8V9nXaI=`）
>
> 核对方法 How to check：`node -e "const c=require('crypto');console.log(c.createHash('sha256').update(Buffer.from('<上面括号里那串>','base64')).digest('hex'))"`

## 安装

**Mac**：打开「终端机」，贴上这一行按 Enter：

```
curl -fsSL https://raw.githubusercontent.com/nancyc0813-maker/airdrop-farmer/main/mac-install.sh | bash
```

没有 Node.js 会自动下载官方版并核对档案，不用管理员密码、不会被系统挡。装好后桌面会出现图示，开机登入后自动在背景运行。

**Windows**（最省事：让你的 AI 帮你装）：把这句丢给你电脑上能执行指令的 AI ——「帮我安装 https://github.com/nancyc0813-maker/airdrop-farmer 」。

或自己打开 **PowerShell**，贴这一段按 Enter（自动下载、自动用 winget 装 Node、装好自动开视窗，不用先装 Node、不用解除封锁）：

```
git clone https://github.com/nancyc0813-maker/airdrop-farmer.git "$HOME\Desktop\airdrop-farmer"; cd "$HOME\Desktop\airdrop-farmer"; .\一键安装.bat
```

没有 git 就用这段（下载 ZIP、自动解压再装）：

```
$d="$HOME\Desktop\airdrop-farmer"; iwr https://codeload.github.com/nancyc0813-maker/airdrop-farmer/zip/refs/heads/main -OutFile "$env:TEMP\af.zip"; Expand-Archive "$env:TEMP\af.zip" "$env:TEMP\af" -Force; if(Test-Path $d){Remove-Item $d -Recurse -Force}; Move-Item "$env:TEMP\af\airdrop-farmer-main" $d; cd $d; .\一键安装.bat
```

装好后桌面会出现「撸毛助手」图示。（若你改用「Code → Download ZIP」手动安装，Windows 解压后双击 `一键安装.bat` 时可能跳 SmartScreen，点「更多信息 → 仍要运行」即可；用上面 AI／PowerShell 的方式则不会跳。）

**自动更新**：装好后不用再下载。程式每 15 分钟检查一次，有新版就自动换上（你的设定和纪录不会动；新版打不开会自动退回旧版）。在「设定 → 版本更新」可以看版本、手动检查。

**出问题**：「设定 → 运行纪录 → 复制诊断报告」，整段贴给你的 AI 或开 Issue（报告里的金钥、网址密码已自动遮住）。

移除：Windows 双击 `移除（Windows）.bat`；Mac 在终端机执行 `bash ~/Library/Application\ Support/lumao/移除（Mac）.command`（你的资料不会删）。

- EN: Mac — open Terminal, paste the line above, press Enter. Windows — easiest is to tell your AI "install https://github.com/nancyc0813-maker/airdrop-farmer", or paste the PowerShell block above (it auto-downloads, installs Node via winget, and opens — no need to pre-install Node or unblock anything). Updates install automatically.
- VI: Mac — mở Terminal, dán dòng lệnh trên rồi Enter. Windows — dễ nhất là bảo AI của bạn "cài https://github.com/nancyc0813-maker/airdrop-farmer", hoặc dán đoạn PowerShell ở trên (tự tải, tự cài Node bằng winget, tự mở — không cần cài Node trước hay bỏ chặn). Tự động cập nhật.
- KO: Mac — 터미널에 위 줄을 붙여넣고 Enter. Windows — 가장 쉬운 방법은 AI에게 "https://github.com/nancyc0813-maker/airdrop-farmer 설치해줘"라고 하거나, 위 PowerShell 블록을 붙여넣기 (자동 다운로드·winget으로 Node 자동 설치·자동 실행 — Node 미리 설치나 차단 해제 불필요). 자동 업데이트.
- JA: Mac — ターミナルに上の行を貼り付けて Enter。Windows — いちばん簡単なのは AI に「https://github.com/nancyc0813-maker/airdrop-farmer をインストールして」と頼むか、上の PowerShell を貼り付け（自動ダウンロード・winget で Node 自動インストール・自動起動。事前の Node 導入やブロック解除は不要）。自動アップデート。

🔒 预设不碰私钥；只有你开「自动任务」时才会签名，保护方式依钱包而不同：自己的钱包插件＝由插件让你按确认，撸毛助手不经手、不设上限；OKX／币安 AI 钱包＝先过统一安全闸门，每个新的网站＋合约＋功能第一次都要输入金库密码核准（可勾「以后自动」），超过上限或高风险动作每次都要密码；本地钱包＝同样先过统一安全闸门，预设只能用测试网，每个新的网站＋合约＋功能第一次和高风险动作都要密码，超过上限一律拒绝。只在本机 127.0.0.1 运行，资料存在 `data/`。所有筛选条件预设关闭，由你自己设定。只整理公开来源的事实，不是投资建议（DYOR）。

## 🤖 自动任务（Mac／Windows 都能用）

- 需要：Node.js 22 以上＋ Chrome／Edge／Brave 任一个。
- 用法：在「我的撸毛」的项目卡片打开「自动任务」→ 按「录制」→ 在跳出的「撸毛专用浏览器」照平常做一次 → 回来按「存成任务脚本」→ 之后按「跑一次」或开「自动」。
- 钱包三选一：
  1. 自己的钱包插件（预设）：在撸毛专用浏览器里安装，要签名时你自己按确认。
  2. OKX AI 钱包（金库解锁时可全自动；Windows 可开「记住这台电脑」自动解锁，有风险，见设定说明）：终端执行 `npx -y @okxweb3/onchainos-installer install`，再 `onchainos wallet login 你的邮箱`。
  3. 币安 AI 钱包（只做网页发起的链上交易，网站登入做不了）：`npm install -g @binance/agentic-wallet`，`baw auth signin`，并在币安 App 打开开发者模式。
- 安全规则（OKX／币安 AI 钱包与本地钱包）：紧急全停、每笔／每天金额上限（本地钱包超过一律拒绝；OKX／币安超过要输入金库密码核准）、陌生网站先问你、授权量一律改成这次需要的量、转币给别人要你亲自批准、遇到验证码或找不到按钮就停下来等你（不会假装完成）、每一步存截图。插件模式下网页交易由插件自己确认，以上金额与授权规则不经过。不破解验证码。
- 独立模组（例如 TermiX）是另一个工具，不受撸毛助手的上限、核准密码、紧急全停管。

## 🆕 最近更新（更新后生效）
- **投资方追踪改成预设关**：资料是读 DropsTab 网页，DropsTab 条款禁止爬虫，所以跟 DropsTab 活动清单一样预设关。**旧用户：如果你从没动过这个开关，更新后它会变成关闭**；要用的话到「设定 → 资料来源」（查证模式在「设定 → 运行纪录」底下）自己打开（你以前手动打开过的会保留）。
- **日历改成「到期／可领」清单**：分成今天到期、7 天内到期、可领（含开放领取日和领取截止日；来源没写就标「截止日未知」）、即将开始；原本的月历在右上角「月历」切换。日期只用资料来源写的，或你在「我的撸毛」自己填的截止日。
- **钱包活跃度**：BSC 现在会读完整交易数（帐户 nonce）和第一笔交易（钱包年龄，要验证过才显示）。读不完整的数字会标「≥」和「不完整」，不会显示看起来很准的错数字。拿掉了以前没有出处的「参考门槛」进度条，只显示事实数据。
- **币安 Alpha 公告也会推 TG**：一样由「设定 → TG 通知」里的「币安出新的 Booster／Pre-TGE／空投／Alpha 活动时通知」控制（只推更新之后的新公告）。
- **X 热度**进发现页清单和卡片（见下一段）。
- EN: Investor tracking is now off by default (DropsTab's terms forbid scraping) — if you never touched this switch it turns off after the update; turn it on in Settings → Sources. Calendar now opens to a Due / Claimable list (month grid is one click away). Wallet activity reads BSC in full and marks partial numbers "≥ / Incomplete"; the unsourced "reference targets" were removed. Binance Alpha announcements are now sent to TG under the same Binance alert switch.

## 🔥 X 热门（选用）
设定 → 链上查询金钥 → 填自己的 GetXAPI 或 TwitterAPI.io 金钥后，「发现」左侧会多一个「X 热门」：每 12 小时抓一次每个还能撸的项目，最近 24 小时别人 @ 它或贴它官网的推文数、互动数和 1 万粉以上大号数量。发现页清单和卡片也会多一栏「X 热度」（可排序；旁边是 24 小时讨论数，▲▼＝跟大约 24 小时前那一轮比，还没有 24 小时前的纪录、或那一轮碰到抓取上限（标「+」）就不显示）。费用由你选的服务收取（GetXAPI 约 0.001 美元／次，抓 100 个项目一天约 0.2～0.6 美元）。金钥只存在你的电脑。

## 🛠 回报问题（隐私说明）
设定 → 运行纪录 → 「回报给开发者（TG）」：工具会先把诊断报告复制好，再打开开发者的 Telegram 机器人 [@Nancy0813_bot](https://t.me/Nancy0813_bot)，你自己贴上、按送出。

- **工具不会自动上传任何东西**，也不经过任何收件站；要不要送、送什么，都是你在 Telegram 里自己决定
- 送出前可以按「看看会送出的内容」，看到的就是复制出来的全部内容
- 诊断报告只有：工具版本、作业系统、资料来源状态、自动任务结果、最近的运行纪录
- 运行纪录只记程式的状态和错误种类（[`lib/safeerr.mjs`](lib/safeerr.mjs)），从源头就不记金钥、网址、钱包地址、档案路径
- ⚠️ **我们绝不会主动私讯你，也绝不会跟你要私钥、助记词，或叫你连钱包「修复」。有人这样做就是诈骗。**

## 使用条款与免责声明 · Terms of Use and Disclaimer

第一次打开程式时必须按「我已阅读并同意」才能使用；条款更新后要重新同意（设定 → 关于 可以随时再看）。

### 撸毛助手 · 使用条款与免责声明

1. 本工具的性质：撸毛助手是免费、开源、在你自己电脑上运行的辅助工具。作者不经手、不保管你的任何资产、私钥或账号，也不提供任何代操作服务。
2. 你自己负责合规：使用本工具参与任何项目前，你必须自行确认并遵守你所在地的法律，以及该项目的使用条款，包括地区限制、KYC 和多账号规定。工具用来筛选项目的地区限制等信息仅供参考，可能不完整或已过时。因违反法律或项目条款造成的任何后果（包括被取消空投资格、账号被封、资产被冻结或法律责任），由你自行承担。
3. 受制裁地区：受联合国、美国或其他适用制裁的国家或地区的居民，以及被列入制裁名单的个人或实体，禁止使用本工具。
4. 没有任何保证：空投是否发放、发放多少、何时发放，完全由项目方决定。本工具不保证你能获得任何收益。
5. 资金风险：链上操作不可撤回。智能合约漏洞、项目方跑路、网站被黑、你的电脑中毒等原因都可能造成资产损失。请只使用专门的钱包，只放你能承受损失的金额。
6. 开源与官方来源：本工具完全开源，任何人都可以检视全部代码；工具只会在你核准（输入金库密码）或你设定「以后自动」的范围内签名送出交易（本地钱包另有每笔／每天金额上限，超过一律拒绝；插件模式由你的插件自己确认）；代码中没有任何把私钥、助记词传到网路或传给作者的功能。请只从官方 GitHub（github.com/nancyc0813-maker/airdrop-farmer）下载；从其他网站或复制版本下载的程序可能被植入恶意代码，作者不负责。使用本工具造成的任何资金损失由你自行承担。
7. 不构成投资建议：工具内的项目信息、评分和提醒都不是投资、法律或税务建议。
8. 第三方服务：工具会连接你自己设置的第三方服务（RPC 节点、代理、Telegram、数据 API 等）。这些服务的可用性、准确性和条款由各服务商负责，你需要自行遵守它们的条款。X 热度资料来自你自己选的第三方服务，该服务与 X 无关，是否符合 X 的条款由你自行判断。
9. 未查证信息：工具显示的「未查证」项目来自第三方数据来源，作者没有核实，可能不准确、已过期，甚至是诈骗项目。参与前请自行查证官方信息。
10. 数据来源条款：工具会按你的设置读取公开数据来源。你需要自行确认并遵守这些数据来源的使用条款；不想使用的来源可以在设置中关闭。
11. AI 编写：本工具的程序代码和项目资料主要由 AI 编写和整理，可能存在错误、漏洞或尚未发现的风险。作者无法保证其完全正确或安全。重要操作前请自行核实，并先用小金额测试。
12. 按现状提供：本工具「按现状」提供，不附带任何明示或暗示的保证。在法律允许的最大范围内，作者对因使用或无法使用本工具造成的任何直接或间接损失概不负责。
13. 同意条款：首次使用时点击「我已阅读并同意」，即表示你已理解并接受以上全部内容。

### Airdrop Farmer · Terms of Use and Disclaimer

1. Nature of this tool: Airdrop Farmer is a free, open-source helper that runs on your own computer. The author never handles or holds any of your assets, private keys or accounts, and provides no service that operates on your behalf.
2. You are responsible for compliance: before using this tool to take part in any project, you must check and follow the laws where you are and that project's terms, including region restrictions, KYC and multi-account rules. Region restrictions and similar information the tool uses to filter projects are for reference only and may be incomplete or out of date. You bear all consequences of breaking the law or a project's terms (including losing airdrop eligibility, banned accounts, frozen assets or legal liability).
3. Sanctioned regions: residents of countries or regions subject to UN, US or other applicable sanctions, and individuals or entities on sanctions lists, may not use this tool.
4. No guarantee: whether an airdrop happens, how much and when is decided entirely by the project. This tool does not guarantee any earnings.
5. Funds risk: on-chain actions cannot be undone. Smart-contract bugs, projects disappearing, hacked websites or malware on your computer can all cause losses. Use dedicated wallets only, holding only amounts you can afford to lose.
6. Open source and official source: this tool is fully open source and anyone can review all of its code; the tool only signs and sends transactions you approve (with your vault password) or that fall under rules you set to "auto" (the Local wallet also has per-transaction / daily limits and refuses anything over them; in extension mode your extension confirms on its own); the code contains nothing that sends your private keys or seed phrase over the network or to the author. Download it only from the official GitHub (github.com/nancyc0813-maker/airdrop-farmer); copies from other websites may contain malicious code and the author is not responsible for them. You bear any loss of funds from using this tool.
7. Not investment advice: project information, scores and reminders in the tool are not investment, legal or tax advice.
8. Third-party services: the tool connects to third-party services you set up yourself (RPC nodes, proxies, Telegram, data APIs, etc.). Their availability, accuracy and terms are the responsibility of each provider, and you must follow their terms. X heat data comes from a third-party service you choose yourself; that service is not affiliated with X, and whether it complies with X's terms is for you to judge.
9. Unverified information: projects marked "Unverified" come from third-party data sources that the author has not checked. They may be inaccurate, out of date or even scams. Check the official information yourself before taking part.
10. Data-source terms: the tool reads public data sources according to your settings. You must check and follow those sources' terms of use; sources you do not want can be turned off in Settings.
11. Written by AI: this tool's code and project data are mainly written and organized by AI and may contain errors, bugs or undiscovered risks. The author cannot guarantee that it is fully correct or safe. Verify important actions yourself and test with small amounts first.
12. Provided as is: this tool is provided "as is" without any express or implied warranty. To the maximum extent permitted by law, the author is not liable for any direct or indirect loss caused by using or being unable to use this tool.
13. Acceptance: by clicking "I have read and agree" on first use, you confirm that you understand and accept everything above.
