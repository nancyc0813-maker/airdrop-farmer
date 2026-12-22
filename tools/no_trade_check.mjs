#!/usr/bin/env node
// 红线扫描：专案里出现任何「下单／转账／签名／私钥」相关的东西就失败（exit 1）。
// 用法：node tools/no_trade_check.mjs [专案根目录]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const ROOT = process.argv[2] || process.cwd();
const SKIP_DIRS = new Set(['node_modules', '.git', 'data', 'research', 'test']);
const EXTS = new Set(['.mjs', '.js', '.cjs', '.html', '.ts']);
const SELF = 'tools/no_trade_check.mjs';

// 每条：[名称, 正则]
const RULES = [
  ['交易所下单／撤单端点', /\/(api\/v\d\/order|fapi\/v\d\/order|dapi\/v\d\/order|api\/v5\/trade\/|v5\/order\/|api\/v2\/mix\/order|api\/v2\/spot\/trade|api\/v4\/futures\/[a-z]+\/orders|api\/v4\/spot\/orders|api\/v1\/private\/order|contract\/api\/v1\/order)/i],
  ['划转／提币／借贷端点', /(withdraw|asset\/transfer|sapi\/v1\/(margin|loan|asset)|api\/v5\/asset\/(transfer|withdrawal)|v5\/asset\/transfer|api\/v5\/account\/(set-leverage|borrow)|futures\/transfer|universal-transfer)/i],
  ['Hyperliquid 下单 exchange 端点', /hyperliquid[^'"\n]*\/exchange|['"]\/exchange['"]/i],
  ['私钥／助记词', /(privateKey|private_key|mnemonic|seedPhrase|secretKey)\b/],
  ['链上签名／送交易', /(signTransaction|sendTransaction|eth_sendRawTransaction|eth_sendTransaction|personal_sign|signTypedData|eth_signTypedData)/],
  ['钱包函式库', /from\s+['"](ethers|viem|web3|@solana\/web3\.js|@noble\/curves|@scure\/bip3[29])['"]/],
  ['交易所请求签名（带金钥的私有请求）', /(X-MBX-APIKEY|OK-ACCESS-SIGN|X-BAPI-SIGN|ACCESS-SIGN|KEY['"]?\s*:\s*['"]?api)/],
  ['对外 POST（交易所只准 GET）', /method\s*:\s*['"](POST|PUT|DELETE)['"][\s\S]{0,200}(binance|okx|bybit|bitget|gate\.io|gateio|mexc|hyperliquid|kucoin|dydx|aster)/i],
  ['保证收益用字', /(无风险|零风险|保证收益|稳赚|必赚|躺赚|risk[- ]free|guaranteed (return|profit))/i],
];

const hits = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p); continue; }
    if (!EXTS.has(extname(name))) continue;
    const rel = relative(ROOT, p).split('\\').join('/');
    if (rel === SELF) continue;
    const lines = readFileSync(p, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/no-trade-check:\s*allow/.test(line)) return; // 例外要在该行写明原因，并经过审查
      for (const [rule, re] of RULES) if (re.test(line)) hits.push(`${rel}:${i + 1}  [${rule}]  ${line.trim().slice(0, 160)}`);
    });
  }
}
walk(ROOT);
if (hits.length) { console.error(`✗ 红线扫描失败：${hits.length} 处\n` + hits.join('\n')); process.exit(1); }
console.log('✓ 红线扫描通过：没有下单、转账、签名、私钥相关程式码');
