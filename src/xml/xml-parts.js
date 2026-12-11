/* 可导出部分注册表 —— 唯一的扩展点。
   新增一种 XML 导出：在 PARTS 里加一个 {id, title, desc, collect(data)} 即可，
   序列化器、导出流程、选择界面都会自动适配，无需改动其他文件。 */
(function (global) {
  'use strict';

  // collect(data) 返回该部分的纯数据数组；由序列化器负责转成 XML。
  const PARTS = [
    {
      id: 'profile',
      icon: '◉',
      title: { zh: '基础画像', en: 'Basic profile' },
      desc: { zh: '应用版本、语言、设备系统与使用时间跨度', en: 'App version, language, OS and usage span' },
      collect: function (data) {
        const events = data.events || [];
        const conversations = data.conversations || [];
        const firstTs = events.length ? events[0].ts : (conversations.length ? conversations[0].ts : null);
        return [{
          app: 'BugBot',
          version: '1.0.0',
          language: data.language || 'zh',
          platform: data.platform || 'darwin',
          firstSeen: firstTs ? new Date(firstTs).toISOString() : '',
          exportedAt: new Date().toISOString(),
          totalConversations: conversations.length,
          totalEvents: events.length
        }];
      }
    },
    {
      id: 'conversations',
      icon: '✧',
      title: { zh: '对话记忆', en: 'Conversation memory' },
      desc: { zh: '本地保存的提问与回答，越用越了解你的习惯', en: 'Locally saved Q&A — helps the bot learn your habits' },
      collect: function (data) {
        return (data.conversations || []).map((c) => ({
          at: c.ts ? new Date(c.ts).toISOString() : '',
          source: c.local ? 'local' : 'api',
          question: c.q || '',
          answer: c.a || ''
        }));
      }
    },
    {
      id: 'habits',
      icon: '◈',
      title: { zh: '习惯偏好', en: 'Habits & preferences' },
      desc: { zh: '从对话与事件中归纳的活跃时段、常用主题与功能偏好', en: 'Active hours, frequent topics and feature preferences' },
      collect: function (data) {
        const convs = data.conversations || [];
        const events = data.events || [];
        // 活跃时段分布
        const hours = {};
        convs.concat(events.map((e) => ({ ts: e.ts }))).forEach((x) => {
          if (!x.ts) return;
          const h = new Date(x.ts).getHours();
          hours[h] = (hours[h] || 0) + 1;
        });
        const hourRange = Object.keys(hours).sort((a, b) => Number(a) - Number(b))
          .map((h) => ({ hour: Number(h), count: hours[h] }));
        // 功能使用偏好
        const featureCount = {};
        events.forEach((e) => { if (e.t) featureCount[e.t] = (featureCount[e.t] || 0) + 1; });
        const features = Object.keys(featureCount)
          .sort((a, b) => featureCount[b] - featureCount[a])
          .map((k) => ({ event: k, count: featureCount[k] }));
        // 常用提问关键词（简单词频，排除过短词）
        const freq = {};
        convs.forEach((c) => {
          String(c.q || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .split(/\s+/).forEach((w) => { if (w && w.length > 1) freq[w] = (freq[w] || 0) + 1; });
        });
        const keywords = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 30)
          .map((w) => ({ word: w, count: freq[w] }));
        return [{
          activeHours: hourRange,
          featureUsage: features,
          frequentKeywords: keywords
        }];
      }
    },
    {
      id: 'events',
      icon: '⌁',
      title: { zh: '交互事件', en: 'Interaction events' },
      desc: { zh: '点击、发送、上传、导出等行为的时间线（数字孪生核心素材）', en: 'Timeline of clicks, sends, uploads and exports (core twin data)' },
      collect: function (data) {
        return (data.events || []).map((e) => ({
          at: e.ts ? new Date(e.ts).toISOString() : '',
          type: e.t || '',
          detail: e.d || {}
        }));
      }
    },
    {
      id: 'downloads',
      icon: '⤓',
      title: { zh: '文件记录', en: 'File records' },
      desc: { zh: '下载过的文件与传输行为记录（不含文件内容）', en: 'Downloaded files and transfer activity (no file contents)' },
      collect: function (data) {
        return (data.downloads || []).map((d) => ({
          at: d.ts ? new Date(d.ts).toISOString() : '',
          name: d.name || '',
          size: d.size || 0
        }));
      }
    },
    {
      id: 'settings',
      icon: '⚙',
      title: { zh: '设置快照', en: 'Settings snapshot' },
      desc: { zh: '界面语言与 API 配置状态（绝不导出密钥）', en: 'UI language and API status (keys are NEVER exported)' },
      collect: function (data) {
        const apiCfg = data.api || {};
        return [{
          language: data.language || 'zh',
          apiConfigured: !!(apiCfg.baseUrl && (apiCfg.keyEnc || apiCfg.key)),
          apiBaseUrl: apiCfg.baseUrl || '',
          apiModel: apiCfg.model || ''
          // 注意：apiCfg.key 绝不写入导出
        }];
      }
    }
  ];

  function get(id) { return PARTS.find((p) => p.id === id) || null; }

  function collectSelected(data, ids) {
    return PARTS.filter((p) => ids.indexOf(p.id) !== -1).map((p) => ({
      key: p.id,
      label: p.title[data.language || 'zh'] || p.title.zh,
      items: p.collect(data)
    }));
  }

  const api = { PARTS, get, collectSelected };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugXmlParts = api;
})(typeof window !== 'undefined' ? window : globalThis);
