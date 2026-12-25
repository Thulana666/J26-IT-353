import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";

const PUBLIC_ROUTES = ["/", "/login", "/signup", "/driver/login"];
const GUEST_ONLY_ROUTES = ["/login", "/signup", "/driver/login"];
const STATUS_PAGE = "/account/status";

// Pages for accounts that may use the application. Others (organization
// pending approval, rejected or suspended, account inactive, not yet in an
// organization) are sent to the status page; row level security and the
// backend refuse their data anyway.
const isWorkspace = (pathname) =>
  pathname === "/dashboard" || pathname.startsWith("/dashboard/") || (isDriverPortal(pathname) && pathname !== "/driver/login");

const USABLE_STATES = ["active", "platform"];

// The Driver Portal (Component 2) has its own sign-in page and home.
const isDriverPortal = (pathname) => pathname === "/driver" || pathname.startsWith("/driver/");

function isPublicRoute(pathname) {
  return PUBLIC_ROUTES.some(
    (route) =>
      pathname === route || (route !== "/" && pathname.startsWith(`${route}/`))
  );
}

// Refreshes the Supabase session cookie on every request and guards routes.
export async function updateSession(request) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Do not run code between createServerClient and getClaims():
  // getClaims() validates the JWT and refreshes the session if needed.
  const { data } = await supabase.auth.getClaims();
  const isAuthenticated = Boolean(data?.claims);
  const { pathname } = request.nextUrl;

  if (!isAuthenticated && !isPublicRoute(pathname)) {
    return redirectTo(request, response, isDriverPortal(pathname) ? "/driver/login" : "/login");
  }

  if (isAuthenticated && GUEST_ONLY_ROUTES.includes(pathname)) {
    return redirectTo(request, response, isDriverPortal(pathname) ? "/driver/dashboard" : "/dashboard");
  }

  if (isAuthenticated && (isWorkspace(pathname) || pathname === STATUS_PAGE)) {
    const { data: access } = await supabase.rpc("my_access");
    const usable = USABLE_STATES.includes(access?.state);
    if (!usable && pathname !== STATUS_PAGE) return redirectTo(request, response, STATUS_PAGE);
    if (usable && pathname === STATUS_PAGE) {
      return redirectTo(request, response, access.membership?.role === "delivery_operator" ? "/driver/dashboard" : "/dashboard");
    }
  }

  return response;
}

// Redirect while keeping any refreshed session cookies.
function redirectTo(request, response, pathname) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  const redirect = NextResponse.redirect(url);
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return redirect;
}
