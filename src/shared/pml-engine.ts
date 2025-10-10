// shared/pml-engine.ts
export type Artifact = { type: string; payload: any };

export type RoleFn = (artifact: Artifact, runtime: PMLRuntime, env?: any) => Promise<void> | void;

export type PMLState = {
  name: string;
  channels: Record<string, any[]>;
  log: string[];
};

export class PMLRuntime {
  channels = new Map<string, Artifact[]>();
  roles = new Map<string, RoleFn>();
  log: string[] = [];
  name: string;

  constructor(name = "model") {
    this.name = name;
    this.log.push(`Model ${this.name} initialized`);
  }

  registerRole(channel: string, handler: RoleFn) {
    this.roles.set(channel, handler);
    this.log.push(`Role registered for channel: ${channel}`);
  }

  injectInput(channel: string, artifact: Artifact) {
    if (!this.channels.has(channel)) this.channels.set(channel, []);
    this.channels.get(channel)!.push(artifact);
    this.log.push(`Input injected into ${channel}: ${JSON.stringify(artifact)}`);
  }

  // Process a single artifact from each non-empty channel, allowing async role handlers.
  async tick(env?: any): Promise<boolean> {
    let triggered = false;
    // copy keys to avoid mutation issues while iterating
    for (const ch of Array.from(this.channels.keys())) {
      const queue = this.channels.get(ch)!;
      if (!queue || queue.length === 0) continue;
      const artifact = queue.shift()!;
      this.log.push(`Tick processing ${artifact.type} from ${ch}`);
      triggered = true;

      // call role if present
      const role = this.roles.get(ch);
      if (role) {
        try {
          await role(artifact, this, env);
        } catch (err) {
          this.log.push(`Role ${ch} error: ${String(err)}`);
        }
      }
    }
    return triggered;
  }

  // Drain the system until no more immediate progress (note: offloaded async tasks will re-inject later)
  async settle(env?: any, maxSteps = 1000): Promise<number> {
    let steps = 0;
    while (steps < maxSteps && (await this.tick(env))) steps++;
    this.log.push(`Settled after ${steps} steps`);
    return steps;
  }

  getState(): PMLState {
    return {
      name: this.name,
      channels: Object.fromEntries(this.channels),
      log: this.log.slice(-200),
    };
  }

  // helper to restore channels/log from persisted snapshot
  restore(state: PMLState) {
    this.name = state.name;
    this.channels = new Map(Object.entries(state.channels || {}));
    this.log = state.log || [];
  }
}
