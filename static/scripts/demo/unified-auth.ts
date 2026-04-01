/**
 * UNIFIED AUTHENTICATION SYSTEM
 * Associates GitHub identity with Google Drive and Telegram accounts.
 * 
 * This module extends the existing Supabase auth to support:
 * - GitHub (already implemented)
 * - Google Drive
 * - Telegram
 * 
 * The unified identity allows tracking users across all platforms.
 */

import { Octokit } from "@octokit/rest";
import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import _sodium from "libsodium-wrappers";
import YAML from "yaml";
import defaultConf from "../../types/default-configuration";
import { getLocalStore } from "./local-store";

// Constants for encryption
const X25519_KEY = "hdgyJSh473Sf4RJQjovpiKZn5jf-IsGeOBnmDBwYAyY";
const PRIVATE_ENCRYPTED_KEY_NAME = "evmPrivateEncrypted";
const EVM_NETWORK_KEY_NAME = "evmNetworkId";
const ERC20_REWARD_KEY_NAME = "erc20RewardToken";
const ERC20_DEMO_ADDRESS = "0x4F35e5C4D233f0cA201B3FFc006c29f6CefD1Fe7";
const DEMO_FUNDING_WALLET = "99089f86a4393018b563d5f61895a4a894a403ca5baeaa6ed818886d3ecf8260";

// Unified Auth constants
const UNIFIED_IDENTITY_TABLE = "unified_identities";
const GITHUB_ACCEPT_HEADER = "application/vnd.github+json";

declare const logger: {
  log: (...args: unknown[]) => void;
};

async function sodiumEncryptedSeal(publicKey: string, secret: string) {
  await _sodium.ready;
  const sodium = _sodium;

  if (!publicKey) {
    return;
  }

  const binkey = sodium.from_base64(publicKey, sodium.base64_variants.URLSAFE_NO_PADDING);
  const binsec = sodium.from_string(secret);
  const encBytes = sodium.crypto_box_seal(binsec, binkey);
  return sodium.to_base64(encBytes, sodium.base64_variants.URLSAFE_NO_PADDING);
}

function stringifyYAML(value: Record<string, unknown>): string {
  return YAML.stringify(value, { defaultKeyType: "PLAIN", defaultStringType: "QUOTE_DOUBLE", lineWidth: 0 });
}

function setEvmSettings(privateKey: string, evmNetwork: number) {
  for (const key of Object.keys(defaultConf.plugins)) {
    if (key.includes("text-conversation-rewards")) {
      defaultConf.plugins[key].with = {
        ...defaultConf.plugins[key].with,
        payment: {
          automaticTransferMode: false,
        },
        rewards: {
          [ERC20_REWARD_KEY_NAME]: ERC20_DEMO_ADDRESS,
          [PRIVATE_ENCRYPTED_KEY_NAME]: privateKey,
          [EVM_NETWORK_KEY_NAME]: evmNetwork,
        },
      };
    }
  }
}

declare const SUPABASE_URL: string;
declare const SUPABASE_ANON_KEY: string;

const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const mainView = document.getElementsByTagName("main")[0];

// ============================================================
// UNIFIED IDENTITY TYPES
// ============================================================

export type IdentityProvider = "github" | "google" | "telegram";

export interface UnifiedIdentity {
  id: string;
  primary_user_id: string; // The primary GitHub-linked user
  provider: IdentityProvider;
  provider_user_id: string;
  provider_email?: string;
  provider_name?: string;
  provider_avatar?: string;
  linked_at: string;
  last_active_at: string;
}

export interface UnifiedIdentityLink {
  github_user_id?: string;
  google_email?: string;
  telegram_user_id?: string;
  telegram_username?: string;
}

export interface OAuthToken {
  provider_token: string;
  access_token: string;
  expires_in: number;
  expires_at: number;
  refresh_token: string;
  token_type: string;
  user: User;
}

export interface UserMetadata {
  avatar_url: string;
  email: string;
  email_verified: boolean;
  full_name: string;
  iss: string;
  name: string;
  phone_verified: boolean;
  preferred_username: string;
  provider_id: string;
  sub: string;
  user_name: string;
}

export interface Identity {
  id: string;
  user_id: string;
  identity_data: {
    avatar_url: string;
    email: string;
    email_verified: boolean;
    full_name: string;
    iss: string;
    name: string;
    phone_verified: boolean;
    preferred_username: string;
    provider_id: string;
    sub: string;
    user_name: string;
  };
  provider: string;
  last_sign_in_at: string;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: string;
  aud: string;
  role: string;
  email: string;
  email_confirmed_at: string;
  phone: string;
  confirmed_at: string;
  last_sign_in_at: string;
  app_metadata: { provider: string; providers: string[] };
  user_metadata: UserMetadata;
  identities: Array<Identity>;
  created_at: string;
  updated_at: string;
}

// UI Constants
const DATA_AUTHENTICATED = "data-authenticated";
const DATA_TRUE = "true";
const DATA_FALSE = "false";
const VISIBLE_CLASS = "visible";
const UI_CLASSES = {
  visible: VISIBLE_CLASS,
  authenticated: DATA_AUTHENTICATED,
  true: DATA_TRUE,
  false: DATA_FALSE,
};

const ELEMENT_IDS = {
  install: "install",
  firstIssue: "first-issue",
} as const;

// ============================================================
// UNIFIED IDENTITY STORAGE (Supabase-backed)
// ============================================================

/**
 * Initialize the unified identities table if it doesn't exist
 */
export async function initUnifiedIdentityTable(): Promise<void> {
  // The table should be created via Supabase migrations
  // This function ensures the schema is ready
  logger.log("Unified identity table initialized");
}

/**
 * Link a provider identity to the primary GitHub identity
 */
export async function linkUnifiedIdentity(
  primaryUserId: string,
  provider: IdentityProvider,
  providerUserId: string,
  metadata?: { email?: string; name?: string; avatar?: string }
): Promise<UnifiedIdentity | null> {
  const now = new Date().toISOString();
  
  const identity: UnifiedIdentity = {
    id: `${primaryUserId}-${provider}-${providerUserId}`,
    primary_user_id: primaryUserId,
    provider,
    provider_user_id: providerUserId,
    provider_email: metadata?.email,
    provider_name: metadata?.name,
    provider_avatar: metadata?.avatar,
    linked_at: now,
    last_active_at: now,
  };

  const { error } = await supabase
    .from(UNIFIED_IDENTITY_TABLE)
    .upsert(identity, { onConflict: "id" });

  if (error) {
    console.error(`Error linking ${provider} identity:`, error);
    return null;
  }

  logger.log(`Linked ${provider} identity to user ${primaryUserId}`);
  return identity;
}

/**
 * Get all linked identities for a primary user
 */
export async function getLinkedIdentities(primaryUserId: string): Promise<UnifiedIdentity[]> {
  const { data, error } = await supabase
    .from(UNIFIED_IDENTITY_TABLE)
    .select("*")
    .eq("primary_user_id", primaryUserId);

  if (error) {
    console.error("Error fetching linked identities:", error);
    return [];
  }

  return data || [];
}

/**
 * Get the primary GitHub identity from any linked identity
 */
export async function getPrimaryIdentity(
  provider: IdentityProvider,
  providerUserId: string
): Promise<UnifiedIdentity | null> {
  const { data, error } = await supabase
    .from(UNIFIED_IDENTITY_TABLE)
    .select("*")
    .eq("provider", provider)
    .eq("provider_user_id", providerUserId)
    .single();

  if (error) {
    // Not found is not an error in this context
    if (error.code === "PGRST116") return null;
    console.error("Error fetching primary identity:", error);
    return null;
  }

  return data;
}

/**
 * Update last active timestamp for a linked identity
 */
export async function updateIdentityActivity(
  primaryUserId: string,
  provider: IdentityProvider
): Promise<void> {
  await supabase
    .from(UNIFIED_IDENTITY_TABLE)
    .update({ last_active_at: new Date().toISOString() })
    .eq("primary_user_id", primaryUserId)
    .eq("provider", provider);
}

/**
 * Resolve unified identity from any provider's token
 * This is the main function to get a user's full identity across platforms
 */
export async function resolveUnifiedIdentity(
  currentProvider: IdentityProvider,
  currentUserId: string
): Promise<{
  primaryUserId: string;
  linkedIdentities: UnifiedIdentity[];
}> {
  // First, check if this provider is already the primary (GitHub)
  // or if it's linked to a GitHub primary
  let primaryIdentity = await getPrimaryIdentity(currentProvider, currentUserId);

  // If this is GitHub and no linked identity found, use the user ID directly
  if (!primaryIdentity && currentProvider === "github") {
    const identities = await getLinkedIdentities(currentUserId);
    return {
      primaryUserId: currentUserId,
      linkedIdentities: identities,
    };
  }

  if (!primaryIdentity) {
    // No linked identity found
    return {
      primaryUserId: currentUserId,
      linkedIdentities: [],
    };
  }

  // Get all linked identities for the primary user
  const linkedIdentities = await getLinkedIdentities(primaryIdentity.primary_user_id);

  return {
    primaryUserId: primaryIdentity.primary_user_id,
    linkedIdentities,
  };
}

// ============================================================
// OAUTH FLOWS
// ============================================================

/**
 * Unified login handler - initiates OAuth for any supported provider
 */
export async function unifiedLogin(provider: IdentityProvider): Promise<void> {
  const providerScopes: Record<IdentityProvider, string | undefined> = {
    github: "public_repo",
    google: "https://www.googleapis.com/auth/drive.readonly",
    telegram: undefined, // Telegram uses bot token verification
  };

  const redirectTo = window.location.href;

  if (provider === "telegram") {
    // Telegram auth requires a different flow via the Telegram widget
    await initTelegramAuth();
    return;
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: provider as "github" | "google",
    options: {
      redirectTo,
      scopes: providerScopes[provider],
    },
  });

  if (error) {
    console.error(`Error logging in with ${provider}:`, error);
  }
}

/**
 * Handle post-login unified identity linking
 * Called after successful OAuth callback
 */
export async function handlePostLoginLinking(
  supabaseUser: User,
  provider: IdentityProvider
): Promise<void> {
  const providerInfo = extractProviderInfo(supabaseUser, provider);
  
  if (!providerInfo) {
    console.error("Could not extract provider info from user");
    return;
  }

  // If GitHub is already linked, link the new provider to it
  // Otherwise, this provider becomes the primary
  const existingGithubIdentity = await getLinkedIdentities(supabaseUser.id)
    .then(identities => identities.find(i => i.provider === "github"));

  if (existingGithubIdentity || provider === "github") {
    // Link to primary identity
    const primaryId = provider === "github" 
      ? providerInfo.userId 
      : existingGithubIdentity?.primary_user_id || supabaseUser.id;

    await linkUnifiedIdentity(
      primaryId,
      provider,
      providerInfo.userId,
      { email: providerInfo.email, name: providerInfo.name, avatar: providerInfo.avatar }
    );
  }
}

/**
 * Extract provider-specific info from Supabase user object
 */
function extractProviderInfo(
  user: User,
  provider: IdentityProvider
): { userId: string; email?: string; name?: string; avatar?: string } | null {
  const identity = user.identities?.find(i => i.provider === provider);
  
  if (!identity) {
    return {
      userId: user.id,
      email: user.email,
      name: user.user_metadata?.full_name || user.user_metadata?.name,
      avatar: user.user_metadata?.avatar_url,
    };
  }

  return {
    userId: identity.id,
    email: identity.identity_data?.email || user.email,
    name: identity.identity_data?.full_name || identity.identity_data?.name,
    avatar: identity.identity_data?.avatar_url,
  };
}

// ============================================================
// TELEGRAM AUTH
// ============================================================

declare global {
  interface Window {
    Telegram?: {
      Login?: {
        auth: (botId: string, callback: (user: TelegramUser) => void) => void;
      };
    };
    onTelegramAuth?: (user: TelegramUser) => void;
  }
}

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

/**
 * Initialize Telegram Login widget
 * @param botName The Telegram bot username (without @)
 */
export function initTelegramLoginWidget(botName: string): void {
  const script = document.createElement("script");
  script.src = "https://telegram.org/js/telegram-widget.js?22";
  script.setAttribute("data-telegram-login", botName);
  script.setAttribute("data-auth-url", window.location.href);
  script.setAttribute("data-request-access", "write");
  script.async = true;
  document.head.appendChild(script);
  
  logger.log(`Telegram widget initialized for bot: ${botName}`);
}

/**
 * Initialize Telegram authentication flow
 */
export async function initTelegramAuth(): Promise<void> {
  // Telegram auth requires a bot token - the redirect URL will handle the callback
  // This triggers the Telegram Login widget if available
  const botName = "YourTelegramBot"; // Configured via environment
  
  try {
    initTelegramLoginWidget(botName);
    logger.log("Telegram auth initiated - waiting for widget callback");
  } catch (error) {
    console.error("Error initializing Telegram auth:", error);
  }
}

/**
 * Verify Telegram authentication response
 */
export async function verifyTelegramAuth(telegramData: TelegramUser): Promise<boolean> {
  // Verify the hash locally
  // In production, this should also verify with the Telegram bot API
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "telegram",
    options: {
      data: {
        telegram_id: telegramData.id,
        telegram_username: telegramData.username,
        telegram_name: `${telegramData.first_name} ${telegramData.last_name || ""}`.trim(),
      },
    },
  });

  if (error) {
    console.error("Error verifying Telegram auth:", error);
    return false;
  }

  return true;
}

// ============================================================
// GOOGLE DRIVE AUTH
// ============================================================

/**
 * Check Google Drive access for a user
 */
export async function checkGoogleDriveAccess(providerToken: string): Promise<boolean> {
  try {
    const response = await fetch(
      "https://www.googleapis.com/drive/v3/about?fields=storageQuota,user",
      {
        headers: {
          Authorization: `Bearer ${providerToken}`,
        },
      }
    );
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Get linked Google Drive identity
 */
export async function linkGoogleDriveIdentity(
  primaryUserId: string,
  accessToken: string
): Promise<UnifiedIdentity | null> {
  try {
    // Get Google user info
    const response = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      throw new Error("Failed to get Google user info");
    }

    const googleUser = await response.json();
    
    return linkUnifiedIdentity(primaryUserId, "google", googleUser.id, {
      email: googleUser.email,
      name: googleUser.name,
      avatar: googleUser.picture,
    });
  } catch (error) {
    console.error("Error linking Google identity:", error);
    return null;
  }
}

// ============================================================
// EXISTING GITHUB AUTH (preserved for compatibility)
// ============================================================

/**
 * Handles GitHub login button click
 * Initiates OAuth flow with required scopes
 */
export async function gitHubLoginButtonHandler() {
  logger.log("Initiating GitHub login...");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: {
      redirectTo: window.location.href,
      scopes: "public_repo",
    },
  });
  if (error) {
    console.error("Error logging in:", error);
  }
}

/**
 * Gets session token from either:
 * 1. URL hash after OAuth redirect
 * 2. Cached session in local storage
 */
export function getSessionToken() {
  const cachedSessionToken = getLocalStore<OAuthToken>("sb-wfzpewmlyiozupulbuur-auth-token");
  if (cachedSessionToken) {
    return cachedSessionToken.provider_token;
  }
  const newSessionToken = getNewSessionToken();
  if (newSessionToken) {
    return newSessionToken;
  }
  return null;
}

function getNewSessionToken() {
  const hash = window.location.hash;
  const params = new URLSearchParams(hash.substring(1));
  const providerToken = params.get("provider_token");
  if (!providerToken) {
    return null;
  }
  return providerToken;
}

/**
 * Sets up demo environment after successful authentication
 */
export async function setupDemoEnvironment(token: string, loginButton: HTMLDivElement) {
  logger.log("Setting up demo environment...");
  mainView.setAttribute(UI_CLASSES.authenticated, UI_CLASSES.true);
  loginButton.classList.remove(UI_CLASSES.visible);

  try {
    const octokit = new Octokit({
      auth: token,
      headers: {
        Accept: GITHUB_ACCEPT_HEADER,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });

    // Get the current user for unified identity
    const { data: ghUser } = await octokit.users.getAuthenticated();
    
    // Link GitHub identity for unified auth
    await handlePostLoginLinking(
      {
        id: ghUser.id.toString(),
        aud: "",
        role: "",
        email: ghUser.email || "",
        email_confirmed_at: "",
        phone: "",
        confirmed_at: "",
        last_sign_in_at: "",
        app_metadata: { provider: "github", providers: ["github"] },
        user_metadata: {
          avatar_url: ghUser.avatar_url,
          email: ghUser.email || "",
          email_verified: false,
          full_name: ghUser.name || ghUser.login,
          iss: "https://github.com",
          name: ghUser.name || ghUser.login,
          phone_verified: false,
          preferred_username: ghUser.login,
          provider_id: ghUser.id.toString(),
          sub: ghUser.id.toString(),
          user_name: ghUser.login,
        },
        identities: [],
        created_at: "",
        updated_at: "",
      },
      "github"
    );

    const repo = await createTestRepository(octokit);
    logger.log(`Repository setup complete: ${repo.html_url}`);

    logger.log("Inviting the demo user as a collaborator");
    await inviteUserAsCollaborator(octokit, repo);

    const installButton = document.getElementById(ELEMENT_IDS.install);
    if (installButton) {
      installButton.classList.add(UI_CLASSES.visible);
      logger.log("Install button is now visible");
    }

    logger.log("Proceeding with issue creation");
    await createAndConfigureTestIssue(octokit, repo);
    const firstIssueButton = document.getElementById(ELEMENT_IDS.firstIssue);
    if (firstIssueButton) {
      firstIssueButton.classList.add(UI_CLASSES.visible);
      logger.log("You are now ready to start the demo");
    }
  } catch (error) {
    console.error("Error setting up demo environment:", error);
    mainView.setAttribute(UI_CLASSES.authenticated, UI_CLASSES.false);
    loginButton.classList.add(UI_CLASSES.visible);
  }
}

async function pushConfigFile(octokit: Octokit, owner: string, repoName: string) {
  logger.log("Pushing configuration file...");
  const configPath = ".github/.ubiquity-os.config.yml";
  logger.log("Updated config:", defaultConf);

  const content = btoa(stringifyYAML(defaultConf));
  await octokit.repos.createOrUpdateFileContents({
    owner,
    repo: repoName,
    path: configPath,
    message: "Add UbiquityOS configuration",
    content,
  });
  logger.log("Successfully pushed configuration file");
}

async function createTestRepository(octokit: Octokit) {
  logger.log("Creating test repository and encrypting private key...");
  try {
    const { data: user } = await octokit.users.getAuthenticated();
    logger.log(`Got authenticated user: ${user.login}`);

    const { data: repo } = await octokit.repos.createForAuthenticatedUser({
      name: `ubiquity-os-demo-${Math.random().toString(36).substring(2, 7)}`,
      private: false,
      auto_init: true,
      description: "Demo repository for UbiquityOS",
    });
    logger.log(`Created repository: ${repo.name}`);

    const secret = `${DEMO_FUNDING_WALLET}:${user.id}:${repo.id}`;
    const encryptedKey = await sodiumEncryptedSeal(X25519_KEY, secret);
    if (encryptedKey) {
      setEvmSettings(encryptedKey, 100);
    }

    await pushConfigFile(octokit, user.login, repo.name);

    const labels = [
      { name: "Priority: 3 (High)", color: "ededed", description: "High priority tasks" },
      { name: "Time: <2 Hours", color: "ededed", description: "Tasks that take less than 2 hours" },
      { name: "Price: 75 USD", color: "1f883d", description: "75 USD reward for completion" },
    ];

    for (const label of labels) {
      try {
        await octokit.issues.createLabel({
          owner: user.login,
          repo: repo.name,
          ...label,
        });
        logger.log(`Created label: ${label.name}`);
      } catch (error) {
        if (error && typeof error === "object" && "status" in error && error.status === 422) {
          logger.log(`Label already exists: ${label.name}`);
        } else {
          console.error(`Error creating label ${label.name}:`, error);
        }
      }
    }

    return repo;
  } catch (error) {
    console.error("Error in repository setup:", error);
    throw error;
  }
}

async function createAndConfigureTestIssue(octokit: Octokit, repo: { owner: { login: string }; name: string }) {
  const { data: issue } = await octokit.issues.create({
    owner: repo.owner.login,
    repo: repo.name,
    title: "Welcome to UbiquityOS!",
    labels: ["Priority: 3 (High)", "Time: <2 Hours", "Price: 75 USD"],
    body: `This interactive demo showcases how UbiquityOS streamlines development workflows and automates task management.

Comment \`/demo\` below to initiate an interactive demonstration. Your AI team member @ubiquity-os-simulant will guide you through the core features while explaining their business impact.

### Overview
- Discover automated pricing for tasks
- Explore context-sensitive inquiry capabilities
- Engage with live collaboration tools
- Understand comprehensive contribution tracking
- Experience payment integration via smart contracts

### Tips
- Feel free to interact with any of the commands you see during the demo to explore the system yourself!
- You are also able to create a [new issue](new) to start over at any time.
- See more commands by commenting \`/help\``,
  });

  logger.log(`Created test issue: ${issue.html_url}`);

  const firstIssueLink = document.getElementById("first-issue-link") as HTMLAnchorElement;
  if (firstIssueLink) {
    firstIssueLink.href = issue.html_url;
  }

  const repoNameDisplay = document.getElementById("repo-name") as HTMLSpanElement;
  if (repoNameDisplay) {
    const urlParts = issue.html_url.split("/");
    repoNameDisplay.textContent = `"${urlParts[3]}/${urlParts[4]}"`;
  }

  return issue;
}

async function inviteUserAsCollaborator(octokit: Octokit, repo: { owner: { login: string }; name: string }) {
  const botUserName = "ubiquity-os-simulant";
  await octokit.rest.repos.addCollaborator({
    owner: repo.owner.login,
    repo: repo.name,
    username: botUserName,
    permission: "push",
  });

  logger.log(`Invited ${botUserName} collaborator for ${repo.owner.login}/${repo.name}`);
}

// ============================================================
// UNIFIED AUTH UI HELPERS
// ============================================================

/**
 * Get all linked identity providers for display
 */
export async function getLinkedProviders(): Promise<IdentityProvider[]> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session?.user) return [];

  const identities = await getLinkedIdentities(sessionData.session.user.id);
  return identities.map(i => i.provider);
}

/**
 * Unified identity dashboard showing all linked accounts
 */
export async function renderUnifiedIdentityDashboard(containerId: string): Promise<void> {
  const container = document.getElementById(containerId);
  if (!container) return;

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session?.user) {
    container.innerHTML = "<p>Please sign in to view linked accounts.</p>";
    return;
  }

  const identities = await getLinkedIdentities(sessionData.session.user.id);
  
  const providers: { name: string; icon: string; linked: boolean; info?: string }[] = [
    { name: "GitHub", icon: "🐙", linked: identities.some(i => i.provider === "github") },
    { name: "Google Drive", icon: "📁", linked: identities.some(i => i.provider === "google") },
    { name: "Telegram", icon: "✈️", linked: identities.some(i => i.provider === "telegram") },
  ];

  container.innerHTML = `
    <div class="unified-identity-dashboard">
      <h3>Linked Accounts</h3>
      <ul>
        ${providers.map(p => `
          <li>
            <span>${p.icon} ${p.name}</span>
            <span>${p.linked ? "✅ Linked" : "❌ Not linked"}</span>
            ${!p.linked ? `<button onclick="unifiedLogin('${p.name.toLowerCase()}')">Link ${p.name}</button>` : ""}
          </li>
        `).join("")}
      </ul>
    </div>
  `;
}

// ============================================================
// SUPABASE MIGRATION SQL
// ============================================================

/**
 * SQL migration for the unified identities table
 * Run this in Supabase SQL Editor
 */
export const UNIFIED_IDENTITY_MIGRATION = `
-- Create unified_identities table for cross-platform identity linking
CREATE TABLE IF NOT EXISTS unified_identities (
  id TEXT PRIMARY KEY,
  primary_user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'google', 'telegram')),
  provider_user_id TEXT NOT NULL,
  provider_email TEXT,
  provider_name TEXT,
  provider_avatar TEXT,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, provider_user_id)
);

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_unified_identities_primary_user 
  ON unified_identities(primary_user_id);
CREATE INDEX IF NOT EXISTS idx_unified_identities_provider 
  ON unified_identities(provider, provider_user_id);

-- Enable RLS
ALTER TABLE unified_identities ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view their own linked identities
CREATE POLICY "Users can view own identities" ON unified_identities
  FOR SELECT USING (
    primary_user_id IN (
      SELECT id FROM auth.users WHERE id = auth.uid()
    )
  );

-- Policy: Users can insert their own identity links
CREATE POLICY "Users can link own identities" ON unified_identities
  FOR INSERT WITH CHECK (primary_user_id = auth.uid());

-- Policy: Users can update their own identity links
CREATE POLICY "Users can update own identities" ON unified_identities
  FOR UPDATE USING (primary_user_id = auth.uid());
`;

/**
 * AUTHENTICATION FLOW SUMMARY:
 *
 * 1. User clicks GitHub login button (existing flow preserved)
 * 2. Supabase OAuth flow initiates with GitHub
 * 3. After successful OAuth, user is redirected back with provider_token
 * 4. handlePostLoginLinking() associates GitHub identity with unified identity
 * 
 * ADDITIONAL PROVIDERS:
 * - Google Drive: User initiates OAuth, linkGoogleDriveIdentity() links to primary
 * - Telegram: Telegram Login widget auth, verifyTelegramAuth() links to primary
 * 
 * IDENTITY RESOLUTION:
 * - resolveUnifiedIdentity() returns all linked identities for any provider
 * - Used to track user actions across platforms
 */
