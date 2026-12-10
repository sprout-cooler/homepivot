import { describe, expect, it } from "vitest";
import { MIN_ROOM_SIZE, fitRoomRect, moveRoom, resizeRoom } from "../src/room-editor";

const bounds = { width: 1000, height: 700 };
const room = { x: 100, y: 100, width: 200, height: 150 };

describe("房间拖动与缩放几何", () => {
  it("拖动只平移，并夹在画布内", () => {
    expect(moveRoom(room, bounds, 50, -30)).toEqual({ x: 150, y: 70, width: 200, height: 150 });

    const clamped = moveRoom(room, bounds, -500, 1000);
    expect(clamped).toEqual({ x: 0, y: 550, width: 200, height: 150 });
  });

  it("右下角缩放向右下扩大，不超过画布边界", () => {
    const enlarged = resizeRoom(room, "se", bounds, 100, 80);
    expect(enlarged).toEqual({ x: 100, y: 100, width: 300, height: 230 });

    const clamped = resizeRoom(room, "se", bounds, 100000, 100000);
    expect(clamped).toEqual({ x: 100, y: 100, width: 900, height: 600 });
  });

  it("左上角缩放时右下角固定，且不突破最小尺寸", () => {
    const enlarged = resizeRoom(room, "nw", bounds, -200, -100);
    expect(enlarged).toEqual({ x: 0, y: 0, width: 300, height: 250 });

    const shrunk = resizeRoom(room, "nw", bounds, 1000, 1000);
    expect(shrunk.width).toBe(MIN_ROOM_SIZE);
    expect(shrunk.height).toBe(MIN_ROOM_SIZE);
    expect(shrunk.x).toBe(300 - MIN_ROOM_SIZE);
    expect(shrunk.y).toBe(250 - MIN_ROOM_SIZE);
  });

  it("右上与左下角缩放各自固定对角", () => {
    const ne = resizeRoom(room, "ne", bounds, 50, -40);
    expect(ne).toEqual({ x: 100, y: 60, width: 250, height: 190 });
    expect(ne.x + ne.width).toBe(350);

    const sw = resizeRoom(room, "sw", bounds, -40, 50);
    expect(sw).toEqual({ x: 60, y: 100, width: 240, height: 200 });
    expect(sw.y + sw.height).toBe(300);
  });

  it("适配画布会把越界矩形收回并补足最小尺寸", () => {
    const fitted = fitRoomRect({ x: -100, y: 900, width: 20, height: 10 }, bounds);
    expect(fitted.width).toBe(MIN_ROOM_SIZE);
    expect(fitted.height).toBe(MIN_ROOM_SIZE);
    expect(fitted.x).toBe(0);
    expect(fitted.y).toBe(bounds.height - MIN_ROOM_SIZE);
  });
});
