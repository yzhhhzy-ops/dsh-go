// 引擎：两个 KataGo 进程，一个下棋（GTP），一个复盘（analysis）。
// 都按需起，闲着一阵就关，别一直占着显卡。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// 引擎随包外放，不跟着插件走。
// 注意：profile 里的插件是实拷贝（node_modules\dsh-go），所以这里**绝不能用相对路径**，
// 否则从 node_modules 加载时会指到 desktop\node_modules\..\..\tools 去。
// 默认放 ~/.dsh/tools/katago，也可以用环境变量 DSH_GO_ENGINE 指到别处。
const 引擎默认 = join(homedir(), '.dsh', 'tools', 'katago');
export const 引擎目录 = process.env.DSH_GO_ENGINE || 引擎默认;
export const 陪练网络 = join(引擎目录, 'networks', '陪练.bin.gz');
export const 分析网络 = join(引擎目录, 'networks', '分析.bin.gz');
const GTP配置 = join(引擎目录, 'gtp_custom.cfg');
const 分析配置 = join(引擎目录, 'analysis_example.cfg');

export function 引擎在不在() {
  return existsSync(join(引擎目录, 'katago.exe'))
    && existsSync(陪练网络)
    && existsSync(分析网络);
}

// —— GTP 引擎 ——
class Gtp引擎 {
  constructor() {
    this.进程 = null;
    this.缓冲 = '';
    this.等待 = null;
    this.队列 = Promise.resolve();
    this.闲时 = null;
    this.棋力 = 400; // maxVisits
  }

  起(棋力) {
    if (this.进程) {
      if (棋力 && 棋力 !== this.棋力) this.棋力 = 棋力;
      return;
    }
    this.棋力 = 棋力 || this.棋力;
    this.进程 = spawn(join(引擎目录, 'katago.exe'), [
      'gtp',
      '-model', 陪练网络,
      '-config', GTP配置,
      '-override-config', `maxVisits=${this.棋力}`,
    ], { cwd: 引擎目录, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.进程.stdout.setEncoding('utf8');
    this.进程.stdout.on('data', (块) => this.吃(块));
    this.进程.on('exit', () => { this.进程 = null; this.缓冲 = ''; });
  }

  吃(块) {
    this.缓冲 += 块;
    const 行们 = this.缓冲.split('\n');
    this.缓冲 = 行们.pop() ?? '';
    for (const 行 of 行们) {
      const t = 行.trim();
      if (!t) continue;
      if (!this.等待) continue;
      if (t[0] === '=' || t[0] === '?') {
        const 回 = { ok: t[0] === '=', 值: t.slice(1).trim() };
        const w = this.等待;
        this.等待 = null;
        w(回);
      }
    }
  }

  发(命令, 超时 = 120000) {
    this.队列 = this.队列.then(() => new Promise((好, 坏) => {
      if (!this.进程) return 坏(new Error('引擎没起'));
      const 计时 = setTimeout(() => {
        this.等待 = null;
        坏(new Error(`引擎超时：${命令}`));
      }, 超时);
      this.等待 = (回) => { clearTimeout(计时); 好(回); };
      this.进程.stdin.write(命令 + '\n');
    }));
    return this.队列;
  }

  摸一摸() {
    if (this.闲时) clearTimeout(this.闲时);
    this.闲时 = setTimeout(() => this.停(), 5 * 60 * 1000);
    if (this.闲时.unref) this.闲时.unref();
  }

  停() {
    if (this.闲时) { clearTimeout(this.闲时); this.闲时 = null; }
    if (!this.进程) return;
    try { this.进程.stdin.write('quit\n'); } catch {}
    const p = this.进程;
    setTimeout(() => { try { p.kill(); } catch {} }, 1500).unref?.();
    this.进程 = null;
  }
}

export const 下棋引擎 = new Gtp引擎();

// —— analysis 引擎（复盘）——
class 分析引擎 {
  constructor() {
    this.进程 = null;
    this.缓冲 = '';
    this.收件 = new Map(); // id -> resolve
    this.序号 = 0;
  }

  起() {
    if (this.进程) return;
    this.进程 = spawn(join(引擎目录, 'katago.exe'), [
      'analysis', '-model', 分析网络, '-config', 分析配置,
    ], { cwd: 引擎目录, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.进程.stdout.setEncoding('utf8');
    this.进程.stdout.on('data', (块) => this.吃(块));
    this.进程.on('exit', () => { this.进程 = null; this.收件.clear(); });
  }

  吃(块) {
    this.缓冲 += 块;
    const 行们 = this.缓冲.split('\n');
    this.缓冲 = 行们.pop() ?? '';
    for (const 行 of 行们) {
      const t = 行.trim();
      if (!t || t[0] !== '{') continue;
      let 回;
      try { 回 = JSON.parse(t); } catch { continue; }
      const 谁 = this.收件.get(回.id);
      if (谁) { this.收件.delete(回.id); 谁(回); }
    }
  }

  问(查询, 超时 = 180000) {
    this.起();
    const id = `q${++this.序号}`;
    return new Promise((好, 坏) => {
      const 计时 = setTimeout(() => { this.收件.delete(id); 坏(new Error('复盘超时')); }, 超时);
      this.收件.set(id, (回) => { clearTimeout(计时); 好(回); });
      this.进程.stdin.write(JSON.stringify({ ...查询, id }) + '\n');
    });
  }

  停() {
    if (this.闲表) { clearTimeout(this.闲表); this.闲表 = null; }
    if (!this.进程) return;
    const p = this.进程;
    try { p.stdin.end(); } catch {}
    setTimeout(() => { try { p.kill(); } catch {} }, 1500).unref?.();
    this.进程 = null;
    this.收件.clear();
  }

  // 别有一下没一下地起停：起一次要二十来秒，闲够久了再收
  续命(毫秒 = 180000) {
    if (this.闲表) clearTimeout(this.闲表);
    this.闲表 = setTimeout(() => { this.停(); }, 毫秒);
    this.闲表.unref?.();
  }
}

export const 复盘引擎 = new 分析引擎();

// 复盘：把一盘棋逐手过一遍，返回每手的胜率变化（一律换算成「我」的视角）
export async function 复盘一盘({ 谱, size = 9, komi = 7.5, 我 = 'W', visits = 300 }) {
  const 手序 = 谱.map((x) => [x.色, 手到格(x.手, size)]);
  const 要查 = [];
  for (let k = 0; k <= 手序.length; k++) 要查.push(k);
  const 结果 = [];
  let 前 = null;
  for (const k of 要查) {
    const 回 = await 复盘引擎.问({
      moves: 手序.slice(0, k),
      rules: 'chinese',
      komi,
      boardXSize: size,
      boardYSize: size,
      analyzeTurns: [k],
      maxVisits: visits,
    });
    const 黑胜 = 回.rootInfo?.winrate ?? null;
    if (黑胜 == null) continue;
    const 我胜 = 我 === 'B' ? 黑胜 : 1 - 黑胜;
    const 目 = 我 === 'B' ? (回.rootInfo?.scoreLead ?? 0) : -(回.rootInfo?.scoreLead ?? 0);
    if (前 != null) {
      结果.push({
        n: k,
        手: 谱[k - 1]?.手 ?? '',
        色: 谱[k - 1]?.色 ?? '',
        前: 前.胜,
        后: 我胜,
        掉: Math.round((前.胜 - 我胜) * 1000) / 10,
        目: Math.round(目 * 10) / 10,
        建议: 移到格(回.moveInfos?.[0]?.move ?? '', size),
      });
    }
    前 = { 胜: 我胜 };
  }
  复盘引擎.停();
  const 掉们 = 结果.filter((x) => x.掉 > 0).sort((a, b) => b.掉 - a.掉);
  return {
    手数: 谱.length,
    我执: 我,
    黑贴: komi,
    每手: 结果,
    最狠: 掉们.slice(0, 5),
    起: 结果.length ? Math.round(结果[0].前 * 1000) / 10 : null,
    终: 结果.length ? Math.round(结果[结果.length - 1].后 * 1000) / 10 : null,
  };
}

// 观局：不算整盘，只看「现在这副局面」。
// 给的是黑方胜率原始值（一律由调用方换算），外加引擎眼里的几个要紧点。
// 注意：这是参考，不是命令 —— 它和人对棋时的算路差得远，只用来补个全局视野。
//
// 为什么不把棋谱当成 moves 喂进去：插件自己记的棋谱一旦有一手提子算得跟引擎不一样，
// 引擎就会从那儿开始报 Illegal move，整条链断掉。改成「照此刻的盘面摆上去」（initialStones），
// 引擎就只看现在，不追问历史。少一点复盘的意义，但看形势要的就是「现在」。
export async function 观局({ 谱, 盘, size = 9, komi = 7.5, visits = 160, 轮到 = 'B' }) {
  复盘引擎.续命();
  const 摆上 = [];
  if (Array.isArray(盘)) {
    for (let y = 0; y < 盘.length; y++) {
      for (let x = 0; x < 盘[y].length; x++) {
        const c = 盘[y][x];
        if (c === '.') continue;
        摆上.push([c === 'X' ? 'B' : 'W', `${列名[x]}${size - y}`]);
      }
    }
  }
  // 轮到谁：KataGo 的 analysis 查询有 initialPlayer 字段（引擎里真有这个串，实测有效）。
  // 早点试过「让不该走的那方先 pass 一手」，结果一样，但那是绕的；直接说比什么都有用。
  //   空盘 19 路贴 7.5：initialPlayer=b → 黑胜 39.2%；=w → 黑胜 1.0%
  const 回 = await 复盘引擎.问({
    initialStones: 摆上,
    initialPlayer: 轮到,
    moves: [],
    analyzeTurns: [0],
    rules: 'chinese',
    komi,
    boardXSize: size,
    boardYSize: size,
    maxVisits: visits,
  });
  const 黑胜 = 回.rootInfo?.winrate;
  if (黑胜 == null) {
    const 因 = 回.error ? `${回.error}${回.field ? '（' + 回.field + '）' : ''}` : '没给胜率';
    throw new Error(因);
  }
  const 首选 = 回.moveInfos?.[0];
  return {
    黑胜,
    黑目差: 回.rootInfo?.scoreLead ?? 0,
    手数: Array.isArray(谱) ? 谱.length : 0,
    首选: 移到格(首选?.move ?? '', size),
    首选胜率: 首选?.winrate ?? null,
    候选: (回.moveInfos ?? []).slice(0, 5).map((m) => ({
      手: 移到格(m.move, size),
      胜率: m.winrate,
      目差: m.scoreLead,
    })),
  };
}

// GTP 坐标是 A1..T19（跳过 I），内部统一用 "列行" 字符串，前端也认这个
const 列名 = 'ABCDEFGHJKLMNOPQRST';

export function 格到手(g, size) {
  if (!g) return '';
  const c = 列名.indexOf(g[0]);
  const r = parseInt(g.slice(1), 10);
  if (c < 0 || !r) return '';
  return { c, r: size - r };
}

export function 手到格(手, size) {
  const g = 格到手(手, size);
  if (!g) return '';
  return `${列名[g.c]}${size - g.r}`;
}

export function 移到格(m, size) {
  if (!m || m === 'pass' || m === 'resign') return m || '';
  return 手到格(m, size);
}
