import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { getRouter } from "./router";
import "./styles.css";

// GitHub Pages SPA routing: restore the original path from the ?p= query param
// that was injected by public/404.html when the user navigated directly to a route.
const redirectPath = new URLSearchParams(window.location.search).get("p");
if (redirectPath) {
  window.history.replaceState(null, "", redirectPath);
}

const router = getRouter();

// index.html carries the homepage's head tags for crawlers that don't run
// JavaScript. React adds each route's own tags without replacing existing ones,
// so drop the static set first or every page would have two of everything.
document.head.querySelectorAll("[data-static-head]").forEach((el) => el.remove());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
