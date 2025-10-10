//import { Hono } from "hono";
//mport { getRuntimeEnv } from "./env";

//const app = new Hono();

//app.get("/api/", (c)
import { Hono } from "hono";
import { getRuntimeEnv, Env } from "./env";
import { reviewUpload } from './review/upload';
const app = new Hono<{ Bindings: Env }>();

// Health check
app.get("/api", (c) => c.json({ env: "ok", name: "PML worker active" }));

app.route('/api/review/upload', reviewUpload);

app.all("/api/:model/:action", async (c) => {
  const { model, action } = c.req.param();
  const env = getRuntimeEnv(c.env);
  const id = env.PML_RUNTIME.idFromName(model);
  const stub = env.PML_RUNTIME.get(id);

  // Build the target RequestInit
  const method = c.req.method;
  const headers: Record<string, string> = {};
  let body: string | undefined;

  if (method === "POST") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(await c.req.json());
  }

  // ✅ Create a real Request (Cloudflare-compatible)
  const reqUrl = `https://pml.internal/api/${model}/${action}`;
  console.log("Forwarding request to DO:", reqUrl, method, body);
  const request = new globalThis.Request(reqUrl, { method, headers, body });

  // ✅ Force correct type by asserting Request
  const res = await (stub as DurableObjectStub).fetch(request as Request);

  const json = await res.json() as Record<string, unknown>;
  console.log("Response from DO:", json);
  return c.json(json) ;
});

app.get("/", (c) => c.json({ env: "ok", name: "PML worker active" }));

export default app;
export { PMLRuntimeDO } from "./pml-runtime"


/*
app.get("/api/tick", async (c) => {
  const env = getRuntimeEnv(c.env);
  const id = env.PML_RUNTIME.idFromName("pml");
  const stub = env.PML_RUNTIME.get(id);
  const res = await stub.fetch("https://pml/tick");
  const data = await res.json() as Record<string, unknown>;
  return c.json(data);
});

app.post("/api/input", async (c) => {
  const env = getRuntimeEnv(c.env);
  const body = await c.req.json();
  const id = env.PML_RUNTIME.idFromName("pml");
  const stub = env.PML_RUNTIME.get(id);
  const res = await stub.fetch("https://pml/input", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await res.json() as Record<string, unknown>;
  return c.json(data);
});

app.get("/api/state", async (c) => {
  const env = getRuntimeEnv(c.env);
  const id = env.PML_RUNTIME.idFromName("pml");
  const stub = env.PML_RUNTIME.get(id);
  const res = await stub.fetch("https://pml/state");
  const data = await res.json() as Record<string, unknown>;
  return c.json(data);
});


export default app;
// export Durable Object class for binding
export { PMLRuntimeDO } from "./pml-runtime"*/