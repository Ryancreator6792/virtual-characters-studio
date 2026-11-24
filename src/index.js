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

    return Response.json(
      { error: "Not found" },
      { status: 404 }
    );
  }
};