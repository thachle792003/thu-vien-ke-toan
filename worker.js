export default {
  async fetch(request, env, ctx) {
    // Fail closed: the site must never be served unless Worker-level Cloudflare Access ran.
    if (!ctx.access) {
      return new Response("Access authentication required", {
        status: 403,
        headers: { "Cache-Control": "no-store" }
      });
    }

    const identity = await ctx.access.getIdentity();
    if (!identity?.email) {
      return new Response("Access identity unavailable", {
        status: 403,
        headers: { "Cache-Control": "no-store" }
      });
    }

    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    headers.set("Content-Security-Policy", "frame-ancestors 'self'; base-uri 'self'");
    headers.set("Cache-Control", "private, no-store");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
};
