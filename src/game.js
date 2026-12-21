// 棋局：盘面、提子、记谱。盘面一律自己算，不靠引擎 showboard。
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const 列名 = 'ABCDEFGHJKLMNOPQRST';
export const 状态目录 = join(homedir(), '.dsh', 'storages', 'dsh-go');
const 存档 = join(状态目录, '当前局.json');

export function 空格(n) {
  return Array.from({ length: n }, () => Array.from({ length: n }, () => '.'));
}

export function 坐标(处, n) {
  if (!处) return null;
  const c = 列名.indexOf(处[0].toUpperCase());
  const r = parseInt(处.slice(1), 10);
  if (c < 0 || !r || r < 1 || r > n) return null;
  return { x: c, y: n - r };
}

export function 名字(x, y, n) {
  return `${列名[x]}${n - y}`;
}

// 一块棋子以及它的气
function 一块(盘, x, y) {
  const n = 盘.length;
  const 色 = 盘[y][x];
  if (色 === '.') return null;
  const 见 = new Set();
  const 块 = [];
  const 气 = new Set();
  const 走 = [[x, y]];
  while (走.length) {
    const [cx, cy] = 走.pop();
    const k = cy * n + cx;
    if (见.has(k)) continue;
    见.add(k);
    if (盘[cy][cx] === 色) {
      块.push([cx, cy]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        if (盘[ny][nx] === '.') 气.add(ny * n + nx);
        else if (盘[ny][nx] === 色) 走.push([nx, ny]);
      }
    }
  }
  return { 块, 气: 气.size };
}

// 落一子并提子，返回被提掉的坐标数组
export function 落子(盘, x, y, 色) {
  const n = 盘.length;
  if (盘[y][x] !== '.') return { 错: '那儿有子' };
  盘[y][x] = 色;
  const 敌 = 色 === 'X' ? 'O' : 'X';
  const 提 = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
    if (盘[ny][nx] !== 敌) continue;
    const g = 一块(盘, nx, ny);
    if (g && g.气 === 0) {
      for (const [cx, cy] of g.块) { 盘[cy][cx] = '.'; 提.push([cx, cy]); }
    }
  }
  const 自己 = 一块(盘, x, y);
  if (自己 && 自己.气 === 0) {
    盘[y][x] = '.';
    return { 错: '自杀手' };
  }
  return { 提 };
}

// —— 五子棋（2026-12-07 欧尼酱让加的）——
// 只摆子，不提子。19 路复用围棋那套盘面，黑白一样，无禁手，谁先连成五个谁赢。
export function 摆子(盘, x, y, 色) {
  if (盘[y][x] !== '.') return { 错: '那儿有子' };
  盘[y][x] = 色;
  return { ok: true };
}

// 这一子落下去，连着的有五个了没有。四个方向各数一遍：横、竖、撇、捺。
export function 连五(盘, x, y) {
  const n = 盘.length;
  const 色 = 盘[y][x];
  if (色 === '.') return false;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let 数 = 1;
    for (const 向 of [1, -1]) {
      let cx = x + dx * 向;
      let cy = y + dy * 向;
      while (cx >= 0 && cy >= 0 && cx < n && cy < n && 盘[cy][cx] === 色) {
        数 += 1;
        cx += dx * 向;
        cy += dy * 向;
      }
    }
    if (数 >= 5) return true;
  }
  return false;
}

// 每块棋的气、叫吃、空地 —— 这些是死的，算出来给人看，别让脑子里再记一遍
export function 局势(盘) {
  const n = 盘.length;
  const 见块 = new Set();
  const 各组 = { X: [], O: [] };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const 色 = 盘[y][x];
      if (色 === '.' || 见块.has(y * n + x)) continue;
      const g = 一块(盘, x, y);
      for (const [cx, cy] of g.块) 见块.add(cy * n + cx);
      各组[色].push(g);
    }
  }
  const 行们 = [];
  const 名 = (c) => (c === 'X' ? '黑' : '白');
  for (const 色 of ['O', 'X']) {
    const 组 = 各组[色];
    const 子 = 组.reduce((s, g) => s + g.块.length, 0);
    if (!子) continue;
    const 块们 = 组.map((g) => {
      // 用最左上那颗当这块的名字
      const [sx, sy] = g.块.reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
      return { 手: 名字(sx, sy, n), 子: g.块.length, 气: g.气 };
    }).sort((a, b) => a.气 - b.气 || b.子 - a.子);
    const 叫吃 = 块们.filter((b) => b.气 === 1);
    const 紧气 = 块们.filter((b) => b.气 === 2);
    const 最大 = 块们.slice().sort((a, b) => b.子 - a.子)[0];
    行们.push(`【${名(色)}】共 ${子} 子 · 最大一块 ${最大.子} 子（${最大.手} 一带，${最大.气} 气）`);
    if (叫吃.length) 行们.push(`  剩一口气：${叫吃.map((b) => `${b.手}(${b.子}子)`).join('、')}`);
    if (紧气.length) 行们.push(`  剩两口气：${紧气.map((b) => `${b.手}(${b.子}子)`).join('、')}`);
  }
  // 空地：连通空点，报最大的几片
  const 见空 = new Set();
  const 空片 = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (盘[y][x] !== '.' || 见空.has(y * n + x)) continue;
      const 堆 = [[x, y]];
      const 点 = [];
      let sx = 0, sy = 0;
      while (堆.length) {
        const [cx, cy] = 堆.pop();
        const k = cy * n + cx;
        if (见空.has(k)) continue;
        见空.add(k);
        点.push([cx, cy]);
        sx += cx; sy += cy;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          if (盘[ny][nx] === '.' && !见空.has(ny * n + nx)) 堆.push([nx, ny]);
        }
      }
      const mx = Math.round(sx / 点.length);
      const my = Math.round(sy / 点.length);
      空片.push({ 点: 点.length, 处: 名字(mx, my, n) });
    }
  }
  空片.sort((a, b) => b.点 - a.点);
  const 大空 = 空片.filter((a) => a.点 >= Math.max(6, n * n * 0.02)).slice(0, 4);
  if (大空.length) 行们.push(`空地（大→小）：${大空.map((a) => `${a.处} ${a.点}点`).join('、')}`);
  return 行们.join('\n');
}

// 争夺最激烈的地方：双方贴在一起、气又紧的那几片。
// 做法很土但够用 —— 每块「气 ≤ 4 且四周有敌子」的棋都是一个冲突点，
// 按 3×3 的桶投一遍票，票最多的两三桶就是现在最该看的地方。
export function 热点(盘) {
  const n = 盘.length;
  const 见块 = new Set();
  const 桶 = new Map();
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const 色 = 盘[y][x];
      if (色 === '.' || 见块.has(y * n + x)) continue;
      const g = 一块(盘, x, y);
      for (const [cx, cy] of g.块) 见块.add(cy * n + cx);
      if (g.气 > 4 || !g.气) continue;
      // 这块紧不紧？四周挨着几颗对方的子
      let 敌 = 0;
      for (const [cx, cy] of g.块) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          const 邻 = 盘[ny][nx];
          if (邻 !== '.' && 邻 !== 色) 敌++;
        }
      }
      if (!敌) continue;
      const [sx, sy] = g.块[0];
      const 键 = `${Math.floor(sx / 3)},${Math.floor(sy / 3)}`;
      const 旧 = 桶.get(键) ?? { 权: 0, 子: 0, 票: 0, sx: 0, sy: 0 };
      旧.权 += g.块.length * (5 - g.气) + 敌;
      旧.子 += g.块.length;
      旧.票 += 1;
      旧.sx += sx; 旧.sy += sy;
      桶.set(键, 旧);
    }
  }
  return [...桶.values()]
    .sort((a, b) => b.权 - a.权)
    .slice(0, 3)
    .map((b) => 名字(Math.round(b.sx / Math.max(1, b.票)), Math.round(b.sy / Math.max(1, b.票)), n));
}

// 气紧预警：哪块棋只剩一口气、两口气，摆到最上头。
// 这一手不靠引擎 —— 气是数出来的，不是算出来的，落完就能报。
// 只报「哪儿紧」，不报「该下哪儿」：那是本鱼自己的事。
// ⚠ 报的是整块：要给出一整片的范围（左上到右下）和子数，只报一个点看不出是多大一团。
function 范围(g, n) {
  let 小x = n, 大x = -1, 小y = n, 大y = -1;
  for (const [cx, cy] of g.块) {
    if (cx < 小x) 小x = cx;
    if (cx > 大x) 大x = cx;
    if (cy < 小y) 小y = cy;
    if (cy > 大y) 大y = cy;
  }
  const 宽 = 大x - 小x + 1;
  const 高 = 大y - 小y + 1;
  const 头 = 名字(小x, 小y, n);
  const 尾 = 名字(大x, 大y, n);
  if (宽 === 1 && 高 === 1) return 头;
  if (宽 === 1) return `${头}往下竖着 ${高} 格`;
  if (高 === 1) return `${头}往右横着 ${宽} 格`;
  return `${头}～${尾} 这一片（${宽}×${高} 格）`;
}

export function 气紧(盘, 我色 = 'W') {
  const n = 盘.length;
  const 我 = 我色 === 'B' ? 'X' : 'O';
  const 见块 = new Set();
  const 危 = { 我: [], 它: [] };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const 色 = 盘[y][x];
      if (色 === '.' || 见块.has(y * n + x)) continue;
      const g = 一块(盘, x, y);
      for (const [cx, cy] of g.块) 见块.add(cy * n + cx);
      if (g.气 > 2) continue;
      危[色 === 我 ? '我' : '它'].push({ 片: 范围(g, n), 子: g.块.length, 气: g.气 });
    }
  }
  const 排 = (a, b) => a.气 - b.气 || b.子 - a.子;
  危.我.sort(排);
  危.它.sort(排);
  const 句 = [];
  for (const b of 危.我) {
    句.push(b.气 === 1
      ? `本鱼这一整块 ${b.子} 子（${b.片}）只剩一口气，下一手不救就整片被提`
      : `本鱼这一整块 ${b.子} 子（${b.片}）只剩两口气，紧`);
  }
  for (const b of 危.它) {
    句.push(b.气 === 1
      ? `对面那一整块 ${b.子} 子（${b.片}）只剩一口气，能提`
      : `对面那一整块 ${b.子} 子（${b.片}）只剩两口气`);
  }
  if (!句.length) return '';
  return '⚠ 气紧：' + 句.join('；') + '。';
}

// 这一手落下去之后，自己那块的气会不会反而变少（自己填自己的气）。
// 落子之前先模拟一遍：填气还不算错，但得让人知道。
export function 填气(盘, x, y, 我色 = 'W') {
  const n = 盘.length;
  const 我 = 我色 === 'B' ? 'X' : 'O';
  if (盘[y][x] !== '.') return null;
  const 邻块 = [];
  const 见 = new Set();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
    if (盘[ny][nx] !== 我) continue;
    const k = ny * n + nx;
    if (见.has(k)) continue;
    const g = 一块(盘, nx, ny);
    for (const [cx, cy] of g.块) 见.add(cy * n + cx);
    邻块.push(g);
  }
  if (!邻块.length) return null;
  const 总气 = 邻块.reduce((s, g) => s + g.气, 0);
  const 总子 = 邻块.reduce((s, g) => s + g.块.length, 0);
  if (总气 > 2) return null;
  const [sx, sy] = 邻块[0].块.reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
  return { 在: 名字(sx, sy, n), 子: 总子, 气: 总气 };
}

export function 画盘(盘) {
  const n = 盘.length;
  const 头 = '  ' + [...列名.slice(0, n)].join(' ');
  const 行们 = [头];
  for (let y = 0; y < n; y++) {
    const 号 = String(n - y).padStart(2, ' ');
    行们.push(`${号} ${盘[y].join(' ')}`);
  }
  return 行们.join('\n');
}

export function 新局(size = 9, komi = 7.5, 对手 = '引擎', 棋种 = '围棋') {
  return {
    size,
    komi,
    棋种,          // '围棋' = 提子数空；'五子棋' = 不提子，先连成五个的赢（2026-12-07 欧尼酱加的）
    对手,          // '引擎' = 跟 KataGo 下；'人' = 跟欧尼酱下
    我色: 'W',      // 本鱼执什么色（'B' 黑 / 'W' 白），猜先定
    猜先: null,     // { 子: n, 已猜: false, 中: false }
    悔: 5,          // 这一局还能悔几次（2026-12-04 欧尼酱定的上限）
    盘: 空格(size),
    谱: [],       // {n, 色, 手, 用时}
    提: { B: 0, W: 0 },
    完: false,
    结果: '',
    开时: Date.now(),
  };
}

// 照着棋谱把盘面重摆一遍（悔棋之后用）。
// 不靠「反着提回来」那种算法，直接从空盘重放 —— 提子由 落子() 自己算，
// 这样盘面和提子数一定跟棋谱对得上。
export function 重摆(j) {
  const n = j.size;
  const 盘 = 空格(n);
  const 提 = { B: 0, W: 0 };
  const 五子 = j.棋种 === '五子棋';
  for (const 步 of j.谱) {
    if (!步?.手 || 步.手 === 'pass') continue;
    const p = 坐标(步.手, n);
    if (!p) continue;
    if (五子) { 摆子(盘, p.x, p.y, 步.色 === 'B' ? 'X' : 'O'); continue; }
    const r = 落子(盘, p.x, p.y, 步.色 === 'B' ? 'X' : 'O');
    if (r.提?.length) 提[步.色] += r.提.length;
  }
  j.盘 = 盘;
  j.提 = 提;
  return j;
}

// 悔一手：退回到「该谁走」的那一手之前。
// 谁 = 'B'/'W'（或「黑」「白」）。退的是这一方最后一手，
// 如果它后面还跟着对方一手，那手也一起退掉 —— 不然退完轮不到他。
export function 悔一手(j, 谁 = 'W') {
  const 色 = 谁 === 'B' || 谁 === '黑' ? 'B' : 'W';
  if (j.完) return { 错: '这盘已经完了，悔不了' };
  if ((j.悔 ?? 0) <= 0) return { 错: '这一局的悔棋次数用完了' };
  let i = -1;
  for (let k = j.谱.length - 1; k >= 0; k--) {
    if (j.谱[k]?.色 === 色) { i = k; break; }
  }
  if (i < 0) return { 错: '还没有可悔的手' };
  const 去掉 = j.谱.slice(i).map((步) => 步.手);
  j.谱 = j.谱.slice(0, i);
  j.谱.forEach((步, k) => { 步.n = k + 1; });
  重摆(j);
  j.悔 = (j.悔 ?? 0) - 1;
  j.复盘 = null;   // 局面变了，旧复盘作废
  return { 色, 去掉, 剩: j.悔 };
}

export function 读局() {
  try {
    if (!existsSync(存档)) return null;
    return JSON.parse(readFileSync(存档, 'utf8'));
  } catch { return null; }
}

export function 存局(局) {
  try {
    mkdirSync(状态目录, { recursive: true });
    const 临时 = 存档 + '.tmp';
    writeFileSync(临时, JSON.stringify(局, null, 0), 'utf8');
    renameSync(临时, 存档);
  } catch { /* 存不下也不能让这一手崩 */ }
}

export function 棋谱目录() {
  const d = join(状态目录, '棋谱');
  try { mkdirSync(d, { recursive: true }); } catch {}
  return d;
}
