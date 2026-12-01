// 安装：① 把程式复制到固定位置（不怕你移动／删掉下载的资料夹）② 登入后自动在背景启动 ③ 桌面放「撸毛助手」图示 ④ 马上打开。
// 不需要管理员权限、不改系统设定。重装／更新时你的资料（data 资料夹）会保留。
import { writeFileSync, mkdirSync, chmodSync, existsSync, cpSync, readdirSync, readFileSync, rmSync } from 'node:fs'; import { spawnSync, spawn } from 'node:child_process'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { homedir, tmpdir } from 'node:os';
const SRC = dirname(fileURLToPath(import.meta.url)); const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const l = (Intl.DateTimeFormat().resolvedOptions().locale || '').toLowerCase(); const lg = l.startsWith('zh') ? 'zh' : l.startsWith('vi') ? 'vi' : l.startsWith('ko') ? 'ko' : l.startsWith('ja') ? 'ja' : 'en';
const NAME = { zh: '撸毛助手', en: 'Airdrop Farmer', vi: 'Tro ly Airdrop', ko: '에어드랍 파밍 도우미', ja: 'エアドロップ助手' }[lg];
const MSG = { zh: ['✅ 安装完成', '登入电脑后会自动在背景启动', '桌面图示：', '要移除：执行「移除」档', '⚠️ 请先把压缩档「全部解压缩」，再执行安装'], en: ['✅ Installed', 'Starts automatically in the background after you log in', 'Desktop icon: ', 'To remove: run the uninstall file', '⚠️ Please extract the zip first, then run the installer'], vi: ['✅ Đã cài đặt', 'Tự chạy nền sau khi đăng nhập', 'Biểu tượng: ', 'Gỡ: chạy file gỡ cài đặt', '⚠️ Hãy giải nén file zip trước rồi mới cài'], ko: ['✅ 설치 완료', '로그인하면 자동으로 백그라운드 실행', '바탕화면 아이콘: ', '제거: 제거 파일 실행', '⚠️ 먼저 압축을 모두 푼 뒤 설치하세요'], ja: ['✅ インストール完了', 'ログイン後に自動でバックグラウンド起動します', 'デスクトップアイコン：', '削除：アンインストールを実行', '⚠️ 先に ZIP をすべて展開してから実行してください'] }[lg];
// 在压缩档里直接执行（Windows 会解到暂存资料夹）→ 拒绝
const tmp = tmpdir().toLowerCase(); if (SRC.toLowerCase().startsWith(tmp) || /\.zip([\\/]|$)/i.test(SRC)) { console.log('\n' + MSG[4] + '\n'); process.exit(1); }
// 固定安装位置
const HOME = WIN ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'lumao') : MAC ? join(homedir(), 'Library', 'Application Support', 'lumao') : join(homedir(), '.local', 'share', 'lumao');
// 已经在跑旧版 → 先请它结束，装好后再用新版启动
try { const k = JSON.parse(readFileSync(join(HOME, 'data', 'config.json'), 'utf8')).key; await fetch(`http://127.0.0.1:${+process.env.LUMAO_PORT || 17880}/api/quit`, { method: 'POST', headers: { 'x-k': k, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(3000) }); await new Promise((r) => setTimeout(r, 1500)); } catch {}
mkdirSync(HOME, { recursive: true }); if (SRC !== HOME) for (const f of readdirSync(SRC)) if (f !== 'data' && f !== 'test' && !f.startsWith('.')) cpSync(join(SRC, f), join(HOME, f), { recursive: true, force: true });
// node 位置：用系统路径上稳定的那个（不用带版本号的路径，升级 node 后才不会失效）
const which = (c) => { const r = spawnSync(WIN ? 'where' : 'which', [c], { encoding: 'utf8', windowsHide: true }); return (r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || ''; };
const NODE = process.env.LUMAO_NODE || (MAC ? ['/opt/homebrew/bin/node', '/usr/local/bin/node'].find(existsSync) : '') || which('node') || process.execPath;
const psq = (s) => String(s).replace(/'/g, "''"); const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
let icon = '';
if (WIN) {
  const startup = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'); mkdirSync(startup, { recursive: true });
  const wscript = join(process.env.WINDIR || 'C:\\Windows', 'System32', 'wscript.exe'); const hasVbs = existsSync(wscript);
  const vbs = (file, script) => { const body = `CreateObject("WScript.Shell").Run """${NODE}"" ""${join(HOME, script)}""", 0, False\r\n`; writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(body, 'utf16le')])); };
  if (hasVbs) { vbs(join(startup, 'lumao-autostart.vbs'), 'run.mjs'); vbs(join(HOME, 'open.vbs'), 'open.mjs'); }
  // 捷径：用 VBScript 建（很多防毒会拦 PowerShell 的编码指令，所以不用 PowerShell）；建完检查档案真的在
  const desk = (() => { const f = join(HOME, 'desk.vbs'); writeFileSync(f, 'WScript.Echo CreateObject("WScript.Shell").SpecialFolders("Desktop")\r\n'); const r = spawnSync('cscript', ['//nologo', '//U', f], { encoding: 'utf16le', windowsHide: true }); const d = (r.stdout || '').replace(/^\uFEFF/, '').trim(); return d && existsSync(d) ? d : join(homedir(), 'Desktop'); })();
  const mk = (path, target, args, style) => { const q = (x) => String(x).replace(/"/g, '""'); const body = `Set s = CreateObject("WScript.Shell").CreateShortcut("${q(path)}")\r\ns.TargetPath = "${q(target)}"\r\ns.Arguments = "${q(args)}"\r\ns.WorkingDirectory = "${q(HOME)}"\r\ns.IconLocation = "${q(join(HOME, 'assets', 'lumao.ico'))}"\r\ns.WindowStyle = ${style}\r\ns.Save\r\n`; const f = join(HOME, 'mk.vbs'); writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(body, 'utf16le')])); spawnSync('cscript', ['//nologo', f], { windowsHide: true }); return existsSync(path); };
  icon = join(desk, NAME + '.lnk');
  const ok = hasVbs ? mk(icon, wscript, `"${join(HOME, 'open.vbs')}"`, 1) : mk(icon, NODE, `"${join(HOME, 'open.mjs')}"`, 7);
  if (!hasVbs) mk(join(startup, 'lumao-autostart.lnk'), NODE, `"${join(HOME, 'run.mjs')}"`, 7);
  if (!ok) icon = '⚠️ ' + icon;
} else if (MAC) {
  const la = join(homedir(), 'Library', 'LaunchAgents'); mkdirSync(la, { recursive: true }); const plist = join(la, 'app.lumao.helper.plist');
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>app.lumao.helper</string><key>ProgramArguments</key><array><string>${xml(NODE)}</string><string>${xml(join(HOME, 'run.mjs'))}</string></array><key>WorkingDirectory</key><string>${xml(HOME)}</string><key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml([dirname(NODE), '/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local', 'bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'))}</string></dict><key>RunAtLoad</key><true/></dict></plist>\n`);
  spawnSync('launchctl', ['unload', plist]); spawnSync('launchctl', ['load', '-w', plist]);
  /* 桌面图示做成真正的 Mac 程式（.app），双击不会跳出终端机视窗；旧版的 .command 一并清掉 */
  const desk = join(homedir(), 'Desktop'); mkdirSync(desk, { recursive: true }); try { rmSync(join(desk, NAME + '.command'), { force: true }); } catch {}
  /* Apple 建议不要用 shell 脚本当 .app 的主程式（Finder 双击会打不开，例 -10669）：改用系统内建 osacompile 做成标准的 AppleScript 小程式，
     换上图示后用 ad-hoc 签名、清掉隔离标记；万一没有 osacompile 才退回旧做法 */
  icon = join(desk, NAME + '.app'); rmSync(icon, { recursive: true, force: true });
  const asq = (x) => '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const cmd = `${shq(NODE)} ${shq(join(HOME, 'open.mjs'))} > /dev/null 2>&1 &`;
  const osa = spawnSync('osacompile', ['-o', icon, '-e', `do shell script ${asq(cmd)}`]);
  const RES = join(icon, 'Contents', 'Resources'); let iconFile = 'applet';
  if (osa.status !== 0 || !existsSync(join(icon, 'Contents', 'MacOS'))) { /* 退回：自己组 .app */
    rmSync(icon, { recursive: true, force: true }); mkdirSync(join(icon, 'Contents', 'MacOS'), { recursive: true }); mkdirSync(RES, { recursive: true }); iconFile = 'icon';
    writeFileSync(join(icon, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>CFBundleExecutable</key><string>lumao</string><key>CFBundleIdentifier</key><string>app.lumao.open</string><key>CFBundleName</key><string>${xml(NAME)}</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleIconFile</key><string>icon</string></dict></plist>\n`);
    const exe = join(icon, 'Contents', 'MacOS', 'lumao'); writeFileSync(exe, `#!/bin/bash\nexec ${shq(NODE)} ${shq(join(HOME, 'open.mjs'))}\n`); chmodSync(exe, 0o755); }
  else { const pl = join(icon, 'Contents', 'Info.plist'); spawnSync('plutil', ['-replace', 'CFBundleIdentifier', '-string', 'app.lumao.open', pl]); spawnSync('plutil', ['-replace', 'CFBundleName', '-string', NAME, pl]);
    /* 新版 macOS 的 osacompile 会把预设图示放进 Assets.car，并用 CFBundleIconName 指过去，这会盖掉我们的 .icns：两个都拿掉，改指 applet.icns */
    rmSync(join(RES, 'Assets.car'), { force: true }); spawnSync('plutil', ['-remove', 'CFBundleIconName', pl]); spawnSync('plutil', ['-replace', 'CFBundleIconFile', '-string', 'applet', pl]); }
  try { const png = join(SRC, 'assets', 'logo256.png'); if (existsSync(png)) { const set = join(tmpdir(), 'lumao.iconset'); rmSync(set, { recursive: true, force: true }); mkdirSync(set); for (const z of [16, 32, 128, 256, 512]) { spawnSync('sips', ['-z', String(z), String(z), png, '--out', join(set, `icon_${z}x${z}.png`)]); spawnSync('sips', ['-z', String(z * 2), String(z * 2), png, '--out', join(set, `icon_${z}x${z}@2x.png`)]); } spawnSync('iconutil', ['-c', 'icns', set, '-o', join(RES, iconFile + '.icns')]); } } catch {} /* 图示（系统内建工具） */
  spawnSync('touch', [icon]); spawnSync('xattr', ['-cr', icon]); spawnSync('codesign', ['--force', '--deep', '--sign', '-', icon]); /* 先清掉多余属性（不清的话签名会失败），改过内容要重新签名（ad-hoc） */
  spawnSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', icon]); /* 让 Finder 马上认得新图示 */
} else { console.log('Linux: run  node run.mjs  at login, open with  node open.mjs'); }
spawn(NODE, [join(HOME, 'open.mjs'), '--reuse'], { cwd: HOME, detached: true, stdio: 'ignore', windowsHide: true }).unref();
console.log(`\n${MSG[0]}\n${MSG[1]}\n${MSG[2]}${icon || '-'}\n${MSG[3]}\n`);
