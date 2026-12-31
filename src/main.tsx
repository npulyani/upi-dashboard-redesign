import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { loadPageQueries } from "./lib/upi/pageQueries";
import { createQueryClient, getRouter } from "./router";
import "./styles.css";

// GitHub Pages SPA routing: restore the original path from the ?p= query param
// that was injected by public/404.html when the user navigated directly to a route.
const redirectPath = new URLSearchParams(window.location.search).get("p");
if (redirectPath) {
  window.history.replaceState(null, "", redirectPath);
}

const html = document.documentElement;
const rootEl = document.getElementById("root")!;
const queryClient = createQueryClient();
const router = getRouter(queryClient);

function start() {
  // The HTML carries this page's head tags for crawlers that don't run
  // JavaScript. React adds each route's own tags without replacing existing ones,
  // so drop the static set first or every page would have two of everything.
  document.head.querySelectorAll("[data-static-head]").forEach((el) => el.remove());
  delete html.dataset.spaRedirect;

  // Entrance animations come back once the visitor moves to another page.
  const unsubscribe = router.subscribe("onBeforeRouteMount", (e) => {
    if (!e.fromLocation || !e.pathChanged) return;
    delete html.dataset.prerendered;
    unsubscribe();
  });

  ReactDOM.createRoot(rootEl).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

/** Longest a pre-rendered page waits for its data before React takes over anyway. */
const MAX_WAIT_MS = 8000;

/** Resolves when the visitor reaches for something only the live app can handle. */
function controlUsed() {
  return new Promise<void>((resolve) => {
    const check = (e: Event) => {
      if ((e.target as Element).closest?.("button, input, select, [role=button]")) resolve();
    };
    rootEl.addEventListener("pointerdown", check);
    rootEl.addEventListener("focusin", check);
  });
}

/**
 * Pre-rendered page (scripts/prerender.mjs): leave it on screen until React can
 * draw the same thing, instead of flashing content → loading state → content.
 * Links are plain anchors and work meanwhile.
 */
async function takeOver() {
  const path = window.location.pathname;
  const data = loadPageQueries(queryClient, path);
  // Fetch the page's code alongside its data. "/" redirects to "/dashboard".
  const { matchedRoutes } = router.getMatchedRoutes(path === "/" ? "/dashboard" : path);
  for (const route of matchedRoutes) void router.loadRouteChunk(route)?.catch(() => {});

  const timeout = new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS));
  await Promise.race([data, timeout, controlUsed()]);
  // Waits for the code only; loaders never block on data.
  await router.load();
}

if (rootEl.childElementCount > 0 && redirectPath === null) {
  void takeOver().catch(console.error).then(start);
} else {
  start();
}
