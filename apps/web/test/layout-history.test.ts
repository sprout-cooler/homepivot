import { describe, expect, it } from "vitest";
import {
  canRedo,
  canUndo,
  createHistory,
  recordSnapshot,
  redoSnapshot,
  undoSnapshot
} from "../src/layout-history";

describe("布局撤销 / 重做栈", () => {
  it("记录快照后可撤销与重做", () => {
    let history = createHistory<string>();
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);
    expect(undoSnapshot(history, "b")).toBeNull();
    expect(redoSnapshot(history, "b")).toBeNull();

    history = recordSnapshot(history, "a");
    expect(canUndo(history)).toBe(true);
    const undone = undoSnapshot(history, "b");
    expect(undone?.snapshot).toBe("a");
    expect(undone?.history.past).toEqual([]);
    expect(undone?.history.future).toEqual(["b"]);

    const redone = redoSnapshot(undone!.history, "a");
    expect(redone?.snapshot).toBe("b");
    expect(redone?.history.past).toEqual(["a"]);
    expect(redone?.history.future).toEqual([]);
  });

  it("新操作会清空重做栈", () => {
    let history = recordSnapshot(createHistory<string>(), "a");
    const undone = undoSnapshot(history, "b");
    expect(undone).not.toBeNull();
    history = recordSnapshot(undone!.history, "c");
    expect(history.future).toEqual([]);
    expect(history.past).toEqual(["c"]);
  });

  it("超过上限时丢弃最旧的快照", () => {
    let history = createHistory<number>();
    for (let value = 0; value < 5; value += 1) {
      history = recordSnapshot(history, value, 3);
    }
    expect(history.past).toEqual([2, 3, 4]);
    const first = undoSnapshot(history, 5);
    expect(first?.snapshot).toBe(4);
    const second = undoSnapshot(first!.history, 4);
    expect(second?.snapshot).toBe(3);
    const third = undoSnapshot(second!.history, 3);
    expect(third?.snapshot).toBe(2);
    expect(undoSnapshot(third!.history, 2)).toBeNull();
  });
});
