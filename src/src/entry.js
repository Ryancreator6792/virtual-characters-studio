
import originalWorker from "./index.js";
import { handleCharacterPortrait } from "./ai/image-route.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    const portraitMatch = url.pathname.match(
      /^\/api\/characters\/(\d+)\/portrait$/
    );

    if (portraitMatch) {
      return handleCharacterPortrait(
        request,
        env,
        portraitMatch[1]
      );
    }

    return originalWorker.fetch(request, env, ctx);
  }
};
