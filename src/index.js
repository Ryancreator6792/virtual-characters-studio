
import { listProviders } from "./ai/provider-registry.js";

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

    return Response.json(
      { error: "Not found" },
      { status: 404 }
    );
  }
};
