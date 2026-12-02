import { readFileSync, writeFileSync, renameSync, mkdirSync, openSync, writeSync, fsyncSync, closeSync, copyFileSync, existsSync } from 'node:fs'; import { join } from 'node:path';
export function makeStore(dir, onRecover) { mkdirSync(dir, { recursive: true, mode: 0o700 });
  const kind = (x) => (Array.isArray(x) ? 'a' : x && typeof x === 'object' ? 'o' : x === null ? 'n' : typeof x);
  /* 读档：档案坏掉、或内容型态不对（例如该是清单却变成文字），一律退回预设值，程式照样开得起来 */
  const shape = (v, d) => { if (d === undefined) return v; if (d === null) return kind(v) === 'o' ? v : null; if (kind(v) !== kind(d)) return d; if (kind(d) === 'o') for (const k of Object.keys(d)) if (['a', 'o'].includes(kind(d[k])) && kind(v[k]) !== kind(d[k])) v[k] = d[k]; return v; };
  /* 读档：主档坏了（断电写到一半、被改坏）→ 改读上一次成功的备份 .bak 并救回主档；两个都坏才用预设值 */
  const parse = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const read = (n, d) => { const f = join(dir, n); try { const v = parse(f); if (!existsSync(f + '.bak')) try { copyFileSync(f, f + '.bak'); } catch {} /* 第一次读到好档就先留备份（很少改的设定档也有 .bak） */ return shape(v, d); } catch (e) { try { if (existsSync(f)) copyFileSync(f, f + '.corrupt-' + Date.now()); } catch {} /* 坏掉的档案留一份，方便查原因 */ if (existsSync(f + '.bak')) try { const v = parse(f + '.bak'); try { copyFileSync(f + '.bak', f); } catch {} onRecover?.(n); return shape(v, d); } catch {} if (existsSync(f)) onRecover?.(n, true); return d; } };
  /* 写档：先写暂存档并强制写进硬碟（断电也不会是空档），旧的好档留成 .bak，再换上新档 */
  const write = (n, v) => { const f = join(dir, n); const fd = openSync(f + '.tmp', 'w', 0o600); try { writeSync(fd, JSON.stringify(v)); fsyncSync(fd); } finally { closeSync(fd); } try { if (existsSync(f)) { JSON.parse(readFileSync(f, 'utf8')); copyFileSync(f, f + '.bak'); } } catch { /* 现在的主档本身坏了就不要拿它盖掉好的备份 */ } for (let i = 0; ; i++) { try { renameSync(f + '.tmp', f); break; } catch (e) { if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60 * (i + 1)); } } }; /* Windows 防毒软体会短暂锁住档案：稍等重试 */
  return { read, write, dir }; }
