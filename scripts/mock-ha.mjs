import http from "node:http";

const port = Number(process.env.MOCK_HA_PORT ?? 8124);
const states = [
  { entity_id: "light.living", state: "off", attributes: { friendly_name: "客厅灯", area_id: "客厅" }, last_updated: new Date().toISOString() },
  { entity_id: "fan.bedroom", state: "off", attributes: { friendly_name: "卧室风扇", area_id: "卧室" }, last_updated: new Date().toISOString() }
];

http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/api/") {
    res.end(JSON.stringify({ message: "mock Home Assistant" }));
    return;
  }
  if (req.url === "/api/states") {
    res.end(JSON.stringify(states));
    return;
  }
  res.statusCode = 404;
  res.end(JSON.stringify({ error: "not found" }));
}).listen(port, "127.0.0.1", () => {
  console.log(`模拟 HA 已启动：http://127.0.0.1:${port}`);
});
