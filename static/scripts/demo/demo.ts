import defaultConf from "../../types/default-configuration";
import { getSessionToken, gitHubLoginButtonHandler, setupDemoEnvironment } from "./auth-context";
import { unifiedLogin, renderUnifiedIdentityDashboard, initUnifiedIdentityTable } from "./unified-auth";

// Re-export for backward compatibility
export { unifiedLogin };

function initializeAuth() {
  const token = getSessionToken();
  const loginButton = document.getElementById("github-login") as HTMLDivElement;
  const gitHubLoginButton = document.getElementById("github-login-button") as HTMLButtonElement;

  // Add click handler to the button
  gitHubLoginButton.addEventListener("click", gitHubLoginButtonHandler);

  // Initialize unified identity table
  initUnifiedIdentityTable().catch(console.error);

  // Render unified identity dashboard if element exists
  const identityDashboard = document.getElementById("unified-identity-dashboard");
  if (identityDashboard) {
    renderUnifiedIdentityDashboard("unified-identity-dashboard").catch(console.error);
  }

  // Show login button if not authenticated
  if (!token) {
    loginButton.classList.add("visible");
  } else if (loginButton) {
    // If we have a token, set up test environment
    setupDemoEnvironment(token, loginButton).catch(console.error);
  }
}

// Make unifiedLogin available globally for UI buttons
(window as unknown as Record<string, unknown>).unifiedLogin = unifiedLogin;

async function init() {
  if (defaultConf !== undefined) {
    try {
      initializeAuth();
    } catch (error) {
      console.error(error);
    }
  } else {
    throw new Error("Default config fetch failed");
  }
}

init().catch(console.error);

import { grid } from "../the-grid";
grid(document.getElementById("grid") as HTMLElement, () => document.body.classList.add("grid-loaded")); // @DEV: display grid background
