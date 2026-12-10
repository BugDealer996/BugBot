/* 事件记录器：只负责「记录发生过什么」，与导出/展示解耦。
   数据可供未来数字孪生构建行为画像使用。 */
(function (global) {
  'use strict';

  const MAX_EVENTS = 2000;

  function createEventLog(data, persist) {
    function record(type, detail) {
      if (!data.events) data.events = [];
      data.events.push({
        t: type,
        d: detail || {},
        ts: Date.now()
      });
      if (data.events.length > MAX_EVENTS) {
        data.events = data.events.slice(-MAX_EVENTS);
      }
      if (typeof persist === 'function') persist();
    }

    function list() { return data.events || []; }
    function clear() { data.events = []; if (typeof persist === 'function') persist(); }

    return { record, list, clear };
  }

  const api = { createEventLog };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugEventLog = api;
})(typeof window !== 'undefined' ? window : globalThis);
