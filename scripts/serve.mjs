import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  if (req.url.split("?")[0] !== "/" && req.url !== "/index.html") {
    res.writeHead(404).end();
    return;
  }
  try {
    const html = await readFile("dist/index.html");
    res.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}).end(html);
  } catch {
    res.writeHead(503).end("Run npm run build first.");
  }
}).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port + "/", "pid", process.pid));
