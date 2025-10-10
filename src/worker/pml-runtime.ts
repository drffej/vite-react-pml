// workers/pml-runtime-do.ts
import type { DurableObjectState } from "@cloudflare/workers-types";
import { PMLRuntime, Artifact } from "../shared/pml-engine";
/*
This DO exposes:
POST /api/:model/load — initialize model, register roles
POST /api/:model/input — inject input artifact (body: { channel, artifact }) and settle()
POST /api/:model/tick — perform one tick() (async) and save
GET /api/:model/state — return serialized state
POST /api/:model/callback — endpoint that offload worker will call with job results (re-injects artifact and persists)
*/

type SerializedRuntime = {
  channels: Record<string, any[]>;
  log: string[];
  name: string;
};

export type Job = {
  model: string,
  callbackUrl: string;
  targetChannel: string,
  artifact: Artifact,
};

export class PMLRuntimeDO {
  state: DurableObjectState;
  env: any;
  models = new Map<string, PMLRuntime>();

  constructor(state: DurableObjectState, env: any) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [, api, modelName, action] = url.pathname.split("/"); // /api/:model/:action
    if (api !== "api") return new Response("Invalid route", { status: 404 });
    if (!modelName) return new Response("Missing model name", { status: 400 });

    // use blockConcurrencyWhile to prevent race on load
    await this.state.blockConcurrencyWhile(async () => {
      await this.loadModel(modelName);
    });

    switch (action) {
      case "load": {
        // Ensure model exists and register roles (reviewer role uses offload)
        if (!this.models.has(modelName)) {
          this.models.set(modelName, new PMLRuntime(modelName));
        }
        // register application roles (idempotent)
        this.registerRoles(modelName);
        await this.saveModel(modelName);
        return Response.json({ ok: true, msg: `Model ${modelName} loaded` });
      }

      case "input": {
        const body = await request.json().catch(() => null);
        const input = body as { channel: string; artifact: any } | null;
        if (!input || !input.channel || !input.artifact) {
          return Response.json({ error: "Missing channel or artifact" }, { status: 400 });
        }
        
        const runtime = this.models.get(modelName)!;
        runtime.injectInput(input.channel, input.artifact as Artifact);
        // run until settled (non-blocking offloads will re-inject via callback later)
        const steps = await runtime.settle(this.env);
        await this.saveModel(modelName);
        return Response.json({ ok: true, steps, state: runtime.getState() });
      }

      case "tick": {
        const runtime = this.models.get(modelName)!;
        const changed = await runtime.tick(this.env);
        await this.saveModel(modelName);
        return Response.json({ ok: true, changed, state: runtime.getState() });
      }

      case "state": {
        const runtime = this.models.get(modelName)!;
        return Response.json(runtime.getState());
      }

      case "callback": {
        // Offload worker posts result here: { modelName, targetChannel, artifact }
        const body = await request.json().catch(() => null);

        const input = body as { targetChannel: string; artifact: any } | null;
        if (!input || !input.targetChannel || !input.artifact) {
          return Response.json({ error: "Missing channel or artifact" }, { status: 400 });
        }
        if (!input || !input.targetChannel || !input.artifact) {
          return Response.json({ error: "Missing targetChannel or artifact" }, { status: 400 });
        }
        const runtime = this.models.get(modelName)!;
        runtime.injectInput(input.targetChannel, input.artifact as Artifact);
        const steps = await runtime.settle(this.env);
        await this.saveModel(modelName);
        return Response.json({ ok: true, steps, state: runtime.getState() });
      }

      default:
        return new Response(`action:${action} Not found`, { status: 404 });
    }
  }

  private async loadModel(name: string) {
    if (this.models.has(name)) return;
    const saved = await this.state.storage.get<SerializedRuntime>(`model:${name}`);
    const runtime = new PMLRuntime(name);
    if (saved) {
      runtime.restore({ name: saved.name || name, channels: saved.channels || {}, log: saved.log || [] });
    }
    this.models.set(name, runtime);
    // register roles when loading
    this.registerRoles(name);
  }

  private async saveModel(name: string) {
    const runtime = this.models.get(name);
    if (!runtime) return;
    await this.state.storage.put(`model:${name}`, {
      name: runtime.name,
      channels: Object.fromEntries(runtime.channels),
      log: runtime.log.slice(-200),
    });
  }

  // Register your app roles here. The Reviewer role offloads long-running review to external worker.
  private registerRoles(modelName: string) {
    const runtime = this.models.get(modelName)!;
    if (!runtime) return;

    // Submitter role (example) - could be driven by external input instead
    runtime.registerRole("Submit", async (artifact) => {
      // Immediately forward to Review channel as a draft artifact
      runtime.injectInput("Review", { type: "draft", payload: artifact.payload });
      runtime.log.push("Submitter forwarded draft to Review");
    });

    // Reviewer role - OFFLOAD pattern
    runtime.registerRole("Review", async (artifact, rt, env) => {
      if (artifact.type !== "draft") return;
      rt.log.push("Reviewer: offloading review job");

      // Build job payload for the offload worker/service
      const job = {
        model: modelName,
        callbackUrl: `${env.WORKER_BASE_URL}/api/${modelName}/callback`, // environment must define WORKER_BASE_URL
        targetChannel: "Result",
        artifact: { type: "review", payload: { sourceDraft: artifact.payload } },
        // any other job details for external API
      };

      // POST to offload worker (must be quick). The worker will call the external API and POST back to callbackUrl.
      try {
        // env.REVIEW_OFFLOAD_URL or env.WORKER_BASE_URL must point to an endpoint that accepts this payload
        const res = await fetch(env.REVIEW_OFFLOAD_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(job),
        });
        if (!res.ok) {
          rt.log.push(`Reviewer offload request failed: ${res.status}`);
          // optionally fallback to local quick decision
          rt.injectInput("Result", { type: "review", payload: { decision: "error_offload" } });
        } else {
          rt.log.push("Reviewer offload requested successfully");
        }
      } catch (err) {
        rt.log.push(`Reviewer offload error: ${String(err)}`);
        rt.injectInput("Result", { type: "review", payload: { decision: "error" } });
      }
    });

    // System role receives review results
    runtime.registerRole("Result", async (artifact, rt) => {
      if (artifact.type === "review") {
        // store or log final decision
        rt.log.push(`System recorded review result: ${JSON.stringify(artifact.payload)}`);
      }
    });
  }
}

/*
import type { DurableObjectState } from "@cloudflare/workers-types";



import { PMLRuntime } from "../shared/pml-engine";

type SerializedRuntime = {
  channels: Record<string, any>;
  log: string[];
};

export class PMLRuntimeDO {
  state: DurableObjectState;
  env: any;
  models = new Map<string, PMLRuntime>();

  constructor(state: DurableObjectState, env: any) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [, api, modelName, action] = url.pathname.split("/"); // /api/:model/:action
console.log("DO received request:", url.pathname,action);
    if (api !== "api") return new Response("Invalid route", { status: 404 });
    if (!modelName) return new Response("Missing model name", { status: 400 });

    await this.state.blockConcurrencyWhile(async () => await this.loadModel(modelName));
console.log("Model loaded:", modelName, this.models.has(modelName));
    switch (action) {
      case "load": {
        //const { modelText } = await request.json();
        // For now, modelText ignored — could compile PML AST
        if (!this.models.has(modelName)) this.models.set(modelName, new PMLRuntime(modelName));
        await this.saveModel(modelName);
        return Response.json({ ok: true, msg: `Model ${modelName} loaded` });
      }

      case "input": {
        const body = await request.json() as { channel: string; artifact: any };
        if (!body.channel || !body.artifact) {
          return Response.json({ error: "Missing channel or artifact" }, { status: 400 });
        }
        const { channel, artifact } = body;
        if (!this.models.has(modelName)) return Response.json({ error: `Model ${modelName} not found` }, { status: 404 });    
        const runtime = this.models.get(modelName)!;
        runtime.injectInput(channel, artifact);
        const steps = runtime.settle();
        await this.saveModel(modelName);
        return Response.json({ ok: true, steps, state: runtime.getState() });
      }

      case "tick": {
        const runtime = this.models.get(modelName)!;
        const changed = runtime.tick();
        await this.saveModel(modelName);
        return Response.json({ ok: true, changed, state: runtime.getState() });
      }

      case "state": {
        const runtime = this.models.get(modelName)!;
        return Response.json(runtime.getState());
      }

      default:
        return new Response(`action:${action} Not found`, { status: 404 });
    }
  }

  private async loadModel(name: string) {
    if (this.models.has(name)) return;
    const saved = await this.state.storage.get<SerializedRuntime>(`model:${name}`);
    if (saved) {
      const runtime = new PMLRuntime(name);
      runtime.channels = new Map(Object.entries(saved.channels));
      runtime.log = saved.log;
      this.models.set(name, runtime);
    } else {
      this.models.set(name, new PMLRuntime(name));
    }
  }

  private async saveModel(name: string) {
    const runtime = this.models.get(name);
    if (!runtime) return;
    await this.state.storage.put(`model:${name}`, {
      channels: Object.fromEntries(runtime.channels),
      log: runtime.log.slice(-100),
    });
  }
}
*/