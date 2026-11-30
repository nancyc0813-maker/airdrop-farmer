import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'; import { join } from 'node:path';
export function makeStore(dir) { mkdirSync(dir, { recursive: true });
  const kind = (x) => (Array.isArray(x) ? 'a' : x && typeof x === 'object' ? 'o' : x === null ? 'n' : typeof x);
  /* 读档：档案坏掉、或内容型态不对（例如该是清单却变成文字），一律退回预设值，程式照样开得起来 */
  const shape = (v, d) => { if (d === undefined) return v; if (d === null) return kind(v) === 'o' ? v : null; if (kind(v) !== kind(d)) return d; if (kind(d) === 'o') for (const k of Object.keys(d)) if (['a', 'o'].includes(kind(d[k])) && kind(v[k]) !== kind(d[k])) v[k] = d[k]; return v; };
  const read = (n, d) => { try { return shape(JSON.parse(readFileSync(join(dir, n), 'utf8')), d); } catch { return d; } };
  const write = (n, v) => { const f = join(dir, n); writeFileSync(f + '.tmp', JSON.stringify(v)); renameSync(f + '.tmp', f); };
  return { read, write, dir }; }
