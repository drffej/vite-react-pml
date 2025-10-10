import type { DurableObjectNamespace, KVNamespace, DurableObjectStub } from "@cloudflare/workers-types";
import { PMLRuntimeDO } from "./pml-runtime";

const localDOs = new Map<string, PMLRuntimeDO>();

export function getRuntimeEnv(env: any) {
  const isCloudflare = !!env?.PML_RUNTIME?.idFromName;
  if (isCloudflare) {
    return env as {
      PML_RUNTIME: DurableObjectNamespace;
      PML_KV: KVNamespace;
    };
  }

  // ✅ Local stub simulating a Cloudflare Durable Object
  const fakeStub: DurableObjectStub = {
    async fetch(request: Request): Promise<Response> {
      let instance = localDOs.get("pml");
      if (!instance) {
        instance = new PMLRuntimeDO({ storage: new Map() } as any, {});
        localDOs.set("pml", instance);
      }
      return instance.fetch(request);
    },
  } as unknown as DurableObjectStub;

  return {
    PML_RUNTIME: {
      idFromName: (_: string) => "local" as any,
      get: (_id: any) => fakeStub,
    },
    PML_KV: {
      async get() { return null; },
      async put() {},
    },
  };
}

export type Env = ReturnType<typeof getRuntimeEnv>;
//import type { DurableObjectId, DurableObjectNamespace, KVNamespace } from "@cloudflare/workers-types";
//import { PMLRuntimeDO } from "./pml-runtime";
/*
import type { DurableObjectNamespace, KVNamespace } from "@cloudflare/workers-types";
import { PMLRuntimeDO } from "./pml-runtime";

// Local in-memory stub for Vite dev
const localDOs = new Map<string, PMLRuntimeDO>();

export function getRuntimeEnv(env: any) {
  const isCloudflare = !!env?.PML_RUNTIME?.idFromName;
  if (isCloudflare) return env as { PML_RUNTIME: DurableObjectNamespace; PML_KV: KVNamespace };

  const fakeId = "_local_pml" as unknown as any;
  return {
    PML_RUNTIME: {
      idFromName: (_: string) => fakeId,
      get: (_id: any) => {
        if (!localDOs.has("pml")) localDOs.set("pml", new PMLRuntimeDO({ storage: new Map() } as any, env));
        return localDOs.get("pml")!;
      },
    },
    PML_KV: { async get() { return null }, async put() {} },
  };
}

export type Env = ReturnType<typeof getRuntimeEnv>;

*/
//import { PMLRuntime } from "../shared/pml-engine";

//const localDOs = new Map<string, PMLRuntimeDO>();
/*
function createLocalDO() {
  const instance = new PMLRuntimeDO({} as any, {});
  return {
    fetch: (url: string, init?: RequestInit) => instance.fetch(new Request(url, init)),
  };
}

export function getRuntimeEnv(env: any) {
  const isCloudflare = !!env?.PML_RUNTIME?.idFromName;
  if (isCloudflare) return env as { PML_RUNTIME: DurableObjectNamespace; PML_KV: KVNamespace };

  console.log("⚙️ Using local Durable Object stub");

  type FakeDOId = DurableObjectId & { _fake?: true };
  const fakeId: FakeDOId = "_local_pml" as unknown as FakeDOId;

  return {
    PML_RUNTIME: {
      idFromName: (_: string) => fakeId,
      get: (_id: FakeDOId) => createLocalDO(),
    },
    PML_KV: {
      async get() { return null; },
      async put() {},
    },
  };
}

export type Env = ReturnType<typeof getRuntimeEnv>;

/*
import type { DurableObjectId, DurableObjectNamespace, KVNamespace } from "@cloudflare/workers-types";
import { PMLRuntime } from "../shared/pml-engine";

// Local in-memory DO stub for Vite dev
const localDOs = new Map<string, PMLRuntime>();

function createLocalDurableObject() {
  return {
    fetch: async (url: string) => {
      const u = new URL(url);
      let runtime = localDOs.get("pml");
      if (!runtime) {
        runtime = new PMLRuntime();
        localDOs.set("pml", runtime);
      }

      if (u.pathname === "/tick") {
        return new Response(JSON.stringify({ result: runtime.tick() }), { status: 200 });
      }

      return new Response("Not found", { status: 404 });
    },
  };
}

// Hybrid environment getter
export function getRuntimeEnv(env: any) {
  console.log("getRuntimeEnv called:",env.PML_RUNTIME.idFromName);
  // Detect Cloudflare environment by presence of Durable Object binding method
  const isCloudflare = !!env?.PML_RUNTIME?.idFromName;
  console.log("isCloudflare:", isCloudflare);
  if (isCloudflare) return env as {
    PML_RUNTIME: DurableObjectNamespace;
    PML_KV: KVNamespace;
  };

  console.log("Using local stub environment");

  // fallback stub compatible with TypeScript
  type FakeDOId = DurableObjectId & { _fake?: true };
  const fakeId: FakeDOId = "_local_pml" as unknown as FakeDOId;

  console.log("Fake DO ID:", fakeId);

  return {
    PML_RUNTIME: {
      idFromName: (_: string) => fakeId,
      get: (_id: FakeDOId) => createLocalDurableObject(),
    },
    PML_KV: {
      async get() { return null; },
      async put() {},
    },
  };
}

// Environment type for Hono
export type Env = ReturnType<typeof getRuntimeEnv>;
*/