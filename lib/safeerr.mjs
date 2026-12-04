// 错误只记「种类」，绝不记原文：原文可能夹着网址、金钥、档案路径或钱包地址。
// 日志、诊断报告、回报给开发者的内容都只用这里的结果，所以从源头就没有敏感资料，不靠事后遮。
const CODES = new Set([
  // 程式自己定义的错误
  'rejected', 'needKey', 'killed', 'chainUnsupported', 'browser', 'walletNotReady', 'rate', 'pendingRestart', 'noWallet',
  'noBrowser', 'needNode22', 'latest', 'format', 'cdp', 'busy', 'badSig', 'badManifest', 'badHash', 'badFile', 'badPath',
  'writeFail', 'txFailed', 'signFailed', 'browserFail', 'browserBusy', 'timeout', 'unsupported', 'nav', 'rpc', 'empty',
  'blocked', 'offline', 'region', 'badKey', 'noCredit', 'badQuery', 'badUrl', 'official', 'tooFast', 'needNote',
  // 自动任务停下来的原因
  'captcha', 'notFound', 'ambiguous', 'walletConfirm', 'secret', 'notSeen', 'manual', 'domain', 'error', 'okxEmailCode',
  'bawApp', 'walletDenied', 'walletError', 'gate', 'byYou', 'restart', 'bawChain', 'bawNoPersonalSign',
  // 本地钱包（金库＋统一动作闸门）
  'gateBlock', 'vaultLocked', 'locked', 'lockedOut', 'badPassword', 'weakPw', 'noVault', 'vaultExists', 'badVault', 'badKey', 'badMnemonic', 'dup', 'tooMany', 'noAcct', 'badN', 'badLimit', 'badAddr', 'noMnemonic', 'badKind', 'rememberFail', 'rememberUnsupported', 'signerClaimed', 'kdfFail', 'needProof', 'badProof',
  // 代理／女巫检查
  'proxyFail', 'proxyAuth', 'proxyConnect', 'proxyTimeout', 'proxyRefused', 'proxyClosed', 'proxyBad', 'proxyScheme', 'proxyNone', 'geoFail', 'badChain',
]);
const NAMES = new Set(['TypeError', 'SyntaxError', 'RangeError', 'ReferenceError']);

export function safeErr(e) {
  if (e == null || e === '') return '';
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'timeout';
  const m = String(e?.message ?? e);
  if (m.startsWith('offline: ')) return 'offline: ' + safeErr(m.slice(9));
  const h = m.match(/^HTTP (\d{3})\b/); if (h) return 'HTTP ' + h[1];
  if (/^User rejected/i.test(m)) return 'rejected';
  const w = m.split(/\s/)[0]; if (CODES.has(w)) return w;
  const code = e?.cause?.code ?? e?.code; if (typeof code === 'string' && /^E[A-Z0-9_]{2,30}$/.test(code)) return code;
  if (m === 'fetch failed') return 'network';
  if (/timed? ?out/i.test(m)) return 'timeout';
  if (NAMES.has(e?.name)) return e.name;
  return 'other';
}

// 当掉的位置：只留「哪个程式档第几行」（都是撸毛助手自己的档名），不留路径
export function where(e) {
  const f = String(e?.stack || '').match(/([\w-]{1,30}\.m?js):(\d{1,6})/);
  return f ? f[1] + ':' + f[2] : '';
}
