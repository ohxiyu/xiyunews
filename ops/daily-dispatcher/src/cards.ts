// The daily cards homepage is one self-contained static file per deployment.
// Without it the caller keeps serving the signed editorial homepage.
const FILE = "/daily-home/";

export async function cardsRoute(request: Request, env: {ASSETS: Fetcher}): Promise<Response | null> {
  const url = new URL(request.url);
  if (["/daily-home", FILE, FILE + "index.html"].includes(url.pathname)) {
    url.pathname = "/";
    return Response.redirect(url.href, 308);
  }
  if (url.pathname !== "/" || !["GET", "HEAD"].includes(request.method)) return null;
  const page = await env.ASSETS.fetch(new Request(new URL(FILE, url), request));
  if (page.status !== 200 && page.status !== 304) return null;
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  // Cloudflare Web Analytics injects its script at the edge and reports to /cdn-cgi/rum.
  headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Xiyu-Reader", "daily-cards");
  return new Response(page.body, {status: page.status, headers});
}
