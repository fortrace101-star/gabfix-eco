import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import PrivacyPolicyPage from "../pages/PrivacyPolicy";

/**
 * Renders the privacy page to static HTML at build time so the served file
 * carries the policy text, title and meta tags before any JavaScript runs.
 * The client still mounts the same component and replaces this markup.
 */
export function renderPrivacyPage(): string {
  return renderToString(
    <StrictMode>
      <PrivacyPolicyPage />
    </StrictMode>,
  );
}
