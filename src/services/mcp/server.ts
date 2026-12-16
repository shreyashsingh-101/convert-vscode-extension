import { randomUUID } from "node:crypto";
import { profiles } from "../../auth/profiles";
import { guidance, memoryTools, Memory } from "../memory";
import { Coordinator } from "./coordinator";
import * as http from "http";
import * as vscode from "vscode";
import { getMcpTools, executeMcpTool } from "./tools";
import { SessionStore } from "../session/sessionStore";
import { getConvertApiDocsResource } from "./convertApiDocs";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcErrorShape {
  code: number;
  message: string;
}

const MCP_SERVER_NAME = "ABTest Extension";
const MCP_OUTPUT_NAME = `${MCP_SERVER_NAME} MCP`;

export class EmbeddedMcpServer {
  private readonly windowId = randomUUID();
  private coordinator?: Coordinator;
  private restartPending?: Promise<void>;
  private port = vscode.workspace.getConfiguration("convert").get<number>("mcpPort", 8765);
  private readonly output = vscode.window.createOutputChannel(MCP_OUTPUT_NAME);

  constructor(
    private readonly sessionStore: SessionStore,
    private readonly context: vscode.ExtensionContext,
  ) {}

  async start() {
    if (this.coordinator) { return; }
    const port = this.port;
    const coordinator = new Coordinator(this.context.globalStorageUri.fsPath, port,
      (req, res) => { void this.handleRequest(req, res); },
      () => ({ workspace: vscode.workspace.name, ...this.sessionStore.getSelection() }),
      async (tool,args) => {
        if (memoryTools.some(item=>item.name===tool)) {
          return profiles.run(async () => {
            const memory = new Memory(this.context.globalStorageUri.fsPath, this.sessionStore.getSelection(),
              await profiles.sensitiveValues());
            return memory.call(tool,args);
          });
        }
        if (tool === "list_profiles") { return {profiles:await profiles.list()}; }
        return executeMcpTool(tool,args);
      }, error => {
        const state = this.sessionStore.getMcpState();
        if (state.running === !error && state.lastError === (error ?? "")) { return; }
        this.log(error || "Shared MCP available on " + port);
        void this.sessionStore.updateMcpState({
          running: !error, port, endpoint: "http://localhost:" + port + "/mcp",
          healthUrl: "http://localhost:" + port + "/health",
          configText: this.buildConfigText(port), enabled: true,
          lastError: error ?? "", lastCheckError: error ?? "",
          healthStatus: error ? "offline" : "checking",
        });
        if (!error) { void this.checkHealth(); }
      }, this.windowId);
    this.coordinator = coordinator;
    try {
      await coordinator.start();
    } catch (error) {
      this.coordinator = undefined;
      await coordinator.stop();
      throw error;
    }
  }

  async stop() {
    const coordinator = this.coordinator;
    this.coordinator = undefined;
    await coordinator?.stop();
    await this.sessionStore.updateMcpState({running: false, healthStatus: "offline"});
  }

  restart() {
    this.restartPending ??= this.stop().then(() => this.start()).finally(() => {
      this.restartPending = undefined;
    });
    return this.restartPending;
  }

  dispose() {
    void this.stop();
    this.output.dispose();
  }

  getConfigText() {
    const state = this.sessionStore.getMcpState();
    return state.configText || this.buildConfigText(this.port);
  }

  async checkHealth() {
    const port = this.port;

    if (!this.sessionStore.getMcpState().running) {
      await this.sessionStore.updateMcpState({
        running: false,
        healthStatus: "offline",
        transportOk: false,
        toolsOk: false,
        sessionToolOk: false,
        lastCheckError: "MCP server is not listening.",
        lastCheckedAt: Date.now(),
      });
      return this.sessionStore.getMcpState();
    }

    const coordinator = this.coordinator;
    const endpoint = `http://localhost:${port}/mcp`;
    const healthUrl = `http://localhost:${port}/health`;

    await this.sessionStore.updateMcpState({
      healthStatus: "checking",
      lastCheckError: "",
      endpoint,
      healthUrl,
    });

    try {
      const healthResponse = await fetch(healthUrl, { signal: AbortSignal.timeout(5000) });
      if (!healthResponse.ok) {
        throw new Error(`Health endpoint returned ${healthResponse.status}.`);
      }

      const toolsResponse = await fetch(endpoint, {
        signal: AbortSignal.timeout(5000),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "tools",
          method: "tools/list",
        }),
      });

      if (!toolsResponse.ok) {
        throw new Error(`tools/list returned ${toolsResponse.status}.`);
      }

      const toolsPayload = (await toolsResponse.json()) as {
        result?: { tools?: unknown[] };
      };

      const sessionToolResponse = await fetch(endpoint, {
        signal: AbortSignal.timeout(5000),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "session",
          method: "tools/call",
          params: {
            name: "get_active_session",
            arguments: { windowId: this.coordinator?.id },
          },
        }),
      });

      if (!sessionToolResponse.ok) {
        throw new Error(`get_active_session returned ${sessionToolResponse.status}.`);
      }

      const check = await sessionToolResponse.json() as { error?: {message:string} };
      if (check.error) { throw Error(check.error.message); }

      if (this.coordinator !== coordinator) { return this.sessionStore.getMcpState(); }
      await this.sessionStore.updateMcpState({
        running: true,
        healthStatus: "healthy",
        transportOk: true,
        toolsOk: Array.isArray(toolsPayload.result?.tools),
        sessionToolOk: true,
        lastCheckError: "",
        lastCheckedAt: Date.now(),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(`Health check failed: ${message}`);
      if (this.coordinator !== coordinator) { return this.sessionStore.getMcpState(); }
      await this.sessionStore.updateMcpState({
        running: true,
        healthStatus: "degraded",
        transportOk: false,
        toolsOk: false,
        sessionToolOk: false,
        lastCheckError: message,
        lastCheckedAt: Date.now(),
      });
    }

    return this.sessionStore.getMcpState();
  }

  showLogs() {
    this.output.show(true);
  }

  private buildConfigText(port: number) {
    const endpoint = `http://localhost:${port}/mcp`;
    return JSON.stringify(
      {
        mcpServers: {
          [MCP_SERVER_NAME]: {
            url: endpoint,
          },
        },
      },
      null,
      2,
    );
  }

  private async handleRequest(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ) {
    if (!this.isLocalRequest(request) || request.headers.origin || !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(request.headers.host ?? "")) {
      this.writeJson(response, 403, {
        error: "Local connections only",
      });
      return;
    }

    const requestUrl = request.url || "/";

    if (request.method === "GET" && requestUrl === "/health") {
      this.writeJson(response, 200, {
        ok: true,
        owner: this.coordinator?.id,
        proof: this.coordinator?.proof(String(request.headers["x-convert-check"])),
        running: true,
        port: this.port,
      });
      return;
    }

    if (request.method === "GET" && requestUrl === "/config") {
      this.writeJson(response, 200, {
        endpoint: `http://localhost:${this.port}/mcp`,
        config: this.getConfigText(),
      });
      return;
    }

    if (request.method === "GET" && requestUrl === "/mcp") {
      this.writeJson(response, 405, {
        error: "SSE stream is not offered on this endpoint. Use HTTP POST for MCP requests.",
      });
      return;
    }

    if (request.method === "DELETE" && requestUrl === "/mcp") {
      this.writeJson(response, 405, {
        error: "Session termination is not supported by this server.",
      });
      return;
    }

    if (request.method !== "POST" || requestUrl !== "/mcp") {
      this.writeJson(response, 404, {
        error: "Not found",
      });
      return;
    }

    let rawBody;
    try {
      rawBody = await this.readBody(request);
    } catch {
      if (!response.destroyed) { this.writeJson(response, 400, { error: "Incomplete MCP request" }); }
      return;
    }
    if (rawBody === undefined) {
      this.writeJson(response, 413, { error: "MCP request exceeds 8 MiB" });
      return;
    }
    let payload: JsonRpcRequest = {};

    try {
      payload = rawBody ? (JSON.parse(rawBody) as JsonRpcRequest) : {};
    } catch {
      this.log("Could not parse MCP request.");
      this.writeJson(response, 200, this.createRpcError(null, -32700, "Parse error"));
      return;
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.method !== "string") {
      this.writeJson(response, 200, this.createRpcError(null, -32600, "Invalid Request"));
      return;
    }
    try {
      const result = await this.handleRpc(payload);
      this.writeJson(response, 200, result);
    } catch (error: unknown) {
      const rpcError = this.normalizeRpcError(error);
      this.log(`MCP request failed (${rpcError.code}).`);
      this.writeJson(response, 200, this.createRpcError(payload.id ?? null, rpcError.code, rpcError.message));
    }
  }

  private async handleRpc(payload: JsonRpcRequest) {
    const method = payload.method || "";

    switch (method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            protocolVersion: "2024-11-05",
            instructions: guidance + " Use list_sessions and specify windowId when multiple windows are open.",
            capabilities: {
              tools: {},
              resources: {},
            },
            serverInfo: {
              name: MCP_SERVER_NAME,
              version: this.context.extension.packageJSON.version,
            },
          },
        };

      case "notifications/initialized":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {},
        };

      case "ping":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            ok: true,
          },
        };

      case "tools/list":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            tools: [{name: "list_sessions", description: "List active Convert windows and their windowIds.", inputSchema: {type: "object", properties: {}}}, ...[...getMcpTools(), ...memoryTools, {name:"list_profiles",description:"List named connections without keys.",inputSchema:{type:"object",properties:{}}}].map(tool => ({...tool, inputSchema: {...tool.inputSchema, properties: {...(tool.inputSchema.properties as object), windowId: {type: "string", description: "Required when multiple windows exist. Use list_sessions."}}}}))],
          },
        };

      case "prompts/list":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            prompts: [],
          },
        };

      case "resources/list":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            resources: [
              {uri:"convert://memory/guide", name:"Memory use", mimeType:"text/plain"},
              {
                uri: "convert://docs/api-v2",
                name: "Convert API v2 quick reference",
                description: "Built-in quick reference for the Convert API endpoints used by the extension.",
                mimeType: "text/markdown",
              },
            ],
          },
        };

      case "resources/templates/list":
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            resourceTemplates: [],
          },
        };

      case "resources/read": {
        const uri = typeof payload.params?.uri === "string" ? payload.params.uri : "";
        if (uri === "convert://memory/guide") { return {jsonrpc:"2.0", id:payload.id ?? null, result:{contents:[{uri,mimeType:"text/plain",text:guidance}]}}; }
        if (uri !== "convert://docs/api-v2") {
          return {
            jsonrpc: "2.0",
            id: payload.id ?? null,
            error: {
              code: -32602,
              message: `Unknown resource: ${uri || "<empty>"}`,
            },
          };
        }

        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            contents: [
              {
                uri,
                mimeType: "text/markdown",
                text: getConvertApiDocsResource(),
              },
            ],
          },
        };
      }

      case "tools/call": {
        const toolName = typeof payload.params?.name === "string" ? payload.params.name : "";
        if (!toolName) {
          return this.createRpcError(payload.id ?? null, -32602, "Missing tool name.");
        }

        const args =
          payload.params && typeof payload.params.arguments === "object" && payload.params.arguments !== null
            ? (payload.params.arguments as Record<string, unknown>)
            : {};

        let toolResult: unknown;
        try {
          toolResult = await this.coordinator?.route(toolName, args);
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.startsWith("Unknown MCP tool:")) {
            return this.createRpcError(payload.id ?? null, -32601, message);
          }

          throw error;
        }

        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(toolResult ?? {}, null, 2),
              },
            ],
            structuredContent: toolResult ?? {},
          },
        };
      }

      default:
        return {
          jsonrpc: "2.0",
          id: payload.id ?? null,
          error: {
            code: -32601,
            message: `Method not found: ${method}`,
          },
        };
    }
  }

  private async readBody(request: http.IncomingMessage) {
    const chunks: Buffer[] = [];

    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 8388608) { return undefined; }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    return Buffer.concat(chunks).toString("utf-8");
  }

  private writeJson(
    response: http.ServerResponse,
    statusCode: number,
    body: Record<string, unknown>,
  ) {
    response.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(body));
  }

  private log(message: string) {
    const line = `[${new Date().toLocaleTimeString()}] ${message}`;
    this.output.appendLine(line);
  }

  private createRpcError(
    id: string | number | null,
    code: number,
    message: string,
  ) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code,
        message,
      },
    };
  }

  private normalizeRpcError(error: unknown): JsonRpcErrorShape {
    if (
      error
      && typeof error === "object"
      && "code" in error
      && "message" in error
      && typeof (error as { code?: unknown }).code === "number"
      && typeof (error as { message?: unknown }).message === "string"
    ) {
      return error as JsonRpcErrorShape;
    }

    const message = error instanceof Error ? error.message : String(error);
    return {
      code: -32603,
      message,
    };
  }

  private isLocalRequest(request: http.IncomingMessage) {
    const remoteAddress = request.socket.remoteAddress || "";
    return (
      remoteAddress === "::1"
      || remoteAddress.startsWith("127.")
      || remoteAddress.startsWith("::ffff:127.")
    );
  }
}
