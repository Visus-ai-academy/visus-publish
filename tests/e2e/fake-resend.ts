import { createServer, type Server } from "node:http";

/** Resend simulado: guarda os e-mails recebidos e devolve um id. GET /__sent lista o que chegou. */
export const FAKE_RESEND_PORT = 54396;
export const FAKE_RESEND_KEY = "re_e2e_chave_falsa_1234567890";
const sent: unknown[] = [];

export function startFakeResend(): Promise<Server> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.url === "/__sent") return json(200, sent);
      if (req.headers.authorization !== `Bearer ${FAKE_RESEND_KEY}`) return json(401, { name: "validation_error", message: "API key is invalid" });
      if (req.method === "POST" && req.url === "/emails") {
        sent.push(JSON.parse(raw));
        return json(200, { id: `em_${sent.length}` });
      }
      json(404, { message: "not found" });
    });
  });
  return new Promise((resolve) => server.listen(FAKE_RESEND_PORT, "127.0.0.1", () => resolve(server)));
}
