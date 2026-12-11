/* 安全桥接：渲染进程通过 window.bugbot 调用主进程能力，不暴露 Node 集成 */
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Map();

contextBridge.exposeInMainWorld('bugbot', {
  platform: process.platform,

  // 一次性调用主进程
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),

  // 单向发送（拖拽高频场景用，不等待返回，避免 IPC 往返掉帧）
  send: (channel, payload) => ipcRenderer.send(channel, payload),

  // 订阅主进程推送，返回取消订阅函数
  on: (channel, callback) => {
    if (typeof callback !== 'function') return () => {};
    const wrapped = (_event, data) => callback(data);
    ipcRenderer.on(channel, wrapped);
    if (!listeners.has(channel)) listeners.set(channel, []);
    listeners.get(channel).push(wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },

  // 获取全局鼠标位置与宠物窗口位置（眼神跟随用）
  cursor: () => ipcRenderer.invoke('pet:cursor'),

  // 打开文件选择框（返回文本内容）
  pickTextFile: () => ipcRenderer.invoke('file:pick-text'),
  pickAttachFile: () => ipcRenderer.invoke('file:pick-attach'),

  // 保存二进制内容到用户选定位置（DupGuard 在主进程处理）
  saveFile: (payload) => ipcRenderer.invoke('file:save', payload),

  // 语音唤醒
  voiceWake: (on) => ipcRenderer.invoke('voice:wake', on),
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceOnce: () => ipcRenderer.send('voice:once'),
  voiceOpenSettings: () => ipcRenderer.invoke('voice:open-settings')
});
