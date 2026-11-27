
import { listProviders } from "./ai/provider-registry.js";
import {
  registerAdapter,
  hasAdapter
} from "./ai/adapter-registry.js";
import { mockAdapter } from "./ai/adapters/mock-adapter.js";
import { cloudflareAdapter } from "./ai/adapters/cloudflare-adapter.js";
import { generateWithAI } from "./ai/ai-service.js";

if (!hasAdapter("mock")) {
  registerAdapter("mock", mockAdapter);
}

if (!hasAdapter("cloudflare")) {
  registerAdapter("cloudflare", cloudflareAdapter);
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
      try {
        const result = await generateWithAI({
          provider: "mock",
          task: "system_test",
          input: {
            message: "Test the complete AI execution pipeline."
          }
        }, { env });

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

    if (url.pathname === "/api/ai/failure-test") {
      try {
        await generateWithAI({
          provider: "mock",
          task: "failure_test",
          input: {
            message: "Test AI failure logging."
          }
        }, {
          env,
          forceFailure: true
        });

        return Response.json({
          test: "failed",
          message: "Expected failure was not triggered."
        });
      } catch (error) {
        return Response.json(
          {
            test: "successful",
            failure_simulated: true,
            error: error.message
          },
          { status: 500 }
        );
      }
    }

    if (url.pathname === "/api/ai/cloudflare-test") {
      try {
        const result = await generateWithAI({
          provider: "cloudflare",
          task: "system_test",
          input: {
            message: "Reply with: Virtual Characters Studio AI is working."
          }
        }, { env });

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
