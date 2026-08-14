import type {
  PiProviderAuthEvent,
  PiProviderAuthType,
  PiProviderInfo,
} from "@pi-desktop/contracts";
import type { AuthEvent, AuthPrompt } from "@earendil-works/pi-ai";
import {
  SessionManager,
  createAgentSession,
} from "@earendil-works/pi-coding-agent";

const createAuthSession = (workspacePath: string) =>
  createAgentSession({
    cwd: workspacePath,
    noTools: "all",
    sessionManager: SessionManager.inMemory(workspacePath),
  });

export const listPiProviders = async (
  workspacePath: string,
): Promise<PiProviderInfo[]> => {
  const { session } = await createAuthSession(workspacePath);
  try {
    const credentials = await session.modelRuntime.listCredentials();
    const credentialByProvider = new Map(
      credentials.map((credential) => [credential.providerId, credential.type]),
    );
    return session.modelRuntime.getProviders().flatMap((provider) => {
      const methods: PiProviderInfo["methods"][number][] = [];
      if (provider.auth.oauth) {
        methods.push({
          interactive: true,
          label: provider.auth.oauth.loginLabel ?? provider.auth.oauth.name,
          type: "oauth",
        });
      }
      if (provider.auth.apiKey) {
        methods.push({
          interactive: Boolean(provider.auth.apiKey.login),
          label: provider.auth.apiKey.name,
          type: "api_key",
        });
      }
      if (methods.length === 0) return [];
      const status = session.modelRuntime.getProviderAuthStatus(provider.id);
      const credentialType = credentialByProvider.get(provider.id);
      return [{
        configured: status.configured,
        ...(credentialType ? { credentialType } : {}),
        id: provider.id,
        methods,
        name: provider.name,
        ...(status.label ?? status.source
          ? { source: status.label ?? status.source }
          : {}),
      }];
    }).sort((left, right) => left.name.localeCompare(right.name));
  } finally {
    session.dispose();
  }
};

export const loginPiProvider = async (input: {
  authType: PiProviderAuthType;
  flowId: string;
  onEvent: (event: PiProviderAuthEvent) => void;
  prompt: (promptId: string, prompt: AuthPrompt) => Promise<string>;
  providerId: string;
  signal: AbortSignal;
  workspacePath: string;
}) => {
  const { session } = await createAuthSession(input.workspacePath);
  try {
    const provider = session.modelRuntime.getProvider(input.providerId);
    const auth = input.authType === "oauth"
      ? provider?.auth.oauth
      : provider?.auth.apiKey;
    if (!provider || !auth) {
      throw new Error(`Pi provider ${input.providerId} does not support ${input.authType}.`);
    }
    if (input.authType === "api_key" && !("login" in auth && auth.login)) {
      throw new Error(`${provider.name} authentication is configured outside Pi.`);
    }
    await session.modelRuntime.login(input.providerId, input.authType, {
      notify: (notification: AuthEvent) => input.onEvent({
        flowId: input.flowId,
        notification,
        type: "notification",
      }),
      prompt: (prompt: AuthPrompt) => {
        const promptId = crypto.randomUUID();
        const { signal: _signal, ...serializedPrompt } = prompt;
        input.onEvent({
          flowId: input.flowId,
          prompt: serializedPrompt,
          promptId,
          type: "prompt",
        });
        return input.prompt(promptId, prompt);
      },
      signal: input.signal,
    });
  } finally {
    session.dispose();
  }
};

export const logoutPiProvider = async (
  workspacePath: string,
  providerId: string,
) => {
  const { session } = await createAuthSession(workspacePath);
  try {
    await session.modelRuntime.logout(providerId);
  } finally {
    session.dispose();
  }
};
