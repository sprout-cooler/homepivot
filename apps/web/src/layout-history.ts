/**
 * 布局撤销 / 重做栈。
 *
 * 采用快照式历史：每次会改动几何数据的手势或命令前记录一份布局快照。
 * 纯数据结构，不依赖 React；LayoutPage 负责在交互边界调用 record，
 * 并把 undo / redo 返回的快照写回布局状态。
 */

export interface LayoutHistory<T> {
  past: T[];
  future: T[];
}

export const DEFAULT_HISTORY_LIMIT = 60;

export function createHistory<T>(): LayoutHistory<T> {
  return { past: [], future: [] };
}

/** 记录一份快照并清空重做栈；超过上限时丢弃最旧的快照。 */
export function recordSnapshot<T>(
  history: LayoutHistory<T>,
  snapshot: T,
  limit = DEFAULT_HISTORY_LIMIT
): LayoutHistory<T> {
  const cap = Math.max(1, Math.floor(limit));
  const past = [...history.past, snapshot];
  return {
    past: past.length > cap ? past.slice(past.length - cap) : past,
    future: []
  };
}

export function canUndo<T>(history: LayoutHistory<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: LayoutHistory<T>): boolean {
  return history.future.length > 0;
}

/** 撤销：把当前状态压入重做栈，返回上一份快照。 */
export function undoSnapshot<T>(
  history: LayoutHistory<T>,
  current: T
): { history: LayoutHistory<T>; snapshot: T } | null {
  if (history.past.length === 0) {
    return null;
  }
  const snapshot = history.past[history.past.length - 1];
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future]
    },
    snapshot
  };
}

/** 重做：把当前状态压回历史栈，返回下一份快照。 */
export function redoSnapshot<T>(
  history: LayoutHistory<T>,
  current: T
): { history: LayoutHistory<T>; snapshot: T } | null {
  if (history.future.length === 0) {
    return null;
  }
  const snapshot = history.future[0];
  return {
    history: {
      past: [...history.past, current],
      future: history.future.slice(1)
    },
    snapshot
  };
}
