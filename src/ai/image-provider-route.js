import { listImageProviders } from "./image-provider-registry.js";

export function handleImageProviders(request) {
  if (request.method !== "GET") {
    return new Response(
      JSON.stringify({
        error: "Method not allowed"
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Allow": "GET"
        }
      }
    );
  }

  return new Response(
    JSON.stringify({
      success: true,
      providers: listImageProviders()
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "Cache-Control": "no-store"
      }
    }
  );
}