
import { listProviders } from "./ai/provider-registry.js";
import { registerAdapter, hasAdapter } from "./ai/adapter-registry.js";
import { mockAdapter } from "./ai/adapters/mock-adapter.js";
import { generateWithAI } from "./ai/ai-service.js";

// Register the mock adapter once per Worker isolate.
if (!hasAdapter("mock")) {
  registerAdapter("mock", mockAdapter);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return Response.json({
        name: "Virtual Characters Studio",
        status: "online",
        message: "AI Studio foundation is ready.",
        version: "0.1.0"
      });
    }

    if (url.pathname === "/health") {
      return Response.json({
        status: "healthy",
        timestamp: new Date().toISOString()
      });
    }

    if (url.pathname === "/api/db-check") {
      const result = await env.DB
        .prepare("SELECT COUNT(*) AS total FROM projects")
        .first();

      return Response.json({
        database: "connected",
        projects_count: result.total
      });
    }

    if (url.pathname === "/api/ai/providers") {
      const providers = listProviders();

      return Response.json({
        providers,
        total: providers.length
      });
    }

    if (url.pathname === "/api/ai/mock-test") {
      if (request.method !== "POST") {
        return Response.json(
          { error: "Method not allowed. Use POST." },
          { status: 405 }
        );
      }

      try {
        const result = await generateWithAI({
          provider: "mock",
          task: "system_test",
          input: {
            message: "Test the complete AI execution pipeline."
          }
        });

        return Response.json({
          test: "successful",
          result
        });
      } catch (error) {
        return Response.json(
          {
            test: "failed",
            error: error.message
          },
          { status: 500 }
        );
      }
    }

    return Response.json(
      { error: "Not found" },
      { status: 404 }
    );
  }
};
