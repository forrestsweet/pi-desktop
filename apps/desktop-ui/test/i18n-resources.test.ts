import assert from "node:assert/strict";
import test from "node:test";
import { resources } from "../src/i18n/resources.ts";

const flatten = (
  value: object,
  prefix = "",
  result = new Map<string, string>(),
) => {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof item === "string") result.set(path, item);
    else flatten(item, path, result);
  }
  return result;
};

const interpolationKeys = (value: string) =>
  [...value.matchAll(/{{\s*([^}\s]+)\s*}}/g)]
    .map((match) => match[1])
    .sort();

test("keeps English and Chinese translation keys and interpolation in parity", () => {
  const english = flatten(resources["en-US"].translation);
  const chinese = flatten(resources["zh-CN"].translation);

  assert.deepEqual([...english.keys()].sort(), [...chinese.keys()].sort());
  for (const [key, value] of english) {
    assert.deepEqual(
      interpolationKeys(value),
      interpolationKeys(chinese.get(key) ?? ""),
      key,
    );
  }
});

test("keeps Pi feature descriptions verbatim", () => {
  const english = flatten(resources["en-US"].translation);
  const official = {
    "extensions.description":
      "Pi packages bundle extensions, skills, prompt templates, and themes so you can share them through npm or git.",
    "extensions.securityWarning":
      "Pi packages run with full system access. Extensions execute arbitrary code, and skills can instruct the model to perform any action including running executables. Review source code before installing third-party packages.",
    "settings.autoCompactionDescription":
      "Automatically compact context when it gets too large",
    "settings.autoResizeImagesDescription":
      "Resize large images to 2000x2000 max for better model compatibility",
    "settings.blockImagesDescription":
      "Prevent images from being sent to LLM providers",
    "settings.defaultProjectTrustDescription":
      "Fallback behavior when no extension or saved trust decision decides project trust",
    "settings.followUpModeDescription":
      'How follow-up messages are sent: "all" or "one-at-a-time"',
    "settings.installTelemetryDescription":
      "Send an anonymous version/update ping after changelog-detected updates",
    "settings.loginProviderDescription": "Configure provider authentication",
    "settings.providersDescription":
      "Pi supports subscription-based providers via OAuth and API key providers via environment variables or auth file.",
    "settings.retryDescription":
      "Enable automatic agent-level retry on transient errors",
    "settings.skillCommandsDescription":
      "Register skills as /skill:name commands",
    "settings.steeringModeDescription":
      'How steering messages are sent: "all" or "one-at-a-time"',
    "settings.transportDescription":
      "Preferred transport for providers that support multiple transports",
  } as const;

  for (const [key, value] of Object.entries(official)) {
    assert.equal(english.get(key), value, key);
  }
});
