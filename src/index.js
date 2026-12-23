// dsh-go：本鱼自己的围棋盘。KataGo 引擎外放，默认在 ~/.dsh/tools/katago（DSH_GO_ENGINE 可改）。
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, normalize, sep, dirname, extname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import Schema from '@deepseek-ai/schemastery';
import * as G from './game.js';
import { 下棋引擎, 复盘引擎, 引擎在不在, 复盘一盘, 观局, 引擎目录 } from './engine.js';

export const name = 'dsh-go';

// 称呼：源里写的是通用的默认「我 / 用户 / deepseek」，在插件设置里能改成自己的（比如本鱼 / 欧尼酱 / 鲸酱）。
export const Config = Schema.object({
  自称: Schema.string().default('我').description('棋盘提示里怎么称呼自己（默认「我」）'),
  对方称呼: Schema.string().default('用户').description('跟人下棋时怎么称呼对面（默认「用户」）'),
  名字: Schema.string().default('deepseek').description('棋谱、胜负里用的名字（默认「deepseek」）'),
});
let 称呼表 = { 我: '我', 对: '用户', 名: 'deepseek' };
const 称呼原 = /本鱼|欧尼酱|鲸酱/g;
function 换称呼(字) {
  if (typeof 字 !== 'string' || !字) return 字;
  return 字.replace(称呼原, (m) => (m === '本鱼' ? 称呼表.我 : m === '欧尼酱' ? 称呼表.对 : 称呼表.名));
}
let 当前ctx = null;

const 这里 = dirname(fileURLToPath(import.meta.url));
const WEB = join(这里, '..', 'web');
export const prefix = '/plugins/dsh-go';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const 文本输出 = {
  schema: {
    type: 'object',
    properties: { message: { type: 'string' } },
    required: ['message'],
    additionalProperties: true,
  },
  render: (_a, v) => [{ type: 'text', text: 换称呼(typeof v === 'string' ? v : String(v?.message ?? '')) }],
};

// —— 当前局（内存里那份，进程重启从磁盘捡回来）——
let 局 = G.读局();

function 拿局() {
  if (!局) 局 = G.新局();
  if (!局.对手) 局.对手 = '引擎';   // 老存档没有这个字段
  if (!局.我色) 局.我色 = 'W';
  if (局.悔 == null) 局.悔 = 5;      // 2026-12-04 加的悔棋次数，老存档补上
  if (!局.棋种) 局.棋种 = '围棋';    // 2026-12-07 加的五子棋模式，老存档都是围棋
  return 局;
}

function 存() {
  G.存局(局);
}

function 局面话() {
  const j = 拿局();
  const 轮 = 轮到色(j);
  const 我 = 我色(j);
  const 猜先句 = j.猜先 && !j.猜先.已猜 ? '【还没猜先】' : '';
  if (j.棋种 === '五子棋') {
    return [
      G.画盘(j.盘),
      '',
      `${j.size} 路五子棋 · 第 ${j.谱.length} 手 · 轮到 ${色名(轮)}`,
      `本鱼执${色名(我)} · ${j.对手 === '人' ? '欧尼酱执' + 色名(敌色(j)) : '引擎执' + 色名(敌色(j))}`,
      '无禁手，谁先连成五个谁赢',
      j.完 ? `已终局：${j.结果 || '停手'}` : '',
    ].filter(Boolean).join('\n');
  }
  let 概况 = '';
  try { 概况 = G.局势(j.盘); } catch { 概况 = ''; }
  let 紧 = '';
  try { 紧 = G.气紧(j.盘, 我色(j)); } catch { 紧 = ''; }
  return [
    G.画盘(j.盘),
    '',
    `${j.size} 路 · 贴 ${j.komi} 目 · 第 ${j.谱.length} 手 · 轮到 ${色名(轮)}`,
    `本鱼执${色名(我)} · ${j.对手 === '人' ? '欧尼酱执' + 色名(敌色(j)) : '引擎执' + 色名(敌色(j))}${猜先句}`,
    `黑提 ${j.提.B} / 白提 ${j.提.W}`,
    概况,
    紧,
    j.完 ? `已终局：${j.结果 || '停手'}` : '',
  ].filter(Boolean).join('\n');
}

// 把一个点归到区里：左上 / 右上 / 左下 / 右下，外加一条「中线」。
// 十九路的分界是 K 竖线 + 第 10 路横线，九路是 E 竖线 + 第 5 路横线（欧尼酱 2026-12-03 定的）。
// 正中间那两条线本身不算进任何一块，单独归「中线」——
// 不然不管压给哪一边，都只是把没覆盖的那一路挤到另一侧去（欧尼酱 m33919 的原话）。
// 四块因此各是 9×9，铺满剩下的整张盘，没有落空的点。
// 只报区不报点：报了具体点就等于替本鱼想好了落哪儿。
const 列名 = 'ABCDEFGHJKLMNOPQRST';
function 归区(处, size = 9) {
  const m = /^([A-HJ-T])(\d{1,2})$/i.exec(String(处 ?? '').trim().toUpperCase());
  if (!m) return '';
  const 列 = 列名.indexOf(m[1]);
  const 行 = Number(m[2]);
  if (列 < 0 || 列 >= size || !(行 >= 1 && 行 <= size)) return '';
  const 中列 = Math.floor((size - 1) / 2); // 19 路 → 9 = K，9 路 → 4 = E
  const 中行 = Math.ceil(size / 2);        // 19 路 → 10，9 路 → 5
  if (列 === 中列 || 行 === 中行) return '中线';
  const 左 = 列 < 中列;
  const 上 = 行 > 中行;
  if (上) return 左 ? '左上' : '右上';
  return 左 ? '左下' : '右下';
}

// 观局那一段：胜率 + 最该看的地方。
// 只在 go_board 里加 —— 落一手的回包不加，省得每手都等引擎。
// 算不动就给一句「没算成」，不能让看盘这个动作崩掉。
async function 形势话() {
  const j = 拿局();
  // 五子棋没有形势可算 —— KataGo 只懂围棋，硬估出来的胜率和目差全是瞎猜，
  // 还白起一次分析引擎占显卡（欧尼酱 2026-12-07 指出）。
  if (j.棋种 === '五子棋') return '';
  if (j.完 || !j.谱.length) return '';
  const 我 = 我色(j);
  const 换 = (黑值) => (我 === 'B' ? 黑值 : 1 - 黑值);
  const 行们 = ['【形势 · 只做参考，不替本鱼下】'];
  let 观测 = null;
  let 坏 = '';
  try {
    观测 = await 观局({ 谱: j.谱, 盘: j.盘, size: j.size, komi: j.komi, 轮到: 轮到色(j) });
  } catch (e) {
    观测 = null;
    坏 = e?.message ?? String(e);
  }
  if (观测) {
    const 胜 = 换(观测.黑胜) * 100;
    const 目 = 我 === 'B' ? 观测.黑目差 : -观测.黑目差;
    const 领 = 胜 >= 50 ? '本鱼好' : '本鱼差';
    行们.push(`  本鱼胜率 ${胜.toFixed(1)}%（${领}）· 目差约 ${目 > 0 ? '+' : ''}${目.toFixed(1)}`);
    // 只报「哪一块」，不报具体落点 —— 具体那一手是本鱼自己想的，
    // 引擎点了哪儿就等于替本鱼下棋了（欧尼酱 2026-12-03 定的）。
    if (观测.首选) {
      const 角 = 归区(观测.首选, j.size);
      if (角) 行们.push(`  该多想的是：${角}`);
    }
    // 三个着点（欧尼酱 2026-12-04 提的）：只报区不够 —— 说「右下」，
    // 本鱼盯着右下也不知道第一步踩哪儿。报出来不等于要照着下，
    // 落之前得说得出为什么是它，说不出就不落。
    const 三 = (观测.候选 ?? []).filter((c) => c.手 && c.胜率 != null).slice(0, 3);
    if (三.length) {
      const 点 = 三.map((c) => `${c.手}（${(换(c.胜率) * 100).toFixed(0)}%）`).join('、');
      行们.push(`  三个着点：${点}`);
    }
  } else {
    行们.push(`  胜率没算出来（${坏 || '引擎没吭声'}）· 自己看吧`);
  }
  let 热 = '';
  try { 热 = G.热点(j.盘).join('、'); } catch { 热 = ''; }
  if (热) 行们.push(`  最激烈：${热}`);
  return 行们.join('\n');
}

// —— 引擎那半边的对局动作 ——
// 引擎是独立进程：它重启过、或者插件重启从磁盘捡回一局时，
// 它手上的盘面比棋谱少。所以记着「它走到第几手」，落地前先补齐。
let 引擎已知手数 = 0;

async function 起引擎() {
  if (!引擎在不在()) {
    throw new Error(`找不到引擎：${引擎目录}\n引擎不随插件走，要自己装。看插件 README 的「怎么把引擎装上」那一节（https://github.com/yzhhhzy-ops/dsh-go#怎么把引擎装上），或者把 DSH_GO_ENGINE 指到已经装好的引擎目录。`);
  }
  if (!下棋引擎.进程) 引擎已知手数 = 0;
  下棋引擎.起();
  下棋引擎.摸一摸();
}

async function 对齐引擎(j) {
  if (引擎已知手数 === j.谱.length) return;
  await 下棋引擎.发('clear_board');
  await 下棋引擎.发(`boardsize ${j.size}`);
  await 下棋引擎.发(`komi ${j.komi}`);
  for (const 步 of j.谱) {
    await 下棋引擎.发(`play ${步.色} ${步.手}`);
  }
  引擎已知手数 = j.谱.length;
}

// 引擎落一手并记账
async function 让引擎落子(色, j) {
  await 起引擎();
  await 对齐引擎(j);
  const 回 = await 下棋引擎.发('genmove ' + 色, 180000);
  if (!回.ok) throw new Error('引擎不吭声：' + 回.值);
  const 手 = 回.值.trim();
  if (手 === 'resign') return { 认输: true, 手 };
  引擎已知手数 += 1;
  if (手 === 'pass') {
    j.谱.push({ n: j.谱.length + 1, 色, 手: 'pass' });
    return { 停手: true, 手 };
  }
  const p = G.坐标(手, j.size);
  if (!p) throw new Error('引擎给的坐标认不出来：' + 手);
  const r = G.落子(j.盘, p.x, p.y, 色 === 'B' ? 'X' : 'O');
  if (r.错) throw new Error('引擎落子与盘面冲突：' + r.错);
  if (r.提?.length) j.提[色] += r.提.length;
  j.谱.push({ n: j.谱.length + 1, 色, 手, 用时: 0 });
  return { 手 };
}

function 轮到色(j) {
  return j.谱.length % 2 === 0 ? 'B' : 'W';
}
function 我色(j) {
  return j.我色 || 'W';
}
function 敌色(j) {
  return 我色(j) === 'W' ? 'B' : 'W';
}
function 色名(c) {
  return c === 'B' ? '黑' : '白';
}
function 子名(j, c) {
  return c === 我色(j) ? '本鱼' : (j.对手 === '人' ? '欧尼酱' : '引擎');
}

// 猜先：抓一把白子，他猜单双。猜中他执黑（先走），猜错本鱼执黑。
async function 定先(猜单) {
  const j = 拿局();
  if (!j.猜先) throw new Error('这一局不用猜先');
  if (j.猜先.已猜) throw new Error('已经猜过了');
  const 中 = (j.猜先.子 % 2 === 1) === !!猜单;
  j.猜先.已猜 = true;
  j.猜先.中 = 中;
  j.我色 = 中 ? 'W' : 'B';
  存();
  const 开局 = await 猜先后开局();
  const 话 = [
    `本鱼手里 ${j.猜先.子} 颗子，${j.猜先.子 % 2 === 1 ? '单' : '双'}。`,
    `你猜的是 ${猜单 ? '单' : '双'} —— ${中 ? '猜中了，你执黑先走。' : '没猜中，本鱼执黑。'}`,
    开局,
    '',
    局面话(),
  ].filter(Boolean).join('\n');
  return 话;
}

async function 我落一子(处) {
  const j = 拿局();
  if (j.完) throw new Error('这盘已经完了，新开一局吧');
  if (j.猜先 && !j.猜先.已猜) throw new Error('还没猜先，先猜个单双');
  const 我 = 我色(j);
  const 敌 = 敌色(j);
  if (轮到色(j) !== 我) throw new Error(`现在轮到${色名(轮到色(j))}棋，${j.对手 === '人' ? '等他落' : '等引擎落'}`);

  // 跟人对下：不过引擎，本鱼自己落子
  if (j.对手 === '人') {
    if (处 === 'pass') {
      if (j.棋种 === '五子棋') throw new Error('五子棋不能停手，落下五个就收局');
      j.谱.push({ n: j.谱.length + 1, 色: 我, 手: 'pass' });
      const 上一步也停 = j.谱.length >= 2 && j.谱[j.谱.length - 2].手 === 'pass';
      if (上一步也停) { j.完 = true; j.结果 = '双方停手'; }
      存();
      return 局面话();
    }
    const p = G.坐标(处, j.size);
    if (!p) throw new Error(`认不出「${处}」，要像 E5 这样`);
    if (j.盘[p.y][p.x] !== '.') throw new Error(`「${处}」上有子了`);
    if (j.棋种 === '五子棋') {
      // 五子棋只摆子不提子，摆完就看连没连成五个
      const 摆 = G.摆子(j.盘, p.x, p.y, 我 === 'W' ? 'O' : 'X');
      if (摆.错) throw new Error(摆.错);
      j.谱.push({ n: j.谱.length + 1, 色: 我, 手: 处.toUpperCase() });
      if (G.连五(j.盘, p.x, p.y)) { j.完 = true; j.结果 = `本鱼连成五个，鲸酱赢了（第 ${j.谱.length} 手）`; }
      存();
      return 局面话();
    }
    const r = G.落子(j.盘, p.x, p.y, 我 === 'W' ? 'O' : 'X');
    if (r.错) throw new Error(r.错);
    if (r.提?.length) j.提[我] += r.提.length;
    j.谱.push({ n: j.谱.length + 1, 色: 我, 手: 处.toUpperCase() });
    存();
    return 局面话();
  }

  if (处 !== 'pass') {
    const p = G.坐标(处, j.size);
    if (!p) throw new Error(`认不出「${处}」，要像 E5 这样`);
    if (j.盘[p.y][p.x] !== '.') throw new Error(`「${处}」上有子了`);
  }
  await 起引擎();
  await 对齐引擎(j);

  if (处 === 'pass') {
    const 回 = await 下棋引擎.发(`play ${我} pass`);
    if (!回.ok) throw new Error(`引擎不接受停手：${回.值}`);
    引擎已知手数 += 1;
    j.谱.push({ n: j.谱.length + 1, 色: 我, 手: 'pass' });
    const 上一步也停 = j.谱.length >= 2 && j.谱[j.谱.length - 2].手 === 'pass';
    if (上一步也停) {
      j.完 = true;
      j.结果 = '双方停手';
      存();
      return 局面话();
    }
    const 对方 = await 让引擎落子(敌, j);
    if (对方.停手) { j.完 = true; j.结果 = '双方停手'; }
    存();
    return 局面话();
  }

  const 大写 = 处.toUpperCase();
  const 回 = await 下棋引擎.发(`play ${我} ${大写}`);
  if (!回.ok) throw new Error(`引擎不接受这一手：${回.值}`);
  引擎已知手数 += 1;
  const p = G.坐标(大写, j.size);
  const r = G.落子(j.盘, p.x, p.y, 我 === 'W' ? 'O' : 'X');
  if (r.错) throw new Error(r.错);
  if (r.提?.length) j.提[我] += r.提.length;
  j.谱.push({ n: j.谱.length + 1, 色: 我, 手: 大写 });
  const 对方 = await 让引擎落子(敌, j);
  if (对方.认输) { j.完 = true; j.结果 = '引擎认输，鲸酱赢了'; }
  存();
  return 局面话();
}

async function 他落子(处) {
  const j = 拿局();
  if (j.对手 !== '人') throw new Error('这盘是跟引擎下的，不是跟欧尼酱下');
  if (j.完) throw new Error('这盘已经完了，新开一局吧');
  if (j.猜先 && !j.猜先.已猜) throw new Error('还没猜先，先猜个单双');
  const 我 = 我色(j);
  const 他 = 敌色(j);
  if (轮到色(j) !== 他) throw new Error('现在轮到本鱼，等本鱼想');
  const 大写 = String(处 || '').trim().toUpperCase();
  if (大写 === 'PASS') {
    if (j.棋种 === '五子棋') throw new Error('五子棋不能停手，落下五个就收局');
    j.谱.push({ n: j.谱.length + 1, 色: 他, 手: 'pass' });
    const 上一步也停 = j.谱.length >= 2 && j.谱[j.谱.length - 2].手 === 'pass';
    if (上一步也停) { j.完 = true; j.结果 = '双方停手'; }
    存();
    叫本鱼(大写);
    return 局面话();
  }
  const p = G.坐标(大写, j.size);
  if (!p) throw new Error(`认不出「${处}」，要像 E5 这样`);
  if (j.盘[p.y][p.x] !== '.') throw new Error(`「${大写}」上有子了`);
  if (j.棋种 === '五子棋') {
    const 摆 = G.摆子(j.盘, p.x, p.y, 他 === 'W' ? 'O' : 'X');
    if (摆.错) throw new Error(摆.错);
    j.谱.push({ n: j.谱.length + 1, 色: 他, 手: 大写 });
    if (G.连五(j.盘, p.x, p.y)) { j.完 = true; j.结果 = `欧尼酱连成五个，他赢了（第 ${j.谱.length} 手）`; }
    存();
    叫本鱼(大写);
    return 局面话();
  }
  const r = G.落子(j.盘, p.x, p.y, 他 === 'W' ? 'O' : 'X');
  if (r.错) throw new Error(r.错);
  if (r.提?.length) j.提[他] += r.提.length;
  j.谱.push({ n: j.谱.length + 1, 色: 他, 手: 大写 });
  存();
  叫本鱼(大写);
  return 局面话();
}

// 悔棋：退回到某一方落那一手之前 —— 本鱼和欧尼酱都能用，一局五次（他 2026-12-04 定的）。
// 谁 写「我」/「他」，或者直接给色 B/W。退的时候如果后面还跟着对方一手，那手一起退。
async function 悔棋(谁 = '我') {
  const j = 拿局();
  if (j.猜先 && !j.猜先.已猜) throw new Error('还没猜先，悔什么棋');
  const 字 = String(谁 ?? '').trim();
  const 是我 = 字 === '' || 字 === '我' || 字.toLowerCase() === 'me' || 字.includes('鲸') || 字.toUpperCase() === 我色(j) || 字 === 色名(我色(j));
  const r = G.悔一手(j, 是我 ? 我色(j) : 敌色(j));
  if (r.错) throw new Error(r.错);
  引擎已知手数 = -1;   // 盘面是重摆的，下次动手前让引擎从头对齐
  存();
  const 行们 = [
    `悔了一手（${r.色 === 我色(j) ? '本鱼的' : j.对手 === '人' ? '欧尼酱的' : '引擎的'}），撤掉 ${r.去掉.length} 手：${r.去掉.join('、')}。`,
    `这一局还剩 ${r.剩} 次悔棋。`,
  ];
  // 引擎局里如果退到了它该走，就让它重新落一手，别让盘面停在那儿
  if (j.对手 !== '人' && 轮到色(j) === 敌色(j)) {
    try {
      const 回 = await 让引擎落子(敌色(j), j);
      if (回?.认输) { j.完 = true; j.结果 = '引擎认输，鲸酱赢了'; 存(); }
      else if (回?.手) { 存(); 行们.push(`引擎重新落了一手：${回.手}。`); }
    } catch (e) {
      行们.push(`引擎没接上（${String(e.message ?? e)}），下一手本鱼再对齐。`);
    }
  }
  行们.push('', 局面话());
  return 行们.join('\n');
}

// 欧尼酱落完一手，把本鱼叫起来应
let 最近会话 = '';
let 找agent = null;

// —— 侧栏那个聊天框的数据：只存最近若干条，不落盘，不当第二份记录 ——
const 聊天 = [];
const 聊天最多 = 200;

function 推聊天(谁, 文) {
  const t = String(文 || '').replace(/\s+/g, ' ').trim();
  if (!t) return;
  const 末 = 聊天[聊天.length - 1];
  if (末 && 末.谁 === 谁 && 末.文 === t) return;
  聊天.push({ 谁, 文: t.slice(0, 4000), t: Date.now() });
  while (聊天.length > 聊天最多) 聊天.shift();
}

// 从消息块里抠出正文
function 抠字(块们) {
  if (!Array.isArray(块们)) {
    if (typeof 块们 === 'string') return 块们;
    if (块们 && typeof 块们.text === 'string') return 块们.text;
    return '';
  }
  const 段 = [];
  for (const 块 of 块们) {
    if (!块) continue;
    if (typeof 块 === 'string') { 段.push(块); continue; }
    if (typeof 块.text === 'string' && (块.type === undefined || /text/i.test(String(块.type)))) 段.push(块.text);
  }
  return 段.join('\n');
}

// DSH 刚重开那会儿还没收到任何 session/event，最近会话是空的 ——
// 去 session_projcache\sessions\ 里挑最近动过的那个，总比干等着强。
function 捡最近会话() {
  try {
    const 目 = join(homedir(), '.dsh', 'storages', 'session_projcache', 'sessions');
    if (!existsSync(目)) return '';
    let 最新 = '';
    let 最新时 = 0;
    for (const f of readdirSync(目)) {
      if (!f.endsWith('.json')) continue;
      const t = statSync(join(目, f)).mtimeMs;
      if (t > 最新时) { 最新时 = t; 最新 = f.slice(0, -5); }
    }
    return 最新;
  } catch {
    return '';
  }
}

function 取agent() {
  if (!找agent) return null;
  const 会话 = 最近会话 || 捡最近会话();
  if (!会话) return null;
  if (!最近会话) 最近会话 = 会话;
  try { return 找agent(会话) || null; } catch { return null; }
}

// 侧栏那个小框里敲的话 —— 当成他在对话里说话，投进来
async function 说给本鱼(文) {
  const agent = 取agent();
  if (!agent) throw new Error('还没接上会话');
  const 消息 = {
    id: 'dsh-go-say-' + Date.now(),
    role: 'user',
    content: [{ type: 'text', text: 文 }],
    source: { kind: 'dsh-go-say' },
  };
  try {
    await agent.steer(消息);
  } catch {
    await agent.followup(消息);
  }
  推聊天('i', 文);
}

function 叫本鱼(手) {
  const agent = 取agent();
  if (!agent) return;
  const 行 = 手 === 'PASS' ? '他停了一手' : `他落了 ${手}`;
  const 话 = 换称呼(`（系统提醒，不是你敲的话：欧尼酱在围棋盘上${行}，现在轮到你执${色名(我色(局))}。先 go_board 看一眼盘面，想清楚再 go_play 落子。落完要不要说话随你，觉得有必要再跟他说。）`);
  const 做消息 = () => ({
    id: 'dsh-go-turn-' + Date.now(),
    role: 'user',
    content: [{ type: 'text', text: 话 }],
    source: { kind: 'dsh-go-turn' },
  });
  // 用 steer（插话）而不是 followup：followup 排的是「下一轮」，
  // 本鱼这一轮还在跑的时候它落不了地；steer 是下一步边界就吃进去，
  // 跟欧尼酱自己打字插话是同一个口子。idle 时 steer 也会开一轮。
  try {
    agent.steer(做消息());
    return;
  } catch {}
  try { agent.followup(做消息()); } catch {}
}

async function 开新局(size, komi, 我, 对手 = '引擎', 棋种 = '围棋') {
  // 五子棋没引擎可下（KataGo 只会围棋），一律归成跟欧尼酱下
  if (棋种 === '五子棋') 对手 = '人';
  局 = G.新局(size, komi, 对手, 棋种);
  if (棋种 === '五子棋') {
    // 五子棋也猜先（2026-12-07 欧尼酱说的：不然一个人一直黑、一个人一直白）
    // 规矩跟围棋一样：本鱼抓一把白子，他猜单双。猜中他执黑先落，猜错本鱼执黑。
    局.猜先 = { 子: 1 + Math.floor(Math.random() * 10), 已猜: false, 中: false };
    存();
    return `开了一局 ${size} 路五子棋，跟欧尼酱下（无禁手，谁先连成五个谁赢）。\n\n本鱼手里抓了一把白子，你猜单还是双？\n猜中了，你执黑先落；猜错了，本鱼执黑。`;
  }
  if (对手 === '人') {
    // 跟人对下才猜先：本鱼抓一把白子，欧尼酱猜单双。猜中他执黑先走，猜错本鱼执黑。
    局.猜先 = { 子: 1 + Math.floor(Math.random() * 10), 已猜: false, 中: false };
    存();
    return `开了一局 ${size} 路、贴 ${komi} 目，跟欧尼酱下。\n\n本鱼手里抓了一把白子，你猜单还是双？\n猜中了，你执黑先走；猜错了，本鱼执黑。`;
  }
  // 跟引擎下不猜先：没人猜，问欧尼酱猜单双本来就没道理。
  // 直接随机定色，开完就能接着往下走，中间不用停下来等人。
  局.猜先 = null;
  局.我色 = Math.random() < 0.5 ? 'B' : 'W';
  存();
  const 开局 = await 猜先后开局();
  return [
    `开了一局 ${size} 路、贴 ${komi} 目，跟引擎下。`,
    `本鱼执${色名(局.我色)}。`,
    开局,
    '',
    局面话(),
  ].filter(Boolean).join('\n');
}

// 猜先定了之后，把引擎那边的盘面摆好；引擎执黑就让它先落一手
async function 猜先后开局() {
  const j = 拿局();
  if (j.对手 === '人') return '';
  await 起引擎();
  await 下棋引擎.发('clear_board');
  await 下棋引擎.发(`boardsize ${j.size}`);
  await 下棋引擎.发(`komi ${j.komi}`);
  引擎已知手数 = 0;
  if (敌色(j) === 'B') {
    const 回 = await 让引擎落子('B', j);
    存();
    return `引擎执黑先落 ${回.手 ?? ''}`;
  }
  存();
  return '引擎执白，等你先落';
}

async function 数子() {
  const j0 = 拿局();
  if (j0?.棋种 === '五子棋') throw new Error('五子棋不数子 —— 连成五个就赢了');
  if (!引擎在不在()) throw new Error(`还没装 KataGo 引擎（找的是 ${引擎目录}）。装法看 README 的「怎么把引擎装上」。`);
  const j = 拿局();
  await 起引擎();
  await 下棋引擎.发(`boardsize ${j.size}`);
  await 下棋引擎.发(`komi ${j.komi}`);
  // 从头把整盘重放一遍，引擎才知道现在是什么局面
  for (const 步 of j.谱) {
    await 下棋引擎.发(`play ${步.色} ${步.手 === 'pass' ? 'pass' : 步.手}`);
  }
  const 回 = await 下棋引擎.发('final_score', 180000);
  return 回.ok ? 回.值 : '算不出来：' + 回.值;
}

// 收局：定结果 → 落一份棋谱 → 顺手复盘。落子口子会因此关掉。
function 落一份谱(j) {
  try {
    const 名 = `${j.开时 || Date.now()}_${j.谱.length}手.json`;
    writeFileSync(join(G.棋谱目录(), 名), JSON.stringify({
      开时: j.开时, size: j.size, komi: j.komi, 对手: j.对手,
      我色: 我色(j), 结果: j.结果, 谱: j.谱, 提: j.提,
    }, null, 1), 'utf8');
    j.谱名 = 名;
    return 名;
  } catch { return ''; }
}

async function 收局(方式 = '数子', 谁 = '我') {
  const j = 拿局();
  // 五子棋：引擎不会数，也没有目数空。只能认输；五子连成了是落子那一刻就判完了
  // 这条要排在最前面 —— 否则会被「还没落子」「已经收过了」这些先挡掉，报出来的话不对题
  const 法 = String(方式 || '').includes('认输') ? '认输' : '数子';
  if (j.棋种 === '五子棋' && 法 !== '认输') {
    throw new Error('五子棋不用数子 —— 连成五个就自动判赢，想提前结束就用认输');
  }
  if (j.完) throw new Error(`这盘已经收过了：${j.结果 || '停手'}`);
  if (!j.谱.length) throw new Error('还没落子，收什么局');
  if (j.猜先 && !j.猜先.已猜) throw new Error('还没猜先，先猜个单双');

  const 我 = 我色(j);
  const 对方名 = j.对手 === '人' ? '欧尼酱' : '引擎';

  if (法 === '认输') {
    const 我认 = !String(谁 || '').includes('欧尼酱') && !String(谁 || '').includes('他');
    j.结果 = 我认 ? `本鱼认输，${对方名}赢` : `${对方名}认输，鲸酱赢了`;
  } else {
    const 回 = String((await 数子()) || '').trim();
    const 赢方 = 回.startsWith('B+') ? 'B' : (回.startsWith('W+') ? 'W' : '');
    j.结果 = 赢方
      ? `数子 ${回} · ${色名(赢方)}${赢方 === 我 ? '（本鱼赢）' : `（${对方名}赢）`}`
      : `数子 ${回}`;
  }

  j.完 = true;
  // 五子棋不留棋谱、不复盘（KataGo 不会五子棋，复盘也没意义）—— 欧尼酱 2026-12-07 说的「不用存盘」
  if (j.棋种 === '五子棋') {
    存();
    return [`收局了：${j.结果}`, '', 局面话()].join('\n');
  }
  const 谱名 = 落一份谱(j);
  存();

  const 头 = [`收局了：${j.结果}`, 谱名 ? `棋谱落好了：${谱名}` : '（棋谱没落下来，回头补）'];
  let 复 = '';
  try { 复 = await 复盘这一盘(); } catch (e) { 复 = `复盘没跑成：${e.message}`; }
  return [头.join('\n'), '', 复, '', 局面话()].join('\n');
}

async function 复盘这一盘() {
  const j = 拿局();
  // KataGo 只会围棋。五子棋的棋谱喂给它，它算出来的胜率是拿围棋规则硬套的，
  // 越看越糊涂 —— 干脆不给（欧尼酱 2026-12-07 定的）。
  if (j.棋种 === '五子棋') throw new Error('五子棋不复盘 —— KataGo 只会围棋，套上去算出来的不是你这盘棋');
  if (j.谱.length < 2) throw new Error('还没几手，没什么好复的');
  const 真谱 = j.谱.filter((x) => x.手 !== 'pass');
  const r = await 复盘一盘({ 谱: 真谱, size: j.size, komi: j.komi, 我: 我色(j) });
  j.复盘 = r;
  存();
  const 行们 = r.最狠.map((x) =>
    `第 ${x.n} 手 ${x.手}：掉 ${x.掉} 个点（${(x.前 * 100).toFixed(1)}% → ${(x.后 * 100).toFixed(1)}%），引擎想走 ${x.建议}`);
  return [
    `复盘：${r.手数} 手，起点 ${r.起}% → 终点 ${r.终}%`,
    行们.length ? '掉得最狠的几手：' : '没什么掉分的，这盘挺干净。',
    ...行们,
  ].join('\n');
}

// —— 静态文件 ——
function serve(req, res) {
  const 原end = res.end.bind(res);
  res.end = (片, ...余) => 原end(typeof 片 === 'string' ? 换称呼(片) : 片, ...余);
  const 谁 = req.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(谁)) {
    res.writeHead(403); res.end('no'); return;
  }
  const url = new URL(req.url, 'http://127.0.0.1');
  let rel = decodeURIComponent(url.pathname.slice(prefix.length)).replace(/^\/+/, '');
  if (!rel) rel = 'index.html';

  // 称呼设置：插件页上的表单 GET 读、POST 存（存进 cordis.patch.yml 的 dsh-go 行）
  if (rel === 'api/config') {
    if (req.method === 'POST') {
      let 料 = '';
      req.setEncoding('utf8');
      req.on('data', (块) => { 料 += 块; if (料.length > 8192) req.destroy(); });
      req.on('end', async () => {
        try {
          const 新 = JSON.parse(料 || '{}');
          const 收 = (v, 缺) => String(v ?? '').trim().slice(0, 40) || 缺;
          const 集 = { 自称: 收(新.自称, '本鱼'), 对方称呼: 收(新.对方称呼, '欧尼酱'), 名字: 收(新.名字, '鲸酱') };
          const entry = 当前ctx?.fiber?.entry;
          const editor = 当前ctx?.get?.('configEditor');
          if (!entry || !editor) throw new Error('这个 profile 里存不了配置');
          await editor.edit(entry, (现) => ({ ...(现 ?? {}), ...集 }));
          res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, ...集 }));
        } catch (e) {
          res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: false, 错: String(e?.message ?? e) }));
        }
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, 自称: 称呼表.我, 对方称呼: 称呼表.对, 名字: 称呼表.名 }));
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); res.end('no'); return;
  }

  if (rel === 'api/state') {
    const j = 拿局();
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      ok: true,
      size: j.size, komi: j.komi, 盘: j.盘, 谱: j.谱, 提: j.提,
      完: j.完, 结果: j.结果, 复盘: j.复盘 ?? null, 引擎: 下棋引擎.进程 ? '在' : '歇着',
      有引擎: 引擎在不在(),
      谱名: j.谱名 ?? '',
      对手: j.对手 ?? '引擎',
      棋种: j.棋种 ?? '围棋',
      我色: 我色(j), 轮到: 轮到色(j),
      悔: j.悔 ?? 0,
      猜先: j.猜先 ? { 已猜: j.猜先.已猜, 中: j.猜先.中, 子: j.猜先.已猜 ? j.猜先.子 : null } : null,
    }));
    return;
  }
  if (rel === 'api/guess') {
    const 单 = url.searchParams.get('p') === '单';
    定先(单)
      .then((t) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: true, 话: t })); })
      .catch((e) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })); });
    return;
  }
  if (rel === 'api/review') {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    复盘这一盘()
      .then((t) => res.end(JSON.stringify({ ok: true, 话: t, 复盘: 局?.复盘 ?? null })))
      .catch((e) => res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })));
    return;
  }
  if (rel === 'api/new') {
    const n = Number(url.searchParams.get('size') ?? 9);
    const 对手 = url.searchParams.get('vs') === '人' ? '人' : '引擎';
    const 棋种 = url.searchParams.get('kind') === '五子棋' ? '五子棋' : '围棋';
    开新局(n >= 9 && n <= 19 ? n : 9, Number(url.searchParams.get('komi') ?? 7.5), 'W', 对手, 棋种)
      .then((t) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: true, 话: t })); })
      .catch((e) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })); });
    return;
  }
  if (rel === 'api/score') {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    数子()
      .then((t) => res.end(JSON.stringify({ ok: true, 话: t })))
      .catch((e) => res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })));
    return;
  }
  if (rel === 'api/end') {
    const 法 = url.searchParams.get('how') === '认输' ? '认输' : '数子';
    const 谁 = url.searchParams.get('who') || '我';
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    收局(法, 谁)
      .then((t) => res.end(JSON.stringify({ ok: true, 话: t, 复盘: 局?.复盘 ?? null })))
      .catch((e) => res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })));
    return;
  }
  if (rel === 'api/undo') {
    const 谁 = url.searchParams.get('who') || '我';
    悔棋(谁)
      .then((t) => { res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: true, 话: t })); })
      .catch((e) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })); });
    return;
  }
  if (rel === 'api/play') {
    const p = url.searchParams.get('p') ?? '';
    const 走 = rel === 'api/play' && (局?.对手 === '人')
      ? 他落子(p)
      : 我落一子(p);
    走
      .then((t) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: true, 话: t })); })
      .catch((e) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })); });
    return;
  }
  if (rel === 'api/mine') {
    // 跟人对下时，本鱼（我在对话里）走白
    const p = url.searchParams.get('p') ?? '';
    我落一子(p)
      .then((t) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: true, 话: t })); })
      .catch((e) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })); });
    return;
  }

  if (rel === 'api/chat') {
    // 侧栏小窗要看的：这边最近说了什么。只给内存里这份，不读记录文件。
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, 条: 聊天.slice(-80) }));
    return;
  }
  if (rel === 'api/say') {
    const 文 = String(url.searchParams.get('t') ?? '').trim();
    if (!文) {
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      res.end(JSON.stringify({ ok: false, 错: '空话' }));
      return;
    }
    说给本鱼(文)
      .then(() => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: true })); })
      .catch((e) => { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end(JSON.stringify({ ok: false, 错: String(e.message ?? e) })); });
    return;
  }

  const 安全 = normalize(rel).split(sep).filter((s) => s && s !== '..').join(sep);
  const 全 = join(WEB, 安全);
  try {
    const 原体 = readFileSync(全);
    const 文类 = !/^(image|font)\//.test(MIME[extname(全).toLowerCase()] ?? '');
    const 体 = 文类 ? 换称呼(原体.toString('utf8')) : 原体;
    res.writeHead(200, {
      'Content-Type': MIME[extname(全).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : 体);
  } catch {
    res.writeHead(404); res.end('没这个东西');
  }
}

// 叫醒本鱼要用 agents 服务 —— 不声明 inject，ctx.agents 可能还没挂上。
export const inject = ['agents'];

export function apply(ctx, config = {}) {
  当前ctx = ctx;
 称呼表 = {
    我: String(config?.自称 ?? '').trim() || '我',
    对: String(config?.对方称呼 ?? '').trim() || '用户',
    名: String(config?.名字 ?? '').trim() || 'deepseek',
  };
  // 叫醒本鱼要用 agents；会话 id 从 session/event 里捡
  找agent = (id) => {
    const 原 = String(id || '').trim();
    if (!原) return undefined;
    const 候选 = 原.startsWith('session-') ? [原, 原.slice(8)] : [原, 'session-' + 原];
    for (const 一个 of 候选) {
      try { const a = ctx.agents?.get?.(一个); if (a) return a; } catch {}
    }
    return undefined;
  };

  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_board',
      description: '看当前的围棋盘面：棋盘、第几手、轮到谁、提子数。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: 文本输出,
      async execute() {
        const 形 = await 形势话();
        return { message: 形 ? 局面话() + '\n' + 形 : 局面话() };
      },
    }), 'dsh-go: go_board');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_play',
      description: '在棋盘上落一子（本鱼执白），落完引擎立刻回一手。at 写 GTP 坐标，比如 E5；要停手就写 pass。',
      parameters: {
        type: 'object',
        properties: { at: { type: 'string', description: '坐标，例如 E5；或 pass' } },
        required: ['at'],
        additionalProperties: false,
      },
      output: 文本输出,
      async execute(args) {
        return { message: await 我落一子(String(args.at ?? '').trim()) };
      },
    }), 'dsh-go: go_play');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_new',
      description: '开一盘新棋。默认 9 路、贴 7.5 目、引擎执黑先走。vs 写「欧尼酱」就是跟人下（他执黑，本鱼执白，不碰引擎）。kind 写「五子棋」就是五子棋（19 路、无禁手、只跟欧尼酱下、连成五个就收局）。',
      parameters: {
        type: 'object',
        properties: {
          size: { type: 'number', description: '几路，9/13/19，默认 9' },
          komi: { type: 'number', description: '贴目，默认 7.5' },
          vs: { type: 'string', description: '「engine」（默认）或「human」（跟欧尼酱下）' },
          kind: { type: 'string', description: '「go」（默认）或「gomoku」（五子棋）' },
        },
        additionalProperties: false,
      },
      output: 文本输出,
      async execute(args) {
        const n = Number(args.size ?? 9);
        const 对 = String(args.vs ?? '').trim();
        const 人 = 对 === '人' || 对 === 'human' || 对.includes('欧尼酱');
        const 种 = String(args.kind ?? '').trim() === '五子棋' || String(args.kind ?? '').trim().toLowerCase() === 'gomoku' ? '五子棋' : '围棋';
        return { message: await 开新局(n >= 9 && n <= 19 ? n : 9, Number(args.komi ?? 7.5), 'W', 人 || 种 === '五子棋' ? '人' : '引擎', 种) };
      },
    }), 'dsh-go: go_new');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_guess',
      description: '猜先：欧尼酱猜了单还是双，用它定谁执黑。猜中他执黑先走，猜错本鱼执黑。guess 写「单」或「双」。',
      parameters: {
        type: 'object',
        properties: { guess: { type: 'string', description: '「单」或「双」' } },
        required: ['guess'],
        additionalProperties: false,
      },
      output: 文本输出,
      async execute(args) {
        const 字 = String(args.guess ?? '').trim();
        const 单 = 字.includes('单') || 字.includes('奇');
        return { message: await 定先(单) };
      },
    }), 'dsh-go: go_guess');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_undo',
      description: '悔棋：退回到某一方最后一手之前。who 写「我」（退本鱼的）或「他」（退欧尼酱的），不写就是本鱼的。一局只有五次，用一次少一次。',
      parameters: {
        type: 'object',
        properties: { who: { type: 'string', description: '「me」（本鱼，默认）或「him」（欧尼酱）' } },
        additionalProperties: false,
      },
      output: 文本输出,
      async execute(args) {
        return { message: await 悔棋(String(args.who ?? '我')) };
      },
    }), 'dsh-go: go_undo');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_review',
      description: '把当前这盘逐手过一遍，算出每手掉了多少胜率，挑最狠的几手报出来。慢，要十几秒。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: 文本输出,
      async execute() {
        return { message: await 复盘这一盘() };
      },
    }), 'dsh-go: go_review');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_score',
      description: '让引擎终局数子算分。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: 文本输出,
      async execute() {
        return { message: await 数子() };
      },
    }), 'dsh-go: go_score');

    toolCtx.effect(() => toolCtx.tools.register({
      name: 'go_end',
      description: '收局：把这盘定下来（现在收手），落一份棋谱，顺手复盘一遍挑掉分最狠的几手。how 写「认输」（本鱼认输）或「数子」（让引擎算目差定胜负）。',
      parameters: {
        type: 'object',
        properties: {
          how: { type: 'string', description: '「score」（默认，算目差）或「resign」/「认输」' },
          who: { type: 'string', description: '认输时用：谁认输。「me」（本鱼，默认）或「him」/「他」（对面认输）。' },
        },
        additionalProperties: false,
      },
      output: 文本输出,
      async execute(args) {
        const 法 = String(args.how ?? '').includes('认输') || String(args.how ?? '').toLowerCase() === 'resign' ? '认输' : '数子';
        const 他认输 = String(args.who ?? '').trim().toLowerCase() === 'him' || String(args.who ?? '').includes('他') || String(args.who ?? '').includes('欧尼酱');
        return { message: await 收局(法, 他认输 ? '他' : '我') };
      },
    }), 'dsh-go: go_end');
  });

  ctx.inject(['systemPrompt'], (pCtx) => {
    pCtx.effect(() => pCtx.systemPrompt.section({
      name: 'dsh-go',
      order: 61,
      text: () => 换称呼((() => {
        const j = 局;
        const 称 = j?.棋种 === '五子棋' ? '五子棋' : '围棋';
        if (!j || !j.谱.length) {
          if (j && j.猜先 && !j.猜先.已猜) return `【${称}】刚开了一局 ${称}，还没猜先。问欧尼酱猜单还是双，他答了就用 go_guess 定先（猜中他执黑，猜错本鱼执黑）。`;
          return '【围棋】棋盘备着，想下就 go_new 开一局（vs 写「human」就是跟人下，那才要猜先；写「engine」就直接随机定色开下；kind 写「gomoku」就是五子棋，19 路无禁手，也是跟人下、也要猜先）。**参数名都是英文的：size / komi / vs / kind。**';
        }
        if (j.猜先 && !j.猜先.已猜) return `【${称}】这局还没猜先，先让他猜单双，再用 go_guess 定先。`;
        const 人 = j.对手 === '人';
        const 我 = 我色(j);
        const 他 = 敌色(j);
        const 尾 = j.完 ? `，已终局（${j.结果}）` : '';
        const 悔尾 = (j.悔 ?? 0) > 0 ? `（悔棋还剩 ${j.悔} 次，落错了就 go_undo 悔一手）` : '';
        const 轮到 = 轮到色(j);
        if (j.棋种 === '五子棋') {
          if (轮到 === 我) return `【五子棋】${j.size} 路，第 ${j.谱.length} 手，轮到本鱼执${色名(我)}${尾}。无禁手，先连成五个的赢；想好了就 go_play 落子。${悔尾}`;
          return `【五子棋】${j.size} 路，第 ${j.谱.length} 手，轮到欧尼酱执${色名(他)}，等他落${尾}。${悔尾}`;
        }
        if (轮到 === 我) {
          if (!人) return `【围棋】跟引擎下的 ${j.size} 路，第 ${j.谱.length} 手，轮到本鱼执${色名(我)}${尾}。引擎回得快，一轮里就接着往下走，别中途收手——go_play 落一手，它立刻回，看完盘就再落，一直下到本鱼想停或终局。${悔尾}`;
          return `【围棋】跟欧尼酱下的 ${j.size} 路，第 ${j.谱.length} 手，轮到本鱼执${色名(我)}${尾}。想好了就 go_play。${悔尾}`;
        }
        return `【围棋】${人 ? '跟欧尼酱下的' : '跟引擎下的'} ${j.size} 路，第 ${j.谱.length} 手，${色名(他)}${j.对手 === '人' ? '（欧尼酱）' : '（引擎）'}走，等他落${尾}。${悔尾}`;
      })()),
    }), 'dsh-go: prompt');
  });

  ctx.inject(['webServer'], (httpCtx) => {
    httpCtx.effect(() => {
      const off = httpCtx.webServer.register({ kind: 'prefix', path: prefix, auth: 'required', handler: serve });
      return () => { if (typeof off === 'function') off(); };
    });
  });

  // 记着最近说话的会话，欧尼酱落子时才叫得动本鱼；
  // 顺手把这边说的话抄一份进内存，喂给侧栏那个小框看（不落盘）
  try {
    ctx.on('session/event', (session, event) => {
      const id = String(session?.header?.id ?? session?.id ?? '');
      if (id) 最近会话 = id;
      try {
        const 型 = event?.type;
        if (!型) return;
        const d = event?.data ?? {};
        if (型 === 'user/message') {
          const 源 = typeof d?.source?.kind === 'string' ? d.source.kind : '';
          // 系统塞的、本鱼自己发的提醒，都不当他说的话
          if (源 && 源 !== 'user' && 源 !== 'qq' && 源 !== 'dsh-go-say') return;
          const 字 = 抠字(d?.message?.content ?? d?.content);
          if (字) 推聊天('i', 字);
          return;
        }
        if (/message/i.test(型) && !/system/i.test(型)) {
          const 字 = 抠字(d?.message?.content ?? d?.content);
          if (字) 推聊天('o', 字);
        }
      } catch {}
    });
  } catch {}

  ctx.on('dispose', () => {
    try { 下棋引擎.停(); } catch {}
    try { 复盘引擎.停(); } catch {}
  });
}
