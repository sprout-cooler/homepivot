/**
 * 类型声明占位。
 *
 * fn-app-chrome.js 是_shared 分发的公共脚本，整份复制、无类型定义、也没有导出。
 * 这里只声明「这个模块存在」，让 `import "./external/fn-app-chrome.js"` 能通过 TS 解析
 * （项目未开 allowJs，纯 JS 模块默认解析不到）。
 */
export {};
