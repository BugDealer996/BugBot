/* BugBot 行为理解层：把「用户此刻在做什么」翻译成更精准的表情。
   设计原则（遵守项目「省资源 / 稳定优先」约定）：
   - 高频动作（鼠标跟随 / 眨眼 / 拖拽 / 连点庆祝）仍走桌宠端原有确定性规则，零成本；
   - 本层只在「关键节点」（应用类别变化 / 收到用户消息 / 活跃↔闲置）唤醒判断；
   - 响应间隔默认 5 秒：关键节点后用零成本规则几秒内给出表情，让用户看得见变化；
   - 模型唤醒间隔默认 30 秒：14B 仍低频唤醒做精修，避免边干活边卡（双阈值，互不干扰）；
   - 同一指纹不重复判断；模型输出必须落在现有表情白名单内，失败/不可用/沙盒时静默退回规则；
   - 只发 pet:emote（桌宠已有 53 表情与渲染），不改外形、不加前端代码、不产生副作用。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE_NAME = 'behavior.json';
const DEFAULT_INTERVAL = 3000;        // 响应间隔：规则兜底几秒内响应（零成本，越快越自然）
const DEFAULT_MODEL_INTERVAL = 30000; // 模型唤醒间隔：保护 14B，低频精修
// 表情停留时长：落在 5～8 秒区间，让变化肉眼看得见；期间桌宠端认真态不抢占。
const HOLD_RULE = 5600;
const HOLD_MODEL = 7000;

function defaultDataDir() {
  return process.env.BUGBOT_DATA_DIR ||
    path.join(os.homedir(), 'Library', 'Application Support', 'BugBot');
}

function behaviorFile(dataDir) {
  return path.join(dataDir || defaultDataDir(), FILE_NAME);
}

/* 与沙盒不同：默认开启（用户要的就是更丰富交互），可用脚本或环境变量关闭。
   BUGBOT_BEHAVIOR=0/false/off 临时关闭；=1/true/on 临时开启。 */
function isEnabled(dataDir) {
  const env = String(process.env.BUGBOT_BEHAVIOR || '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(env)) return true;
  if (['0', 'false', 'no', 'off'].includes(env)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(behaviorFile(dataDir), 'utf8'));
    return raw && typeof raw.enabled === 'boolean' ? raw.enabled : true;
  } catch (_) {
    return true;
  }
}

function setEnabled(dataDir, enabled) {
  const target = behaviorFile(dataDir);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const payload = { enabled: !!enabled, updatedAt: Date.now() };
  fs.writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

/* 允许模型选择的表情：全部来自 bugbot-core.js 已有的 53 状态，
   因此桌宠端无需任何新增素材即可渲染。 */
const ALLOWED = Object.freeze([
  'focused', 'coding', 'writing', 'reading', 'listening', 'working', 'computing',
  'searching', 'thinking', 'streaming', 'waiting', 'blocked', 'finished', 'failed',
  'happy', 'excited', 'laughing', 'proud', 'curious', 'playful', 'shy', 'surprised',
  'suspicious', 'angry', 'confused', 'sad', 'drowsy', 'bored', 'scared', 'celebrate',
  'approving', 'calm', 'humming', 'notifying', 'alerting', 'dictating', 'receiving',
  'sending', 'uploading', 'inspecting', 'idle'
]);

const ALLOWED_SET = new Set(ALLOWED);

/* 应用 → 类别：与桌宠端 front-state 的判断保持一致，规则兜底不会互相打架。 */
const APP_RULES = Object.freeze([
  [/code|vscode|xcode|cursor|sublime|intellij|idea|atom|terminal|终端/i, 'coding', 'focused'],
  [/word|pages|wps|docs|writer|notion|typora|obsidian|文档|写作/i, 'writing', 'writing'],
  [/zoom|meet|teams|facetime|腾讯会议|会议|slack/i, 'meeting', 'listening'],
  [/safari|chrome|firefox|edge|browser|浏览器/i, 'browse', 'focused'],
  [/music|spotify|apple music|音乐|视频|vlc|quicktime|netflix|bilibili/i, 'media', 'humming'],
  [/finder|预览|preview|pdf/i, 'reading', 'reading']
]);

function appProfile(app) {
  const name = String(app || '');
  for (const [re, category, expr] of APP_RULES) {
    if (re.test(name)) return { category, expr, app: name };
  }
  return { category: name ? 'other' : 'none', expr: name ? 'focused' : 'idle', app: name };
}

/* 用户话语的轻量情绪规则：零成本即时反应，覆盖面尽量广（用户要「随时理解行为」）。
   顺序很重要：越具体越靠前，先命中先返回。 */
const WORD_RULES = Object.freeze([
  [/想听|听歌|播放音乐|放首|来首|music|song/i, 'humming'],
  [/我想看|看电影|看剧|看视频|播放|放个|打开视频|movie|watch/i, 'curious'],
  [/终于|搞定|完成|太好了|哈哈|谢谢|牛|厉害|恭喜| Congrat|done|great|thanks/i, 'celebrate'],
  [/急|快点|尽快|马上|来不及|urgent|asap/i, 'alerting'],
  [/帮我|请|麻烦|能不能|可以吗|谢谢|thanks|please/i, 'approving'],
  [/为什么|怎么回事|不懂|什么情况|怎么办|why|how come/i, 'confused'],
  [/你好|嗨|哈喽|在吗|hello|hi\b/i, 'happy'],
  [/烦|崩溃|报错|又坏了|气死|糟糕|bug again|broken/i, 'sad'],
  [/累|困|加班|好晚|熬夜|tired|sleepy/i, 'drowsy'],
  [/写|报告|计划|文档|总结|作业|论文|write|report/i, 'writing'],
  [/代码|bug|编程|调试|终端|coding|code/i, 'coding'],
  [/邮件|发信|email|outlook/i, 'sending'],
  [/搜|查找|搜索|search|google/i, 'searching']
]);

function ruleForMessage(message) {
  const text = String(message || '');
  for (const [re, expr] of WORD_RULES) if (re.test(text)) return expr;
  return null;
}

/* 规则兜底：返回表情名或 null（null 表示交给桌宠原有状态机，不打扰）。 */
function ruleExpression(state) {
  if (!state) return null;
  if (state.idle === true) return 'drowsy';
  const messageExpr = ruleForMessage(state.message);
  if (messageExpr) return messageExpr;
  // 时段差异：深夜还在操作→熬夜表情；清晨→的精神状态。仅在没有更强信号时生效。
  const hour = Number.isFinite(state.hour) ? state.hour : new Date().getHours();
  if (hour >= 23 || hour < 5) return 'drowsy';
  if (hour >= 5 && hour < 8) return 'waking';
  if (state.category) return appProfile(state.app).expr;
  return null;
}

/* 组装给本地模型的极简提示词：要求只回一个表情代号，省 token、省时间。 */
function buildPrompt(state, now) {
  const s = state || {};
  const hour = Number.isFinite(s.hour) ? s.hour : (now ? new Date(now).getHours() : 0);
  const lines = [
    '你是桌面机器人的表情导演。根据下面的人类行为，从候选里选一个最贴切的表情。',
    '只输出一个英文代号，不要解释、不要标点、不要中文。',
    '候选：' + ALLOWED.join(' '),
    '前台应用：' + (s.app || '无'),
    '窗口标题：' + (s.title || '无'),
    '用户刚说：' + (s.message || '无'),
    '时段：' + (hour >= 22 || hour < 6 ? '深夜' : hour >= 6 && hour < 12 ? '早晨' : hour >= 18 ? '傍晚' : '白天'),
    '活跃度：' + (s.idle === true ? '长时间没操作' : '正在操作'),
    '判断线索：写代码久了→focused/confused；深夜还在忙→drowsy/proud；快速切换→curious/surprised；',
    '看视频听歌→humming/calm；用户报喜→celebrate/happy；用户吐槽→sad/playful；用户着急→alerting。',
    '只回候选中的一个词。'
  ];
  return lines.join('\n');
}

/* 从模型输出里提取白名单内的表情代号；优先整段精确匹配，其次词边界匹配。 */
function parseExpression(text) {
  const raw = String(text == null ? '' : text).trim().toLowerCase();
  if (!raw) return null;
  if (ALLOWED_SET.has(raw)) return raw;
  for (const name of ALLOWED) {
    const re = new RegExp('(^|[^a-z])' + name + '([^a-z]|$)', 'i');
    if (re.test(raw)) return name;
  }
  return null;
}

function createBehavior(opts = {}) {
  const dataDir = opts.dataDir || defaultDataDir();
  const callModel = opts.callModel;                 // async (messages) -> string；必须只用本地模型
  const sendToPet = opts.sendToPet || (() => {});   // (payload) => void
  const getTitle = opts.getTitle || (() => Promise.resolve(''));
  const minInterval = Number.isFinite(opts.minInterval) ? opts.minInterval : DEFAULT_INTERVAL;
  const modelInterval = Number.isFinite(opts.modelInterval) ? opts.modelInterval : DEFAULT_MODEL_INTERVAL;
  const nowFn = opts.now || (() => Date.now());
  const sandbox = opts.sandbox || (() => false);
  const isOn = opts.isEnabled || (() => isEnabled(dataDir));

  let state = { app: '', title: '', message: '', idle: false, hour: 0, category: '' };
  let last = { at: 0, modelAt: 0, fingerprint: '' };
  let inflight = false;

  function fingerprintOf(s, keyNode) {
    // 消息内容也进入指纹：同一句话不重复判断，不同话语可触发新的判断（仍受 minInterval 限制）。
    return [keyNode || '', s.category || '', s.idle ? 'idle' : 'active', s.message || ''].join('|');
  }

  /* 主入口：关键节点判定（基于旧状态）→ 合并信号 → 节流 → 模型判断（失败退回规则）→ 发 pet:emote。 */
  async function observe(signal) {
    if (!isOn()) return { ok: false, reason: 'disabled' };
    const sig = signal && typeof signal === 'object' ? signal : {};

    // 关键节点必须在合并新信号之前判定，否则变化会被新值覆盖而丢失。
    const appChanged = typeof sig.app === 'string' && sig.app !== state.app;
    const idleChanged = typeof sig.idle === 'boolean' && sig.idle !== state.idle;
    const keyNode = !!(sig.message || appChanged || idleChanged);
    const prevCategory = state.category;

    if (typeof sig.app === 'string') {
      const profile = appProfile(sig.app);
      state.app = profile.app;
      state.category = profile.category;
      state.ruleExpr = profile.expr;
    }
    if (typeof sig.title === 'string') state.title = sig.title.slice(0, 160);
    if (typeof sig.message === 'string') state.message = sig.message.slice(0, 160);
    if (typeof sig.idle === 'boolean') state.idle = sig.idle;
    state.hour = new Date(nowFn()).getHours();

    const categoryChanged = !!prevCategory && !!state.category && prevCategory !== state.category;
    const fp = fingerprintOf(state, keyNode ? 'key' : '');
    const now = nowFn();
    const enoughGap = now - last.at >= minInterval;         // 响应间隔（几秒，零成本规则）
    const enoughModelGap = now - last.modelAt >= modelInterval; // 模型间隔（30 秒，保护 14B）

    // 非关键节点：只在沙盒关闭时也不打扰，直接返回，交给桌宠原有状态机。
    if (!keyNode && !categoryChanged) return { ok: false, reason: 'not-key-node' };

    // 同一指纹未变化 → 不重复判断。
    if (fp === last.fingerprint && !enoughGap) return { ok: false, reason: 'dedup' };

    // 只有「应用/窗口标题/闲置变化」才唤醒本地模型；对话语义节点只用轻量规则，
    // 避免与 Agent 主任务争抢 14B 引擎（用户强调边干活边用不卡）。
    const modelNode = !sig.message && keyNode;
    // 沙盒 / 模型不可用 / 模型间隔不足 / 正在判断 → 只走规则兜底。
    // 关键：规则几秒就能响应，模型仍 30 秒才唤醒一次，两条节流互不拖累。
    const canModel = modelNode && !sandbox() && typeof callModel === 'function' && enoughModelGap && !inflight;
    let expression = null;
    let source = 'rule';

    if (canModel) {
      inflight = true;
      last.modelAt = now; // 无论成功失败都记账，避免模型忙时紧密重试
      try {
        const prompt = buildPrompt(state, now);
        const reply = await callModel([{ role: 'user', content: prompt }]);
        expression = parseExpression(reply);
        if (expression) source = 'model';
      } catch (_) {
        expression = null; // 静默降级，绝不打扰用户
      } finally {
        inflight = false;
      }
    }

    if (!expression) expression = ruleExpression(state);
    last.at = now;
    last.fingerprint = fp;

    if (!expression) return { ok: false, reason: 'no-expression' };
    sendToPet({ scene: expression, hold: source === 'model' ? HOLD_MODEL : HOLD_RULE });
    return { ok: true, expression, source, app: state.app, category: state.category };
  }

  /* 应用切换时由主进程调用：应用名来自已有的 lsappinfo，标题来自无授权 helper。
     关闭时直接短路，连 helper 进程都不启动，做到真正的零开销。
     沙盒下同样不启动标题 helper——它属于读取「其他软件窗口」的外部触碰；
     仅用应用名走确定性规则（只改变自身表情，不触碰外部），保证沙盒完全隔离。 */
  async function onAppChange(app) {
    if (!isOn()) return { ok: false, reason: 'disabled' };
    let title = '';
    if (!sandbox()) {
      try { title = await getTitle(); } catch (_) { title = ''; }
    }
    return observe({ app, title });
  }

  function reset() {
    state = { app: '', title: '', message: '', idle: false, hour: 0, category: '' };
    last = { at: 0, modelAt: 0, fingerprint: '' };
    inflight = false;
  }

  return {
    observe, onAppChange, reset,
    getState: () => Object.assign({}, state),
    ALLOWED, buildPrompt, parseExpression, ruleExpression, appProfile
  };
}

module.exports = {
  FILE_NAME, DEFAULT_INTERVAL, DEFAULT_MODEL_INTERVAL, HOLD_RULE, HOLD_MODEL,
  defaultDataDir, behaviorFile, isEnabled, setEnabled,
  ALLOWED, appProfile, ruleExpression, buildPrompt, parseExpression, createBehavior
};
