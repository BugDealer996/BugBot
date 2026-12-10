/* 通用 XML 序列化器：把「部分」数组渲染成结构化的 XML 文档。
   只关心格式，不关心数据采集或界面——高内聚、易扩展。 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function tag(name, value, indent) {
    const pad = '  '.repeat(indent || 0);
    if (value == null) return pad + '<' + name + '/>\n';
    if (Array.isArray(value)) {
      if (value.length === 0) return pad + '<' + name + '/>\n';
      let out = pad + '<' + name + '>\n';
      value.forEach((v) => { out += tag('item', v, (indent || 0) + 1); });
      out += pad + '</' + name + '>\n';
      return out;
    }
    if (typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) return pad + '<' + name + '/>\n';
      let out = pad + '<' + name + '>\n';
      keys.forEach((k) => {
        // 以 @ 开头的键作为属性输出，其余作为子节点
        out += tag(k, value[k], (indent || 0) + 1);
      });
      out += pad + '</' + name + '>\n';
      return out;
    }
    return pad + '<' + name + '>' + esc(value) + '</' + name + '>\n';
  }

  // parts: [{ key, label, items: [...] }]
  function serialize(parts, meta) {
    meta = meta || {};
    let out = '<?xml version="1.0" encoding="UTF-8"?>\n';
    out += '<bugbot-export version="1.0">\n';
    out += tag('meta', {
      app: 'BugBot',
      generatedAt: meta.generatedAt || new Date().toISOString(),
      language: meta.language || 'zh',
      purpose: 'digital-twin-dataset'
    }, 1);
    out += tag('parts', parts.map((p) => ({
      key: p.key,
      label: p.label,
      count: p.items ? p.items.length : 0,
      items: p.items
    })), 1);
    out += '</bugbot-export>\n';
    return out;
  }

  const api = { serialize, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugXmlSerializer = api;
})(typeof window !== 'undefined' ? window : globalThis);
