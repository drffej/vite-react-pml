import { Job } from "./pml-runtime";

// src/workers/review-offload.ts
export default {
  async fetch(request: Request) {
    if (request.method !== "POST") return new Response("expected POST", { status: 400 });
    const json = await request.json().catch(() => null);
    const job = json as Job | null;

    if (!job || !job.callbackUrl || !job.targetChannel || !job.artifact) {
      return new Response(JSON.stringify({ error: "invalid job" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }

    // Immediately respond 202 to keep caller quick/fast; continue work in same event.
    // Workers are limited in CPU/time; for production you'd push to a durable queue if work is long.
    // For demo we do the work synchronously (but keep it quick).
    // Build the review result (replace below with the real external API call)
    let reviewResult: any;
    try {
      // Simulate an external call (deterministic or real fetch)
      // e.g. const ext = await fetch("https://third-party/review", { method:"POST", body: JSON.stringify(job) });
      // reviewResult = await ext.json();

      // Demo random decision
      reviewResult = Math.random() > 0.5 ? { decision: "approved" } : { decision: "rejected" };
    } catch (err) {
      reviewResult = { decision: "error", reason: String(err) };
    }

    // Prepare artifact to post back
    const callbackBody = {
      targetChannel: job.targetChannel,
      artifact: {
        type: "review",
        payload: {
          ...job.artifact.payload,
          reviewResult,
        },
      },
    };

    // POST the result back to the DO callback URL
    try {
      const resp = await fetch(job.callbackUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(callbackBody),
      });
      if (!resp.ok) {
        console.error("Callback to DO failed", resp.status);
        // Could implement retries here - for demo we log.
      }
    } catch (err) {
      console.error("Callback to DO error:", err);
    }

    return new Response(JSON.stringify({ accepted: true }), { status: 202, headers: { "Content-Type": "application/json" } });
  },
};
