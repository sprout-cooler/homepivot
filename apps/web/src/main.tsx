import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
// 公共「版本徽章 + 源码/检查更新胶囊」脚本（整份来自 _shared/fn-app-chrome.js，
// 只做副作用引入：它自己读 index.html 里的 #fn-app-chrome-config、注入样式并挂载胶囊）。
import "./external/fn-app-chrome.js";

const root = document.getElementById("root");
if (!root) {
  throw new Error("缺少 #root 容器");
}
createRoot(root).render(<App />);
