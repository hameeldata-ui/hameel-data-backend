import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { setupVite } from "./vite";
import { registerPaymentWebhooks } from "../webhooks";
import { registerLocalAuthRoutes } from "../localAuthRoutes";
import { sdk } from "./sdk";
import { handleReconciliationHeartbeat, RECONCILIATION_PATH } from "../reconciliationWorker";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ ok: true, service: "hameel-data-backend" });
  });
  const allowedOrigins = new Set(
    [
      "https://hameeldata.com.ng",
      "https://www.hameeldata.com.ng",
      "https://hameel-data-frontend.datahameel.workers.dev",
      "https://hameel-data-frontend.shamsuddeen-hassan.workers.dev",
      "https://datavendor-ddfkgsz7.manus.space",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      ...(process.env.FRONTEND_ORIGIN ?? "").split(",").map(origin => origin.trim()).filter(Boolean),
    ].map(origin => origin.replace(/\/$/, ""))
  );
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin.replace(/\/$/, ""))) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-TRPC-Source");
      res.sendStatus(204);
      return;
    }
    next();
  });
  // Register raw-body payment webhooks before the shared JSON parser so signatures
  // are calculated over exactly the bytes received from the provider.
  registerPaymentWebhooks(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerStorageProxy(app);
  registerLocalAuthRoutes(app);
  registerOAuthRoutes(app);
  app.post(RECONCILIATION_PATH, async (req, res) => {
    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch (error) {
      return res.status(403).json({ error: "cron-only" });
    }
    if (!user.isCron || !user.taskUid) return res.status(403).json({ error: "cron-only" });
    try {
      return res.json(await handleReconciliationHeartbeat({ taskUid: user.taskUid }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Reconciliation heartbeat failed.";
      return res.status(500).json({ error: message, context: { path: RECONCILIATION_PATH, taskUid: user.taskUid }, timestamp: new Date().toISOString() });
    }
  });
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // The production deployment is API-only; the frontend is deployed separately
  // to Cloudflare. Keep Vite for local development, but never try to serve a
  // missing dist/public/index.html from the Render API service.
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    app.use((_req, res) => {
      res.status(404).json({ error: "API route not found." });
    });
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
