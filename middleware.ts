import { NextResponse, type NextRequest } from "next/server";

// Optional single-user access gate for a PUBLIC hosted deployment.
// Set APPLYX_API_KEY in Vercel/env to enable. Local dev without the env is
// untouched. Callers authenticate with either:
//   - header  x-applyx-key  (the extension sends this automatically)
//   - cookie  applyx_key    (set automatically when you open the dashboard once with ?key=…)
//   - query   ?key=…        (opens dashboard & sets the cookie)
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

export function middleware(req: NextRequest) {
  const expected = process.env.APPLYX_API_KEY;
  if (!expected) return NextResponse.next();

  const url = new URL(req.url);
  const queryKey = url.searchParams.get("key");
  const provided = req.headers.get("x-applyx-key") || req.cookies.get("applyx_key")?.value || queryKey;

  if (provided === expected) {
    const res = NextResponse.next();
    if (queryKey === expected) {
      res.cookies.set("applyx_key", expected, {
        httpOnly: true,
        sameSite: "lax",
        secure: url.protocol === "https:",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    }
    return res;
  }

  if (url.pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "Unauthorized — provide the x-applyx-key header or open with ?key=" }, { status: 401 });
  }
  return new NextResponse(
    "<!doctype html><html><body style=\"font-family:system-ui;padding:40px\"><h2>ApplyX — access key required</h2><p>Open this URL once with <code>?key=YOUR_KEY</code> to set the access cookie.</p></body></html>",
    { status: 401, headers: { "content-type": "text/html" } }
  );
}
