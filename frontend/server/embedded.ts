import {
  IncomingMessage,
  createServer,
  request as httpRequest,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { readRequestBody, RequestBodyError } from "./request-body.js";

type Request = IncomingMessage & { body?: unknown };
type App = {
  getHttpAdapter(): {
    getInstance(): (req: IncomingMessage, res: ServerResponse) => void;
  };
  close(): Promise<void>;
};
type AppOptions = {
  env: NodeJS.ProcessEnv;
  listen: false;
  retainAssistantWork: (work: Promise<unknown>) => void;
};
export type ApplicationModule = {
  createApplication(options: AppOptions): Promise<App>;
};

export function createEmbeddedHandler(options: {
  env?: NodeJS.ProcessEnv;
  loadApplication: () => ApplicationModule;
  retainWork: (work: Promise<unknown>) => void;
}) {
  const env = options.env || process.env;
  const proof = randomBytes(32).toString("hex");
  let application: Promise<App> | undefined;
  // The application is served through a real loopback HTTP server. Hand-rolling
  // an IncomingMessage and invoking the express instance directly breaks Node's
  // ServerResponse finish accounting (ERR_INTERNAL_ASSERTION on Node 24.23 and
  // the process dies mid-request); a loopback socket keeps every HTTP message
  // owned by Node's normal server path on every supported runtime.
  let loopback:
    { server: import("node:http").Server; port: number } | undefined;
  const ensureLoopback = async (app: App) => {
    if (loopback) return loopback;
    const server = createServer(app.getHttpAdapter().getInstance());
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    loopback = { server, port: (server.address() as AddressInfo).port };
    return loopback;
  };
  const handler = async (req: Request, res: ServerResponse) => {
    const fail = (status: number, code: string, message: string) => {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const requestId = randomUUID();
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
        ...(status === 408 || status === 422 ? { Connection: "close" } : {}),
      });
      res.end(JSON.stringify({ code, message, requestId }));
    };
    const domain =
      env.VERCEL_ENV === "preview"
        ? env.VERCEL_URL
        : env.VERCEL_PROJECT_PRODUCTION_URL;
    const origin =
      env.FINAI_PUBLIC_ORIGIN ||
      env.PUBLIC_ORIGIN ||
      (domain ? `https://${domain}` : "");
    if (!env.DATABASE_URL || !origin) {
      return fail(
        503,
        "DEPLOYMENT_NOT_CONFIGURED",
        !env.DATABASE_URL
          ? "The server database is not connected. Configure DATABASE_URL in Vercel and apply the database migrations. An OpenRouter key alone does not configure the workspace."
          : "The server public address is not configured. Set FINAI_PUBLIC_ORIGIN to this deployment's exact HTTPS origin.",
      );
    }
    let publicURL: URL;
    try {
      publicURL = new URL(origin);
      if (
        publicURL.protocol !== "https:" ||
        publicURL.origin !== origin ||
        publicURL.username ||
        publicURL.password
      )
        throw new Error();
    } catch {
      return fail(
        503,
        "DEPLOYMENT_NOT_CONFIGURED",
        "The configured server HTTPS origin is invalid.",
      );
    }
    if (req.headers.host !== publicURL.host)
      return fail(403, "FORBIDDEN", "Untrusted host.");
    const incoming = new URL(req.url || "/", origin);
    const route = incoming.searchParams.get("route") || "";
    if (
      !/^(api\/v1(?:\/[a-zA-Z0-9-]+)*|auth\/(login(?:\/mfa)?|logout|session|google(?:\/challenge)?|mfa\/(?:enroll|enable|disable|status)))$/.test(
        route,
      )
    )
      return fail(404, "NOT_FOUND", "API route not found.");
    incoming.searchParams.delete("route");
    const invoiceUpload =
      /^api\/v1\/payables\/invoices\/[a-f0-9-]{36}\/documents$/.test(route) &&
      req.method === "POST";
    const upload =
      invoiceUpload ||
      (route === "api/v1/receivables/imports/preview" && req.method === "POST");
    const maxBytes = upload ? 1024 * 1024 : 16384;
    if (
      req.headers["content-encoding"] ||
      (upload &&
        req.headers["content-type"] !==
          (invoiceUpload ? "application/pdf" : "application/octet-stream"))
    )
      return fail(400, "BAD_REQUEST", "Uncompressed request bytes required.");
    let body: Buffer;
    try {
      body = await readRequestBody(req, maxBytes, upload);
    } catch (error) {
      if (error instanceof RequestBodyError)
        return fail(error.status, error.code, error.message);
      return fail(400, "BAD_REQUEST", "Invalid request body.");
    }
    try {
      if (!application) {
        application = options.loadApplication().createApplication({
          listen: false,
          env: {
            ...env,
            NODE_ENV: env.NODE_ENV === "test" ? "test" : "production",
            CHECKLIST_IDENTITY: "session",
            PUBLIC_ORIGIN: origin,
            API_TRUSTED_HOST: publicURL.host,
            API_PROXY_TOKEN: proof,
          },
          retainAssistantWork: options.retainWork,
        });
        void application.catch(() => {
          application = undefined;
        });
      }
      const app = await application;
      const target = await ensureLoopback(app);
      const headers: Record<string, string> = {
        host: publicURL.host,
        "x-finai-proxy-token": proof,
        "x-finai-public-host": publicURL.host,
        "x-forwarded-proto": "https",
        "x-finai-client-ip": String(
          req.headers["x-vercel-forwarded-for"] || "unknown",
        )
          .split(",")[0]
          .slice(0, 100),
        "content-length": String(body.length),
      };
      for (const name of [
        "content-type",
        "cookie",
        "origin",
        "x-csrf-token",
        "if-match",
      ]) {
        const value = req.headers[name];
        if (typeof value === "string") headers[name] = value;
      }
      await new Promise<void>((resolve, reject) => {
        const upstream = httpRequest(
          {
            host: "127.0.0.1",
            port: target.port,
            method: req.method,
            path: "/" + route + (incoming.search ? incoming.search : ""),
            headers,
          },
          (up) => {
            const outbound: Record<string, string | string[]> = {};
            for (const [name, value] of Object.entries(up.headers)) {
              if (
                value === undefined ||
                name === "transfer-encoding" ||
                name === "connection"
              )
                continue;
              outbound[name] = value;
            }
            res.writeHead(up.statusCode || 502, outbound);
            up.pipe(res);
            up.on("end", resolve);
            up.on("error", reject);
          },
        );
        upstream.on("error", reject);
        upstream.end(body);
        res.on("close", () => upstream.destroy());
      });
    } catch {
      fail(
        503,
        "UNAVAILABLE",
        "The backend could not start or complete this request. Check database connectivity, applied migrations and the packaged server build.",
      );
    }
  };
  return {
    handler,
    close: async () => {
      if (loopback) {
        await new Promise<void>((resolve) =>
          loopback!.server.close(() => resolve()),
        );
        loopback = undefined;
      }
      if (application) await (await application).close();
    },
  };
}
