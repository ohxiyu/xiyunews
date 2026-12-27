// The daily cards homepage and its story pages are self-contained static files.
// Without them the caller keeps serving the signed editorial homepage and old issues.
const FILE = "/daily-home/";
// Eight hex digits; retired issues use one or two digit ranks under the same prefix.
const STORY = /^\/news\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}\/?$/;

export async function cardsRoute(request: Request, env: {ASSETS: Fetcher}): Promise<Response | null> {
  const url = new URL(request.url);
  if (["/daily-home", FILE, FILE + "index.html"].includes(url.pathname)) {
    url.pathname = "/";
    return Response.redirect(url.href, 308);
  }
  const story = STORY.test(url.pathname);
  if ((url.pathname !== "/" && !story) || !["GET", "HEAD"].includes(request.method)) return null;
  if (story && !url.pathname.endsWith("/")) {
    url.pathname += "/";
    return Response.redirect(url.href, 308);
  }
  const page = await env.ASSETS.fetch(new Request(new URL(story ? url.pathname : FILE, url), request));
  if (page.status !== 200 && page.status !== 304) return null;
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  // Cloudflare Web Analytics injects its script at the edge and reports to /cdn-cgi/rum.
  // 'self' loads the share panel on demand; blob: shows the image it draws.
  headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data: blob:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Xiyu-Reader", story ? "daily-story" : "daily-cards");
  return new Response(page.body, {status: page.status, headers});
}
