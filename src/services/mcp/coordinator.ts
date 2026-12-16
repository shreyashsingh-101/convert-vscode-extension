import * as http from "node:http";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { randomUUID, createHmac } from "node:crypto";

type Args = Record<string, unknown>;
type Peer = { id: string; port: number; key: string; pid: number };
const sign = (key: string, data: string) => createHmac("sha256", key).update(data).digest("hex");

function bind(server: http.Server, port: number) {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

// The public endpoint is elected by the OS bind. Private per-window ports
// accept only signed, single-use requests from this user's registry.
export class Coordinator {
  private key = randomUUID();
  private dir: string;
  private file: string;
  private internal?: http.Server;
  private owner?: http.Server;
  private timer?: NodeJS.Timeout;
  private electing?: Promise<void>;
  private seen = new Map<string, number>();
  private stopped = false;
  constructor(root: string, readonly port: number,
    private serve: http.RequestListener,
    private describe: () => Args,
    private execute: (tool: string, args: Args) => Promise<unknown>,
    private status: (error?: string) => void,
    readonly id = randomUUID()) {
    this.dir = join(root, "windows-" + port);
    this.file = join(this.dir, this.id + ".json");
  }

  async start() {
    this.stopped = false;
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    this.internal = http.createServer(async (req, res) => {
      try {
        const stamp = Number(req.headers["x-time"]);
        const nonce = String(req.headers["x-request"]);
        if (req.method !== "POST" || !Number.isFinite(stamp) || Math.abs(Date.now() - stamp) > 30000) {
          res.writeHead(403).end(); return;
        }
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 8388608) { res.writeHead(413).end(); return; }
        }
        const signature = sign(this.key, nonce + stamp + body);
        if (req.headers["x-mac"] !== signature || this.seen.has(nonce)) {
          res.writeHead(403).end(); return;
        }
        this.seen.set(nonce, stamp);
        for (const [id, time] of this.seen) {
          if (Date.now() - time > 30000) { this.seen.delete(id); }
        }
        const { tool, args } = JSON.parse(body);
        let result;
        try {
          result = { value: tool ? await this.execute(tool, args) : this.info() };
        } catch (err) { result = { error: String(err) }; }
        const reply = JSON.stringify(result);
        res.setHeader("x-mac", sign(this.key, nonce + reply));
        res.end(reply);
      } catch { res.writeHead(400).end(); }
    });
    await bind(this.internal, 0);
    const address = this.internal.address();
    if (!address || typeof address === "string") { throw Error("Missing local address"); }
    const peer: Peer = { id: this.id, pid: process.pid, key: this.key, port: address.port };
    await fs.writeFile(this.file + ".tmp", JSON.stringify(peer), { mode: 0o600 });
    await fs.rename(this.file + ".tmp", this.file);
    await this.elect();
    if (!this.stopped) {
      this.timer = setInterval(() => { void this.elect(); }, 2000);
    }
  }

  private info() { return { ...this.describe(), windowId: this.id, owner: !!this.owner?.listening }; }

  proof(nonce: string) { return sign(this.key, "owner:" + nonce); }

  private async peers(): Promise<Peer[]> {
    const peers: Peer[] = [];
    for (const file of await fs.readdir(this.dir)) {
      if (!file.endsWith(".json")) { continue; }
      const path = join(this.dir, file);
      try {
        const peer: Peer = JSON.parse(await fs.readFile(path, "utf8"));
        if (peer.id + ".json" !== file || !Number.isInteger(peer.pid)) { continue; }
        try { process.kill(peer.pid, 0); } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ESRCH") {
            await fs.unlink(path); continue;
          }
        }
        peers.push(peer);
      } catch { /* peer left during enumeration */ }
    }
    return peers;
  }

  private elect() {
    return this.electing ??= this.tryBind().finally(() => { this.electing = undefined; });
  }

  private async tryBind() {
    if (this.owner?.listening || this.stopped) { return; }
    const server = http.createServer(this.serve);
    try {
      await bind(server, this.port);
      if (this.stopped) { server.close(); return; }
      this.owner = server;
      this.status();
    } catch (err) {
      try {
        if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") { throw err; }
        const nonce = randomUUID();
        const response = await fetch("http://127.0.0.1:" + this.port + "/health", {
          headers: { "x-convert-check": nonce }, signal: AbortSignal.timeout(1300), redirect: "error",
        });
        const { owner, proof } = await response.json() as Args;
        const peer = (await this.peers()).find(p => p.id === owner);
        if (!peer || proof !== sign(peer.key, "owner:" + nonce)) { throw Error("Foreign owner"); }
        if (!this.stopped) { this.status(); }
      } catch {
        if (!this.stopped) { this.status("Cannot verify Convert on port " + this.port + ". Check for another app or change convert.mcpPort."); }
      }
    }
  }

  private async request(peer: Peer, tool?: string, args?: Args) {
    if (peer.id === this.id) { return tool ? this.execute(tool, args ?? {}) : this.info(); }
    const body = JSON.stringify({ tool, args });
    const nonce = randomUUID(), stamp = String(Date.now());
    const response = await fetch("http://127.0.0.1:" + peer.port, {
      method: "POST", redirect: "error", body, signal: AbortSignal.timeout(tool ? 180000 : 2000),
      headers: { "x-request": nonce, "x-time": stamp, "x-mac": sign(peer.key, nonce + stamp + body) },
    });
    const reply = await response.text();
    if (response.headers.get("x-mac") !== sign(peer.key, nonce + reply)) { throw Error("Invalid window response"); }
    const result = JSON.parse(reply);
    if (result.error) { throw Error(result.error); }
    return result.value;
  }

  async route(tool: string, args: Args) {
    const peers = await this.peers();
    if (tool === "list_sessions") {
      const sessions = await Promise.all(peers.map(peer => this.request(peer).catch(() => null)));
      return { sessions: sessions.filter(Boolean) };
    }
    const { windowId, ...rest } = args;
    const peer = windowId ? peers.find(p => p.id === windowId) : peers.length === 1 ? peers[0] : undefined;
    if (!peer) { throw Error("Select an available windowId using list_sessions before calling " + tool); }
    return this.request(peer, tool, rest);
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.electing;
    for (const server of [this.internal, this.owner]) {
      if (server?.listening) {
        server.close();
        server.closeIdleConnections();
      }
    }
    this.owner = this.internal = undefined;
    await fs.rm(this.file, { force: true });
  }
}
