import assert from "node:assert/strict";
import { test } from "node:test";

import { installControlCenterAiSetupIpcHandlers } from "../../src/control-center/control-center-ai-setup-ipc.js";
import { installControlCenterHistoryIpcHandlers } from "../../src/control-center/control-center-history-ipc.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import { installControlCenterSettingsIpcHandlers } from "../../src/control-center/control-center-settings-ipc.js";
import { installControlCenterTeamsIpcHandlers, isValidManagerCheckInHistoryCursor } from "../../src/control-center/control-center-teams-ipc.js";
import { installControlCenterVoiceDevicesIpcHandlers } from "../../src/control-center/control-center-voice-devices-ipc.js";
import type { ControlCenterIpcSenderEvent } from "../../src/ipc/control-center-ipc-contract.js";

type Event = ControlCenterIpcSenderEvent;
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

function authorizeOnlyIdSeven(event: Event): void {
  if (event.sender.id !== 7) {
    throw new Error("unauthorized");
  }
}

test("extracted Control Center IPC routes enforce sender authorization and boundary validation", async () => {
  const handlers = new Map<string, Handler>();
  const registerHandle = createTypedControlCenterRegistrar({
    handle: (channel, handler) => {
      handlers.set(channel, handler);
    },
    authorizeSender: authorizeOnlyIdSeven,
  });

  let clearedActivity = false;
  installControlCenterAiSetupIpcHandlers({
    registerHandle,
    getAiSetupSnapshot: () => ({ activity: clearedActivity ? [] : ["item"] }) as never,
    getAiSetupPrompt: () => ({ prompt: "prompt", cli: {} }) as never,
    getAiSetupSkill: () => ({ skillMarkdown: "skill", cli: {} }) as never,
    clearAgentProvisioningActivity: () => {
      clearedActivity = true;
    },
  });

  installControlCenterHistoryIpcHandlers({
    registerHandle,
    getConversationHistory: () => [],
    deleteConversationHistoryMessage: () => ({ deleted: true }),
    clearConversationHistory: () => ({ cleared: true }),
  });

  installControlCenterVoiceDevicesIpcHandlers({
    registerHandle,
    refreshVoiceDevices: async () => ({}) as never,
    saveVoiceDevicePreferences: (patch) => patch as never,
  });

  let away = false;
  const openedUrls: string[] = [];
  installControlCenterSettingsIpcHandlers({
    registerHandle,
    getSettingsStateSnapshot: () => ({}) as never,
    getI18nSnapshot: () => ({}) as never,
    getAppStateSnapshot: () => ({ preferences: { speechBubblesEnabled: true } }) as never,
    applyPreferencesPatch: () => ({}) as never,
    getLanStatusSnapshot: () => ({}) as never,
    getFullscreenStatus: () => "clear",
    getLaunchAtLoginState: () => ({ supported: true, enabled: false }),
    setLaunchAtLoginEnabled: (enabled) => ({ supported: true, enabled }),
    isDefaultPetAwayForLan: () => away,
    hasTransientPluginBubble: () => false,
    showTestSpeechBubble: () => ({ shown: true }),
    openExternal: async (url) => {
      openedUrls.push(url);
    },
    logDebug: () => {},
  });

  let enrolledWith = "";
  installControlCenterTeamsIpcHandlers({
    registerHandle,
    getTeamsSnapshot: () => ({}) as never,
    enrollTeam: async (displayName) => {
      enrolledWith = displayName;
      return { ok: true } as never;
    },
    syncTeamsNow: async () => ({}) as never,
    approveTeamPluginPermissions: async () => ({}) as never,
    setTeamPluginEnabled: async () => ({}) as never,
    leaveTeam: async () => ({}) as never,
    getManagerCheckInsSnapshot: () => ({}) as never,
    syncManagerCheckInsNow: async () => ({}) as never,
    getManagerCheckInsHistory: async () => ({ submissions: [], nextCursor: null }),
    setManagerCheckInsDevicePaused: async () => ({}) as never,
    requestTeamAccess: async () => ({ ok: true }),
    openOrganizationsPage: async () => {},
  });

  // Unauthorized sender is rejected across extracted route groups
  for (const channel of [
    "openpets:ai-setup-snapshot",
    "openpets:get-conversation-history",
    "openpets:voice-devices-save-preferences",
    "openpets:set-launch-at-login",
    "openpets:open-social-link",
    "openpets:teams-enroll",
  ]) {
    const fn = handlers.get(channel)!;
    await assert.rejects(async () => fn({ sender: { id: 99 } }, "arg"), /unauthorized/);
  }

  // Input validation guards
  assert.throws(
    () => handlers.get("openpets:voice-devices-save-preferences")!({ sender: { id: 7 } }, []),
    /must be an object/,
  );
  assert.throws(
    () => handlers.get("openpets:set-launch-at-login")!({ sender: { id: 7 } }, "yes"),
    /Invalid launch-at-login value/,
  );
  await assert.rejects(
    async () => handlers.get("openpets:teams-enroll")!({ sender: { id: 7 } }, "   "),
    /Invalid Teams display name/,
  );
  assert.equal(isValidManagerCheckInHistoryCursor(undefined), true);
  assert.equal(isValidManagerCheckInHistoryCursor("cursor_123"), true);
  assert.equal(isValidManagerCheckInHistoryCursor("2026-09-14T10:00:00Z|abc+def="), true);
  assert.equal(isValidManagerCheckInHistoryCursor(""), false);
  assert.equal(isValidManagerCheckInHistoryCursor("a".repeat(257)), false);
  assert.equal(isValidManagerCheckInHistoryCursor("bad\ncursor"), false);
  assert.equal(isValidManagerCheckInHistoryCursor("bad\r\ncursor"), false);

  await handlers.get("openpets:teams-enroll")!({ sender: { id: 7 } }, "  Ada  ");
  assert.equal(enrolledWith, "Ada");

  away = true;
  assert.deepEqual(
    handlers.get("openpets:show-test-speech-bubble")!({ sender: { id: 7 } }),
    { shown: false, reason: "away" },
  );
  away = false;
  assert.deepEqual(
    handlers.get("openpets:show-test-speech-bubble")!({ sender: { id: 7 } }),
    { shown: true },
  );

  handlers.get("openpets:ai-setup-clear-activity")!({ sender: { id: 7 } });
  assert.equal(clearedActivity, true);

  await assert.rejects(
    async () => handlers.get("openpets:open-social-link")!({ sender: { id: 7 } }, "https://evil.example"),
    /Unknown social link/,
  );
  assert.deepEqual(openedUrls, []);

  await handlers.get("openpets:open-social-link")!({ sender: { id: 7 } }, "discord");
  await handlers.get("openpets:open-social-link")!({ sender: { id: 7 } }, "x");
  await handlers.get("openpets:open-social-link")!({ sender: { id: 7 } }, "github");
  assert.deepEqual(openedUrls, [
    "https://discord.gg/W5chFQCCFX",
    "https://x.com/openpetsdev",
    "https://github.com/OpenPetsHQ/openpets",
  ]);
});
