import assert from "node:assert/strict";
import { test } from "node:test";

import { installControlCenterAiSetupIpcHandlers } from "../../src/control-center/control-center-ai-setup-ipc.js";
import { installControlCenterHistoryIpcHandlers } from "../../src/control-center/control-center-history-ipc.js";
import { installControlCenterSettingsIpcHandlers } from "../../src/control-center/control-center-settings-ipc.js";
import { installControlCenterTeamsIpcHandlers, isValidManagerCheckInHistoryCursor } from "../../src/control-center/control-center-teams-ipc.js";
import { installControlCenterVoiceDevicesIpcHandlers } from "../../src/control-center/control-center-voice-devices-ipc.js";

type Event = { readonly sender: { readonly id: number } };
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

function authorizeOnlyIdSeven(event: Event): void {
  if (event.sender.id !== 7) {
    throw new Error("unauthorized");
  }
}

test("extracted Control Center IPC routes enforce sender authorization and boundary validation", async () => {
  const handlers = new Map<string, Handler>();
  const registerHandle = (channel: string, handler: Handler): void => {
    handlers.set(channel, handler);
  };

  let clearedActivity = false;
  installControlCenterAiSetupIpcHandlers({
    registerHandle,
    authorizeSender: authorizeOnlyIdSeven,
    getAiSetupSnapshot: () => ({ activity: clearedActivity ? [] : ["item"] }),
    getAiSetupPrompt: () => "prompt",
    getAiSetupSkill: () => "skill",
    clearAgentProvisioningActivity: () => {
      clearedActivity = true;
    },
  });

  installControlCenterHistoryIpcHandlers({
    registerHandle,
    authorizeSender: authorizeOnlyIdSeven,
    getConversationHistory: () => [],
    deleteConversationHistoryMessage: () => ({ deleted: true }),
    clearConversationHistory: () => ({ cleared: true }),
  });

  installControlCenterVoiceDevicesIpcHandlers({
    registerHandle,
    authorizeSender: authorizeOnlyIdSeven,
    refreshVoiceDevices: async () => ({ inputDevices: [], outputDevices: [] }),
    saveVoiceDevicePreferences: (patch) => patch,
  });

  let away = false;
  installControlCenterSettingsIpcHandlers({
    registerHandle,
    authorizeSender: authorizeOnlyIdSeven,
    isCurrentControlCenterSender: (event) => event.sender.id === 7,
    getSettingsStateSnapshot: () => ({}) as never,
    getI18nSnapshot: () => ({}) as never,
    getAppStateSnapshot: () => ({ preferences: { speechBubblesEnabled: true } }) as never,
    applyPreferencesPatch: () => ({}) as never,
    getLanStatusSnapshot: () => ({}),
    getFullscreenStatus: () => ({}),
    getLaunchAtLoginState: () => ({ supported: true, enabled: false }),
    setLaunchAtLoginEnabled: (enabled) => ({ supported: true, enabled }),
    isDefaultPetAwayForLan: () => away,
    hasTransientPluginBubble: () => false,
    showTestSpeechBubble: () => ({ shown: true }),
    logDebug: () => {},
  });

  let enrolledWith = "";
  installControlCenterTeamsIpcHandlers({
    registerHandle,
    authorizeSender: authorizeOnlyIdSeven,
    getTeamsSnapshot: () => ({}),
    enrollTeam: async (displayName) => {
      enrolledWith = displayName;
      return { ok: true };
    },
    syncTeamsNow: async () => ({}),
    approveTeamPluginPermissions: async () => ({}),
    setTeamPluginEnabled: async () => ({}),
    leaveTeam: async () => ({}),
    getManagerCheckInsSnapshot: () => ({}),
    syncManagerCheckInsNow: async () => ({}),
    getManagerCheckInsHistory: async () => ({ items: [] }),
    setManagerCheckInsDevicePaused: async () => ({}),
    openOrganizationsPage: async () => {},
  });

  // Unauthorized sender is rejected across extracted route groups
  for (const channel of [
    "openpets:ai-setup-snapshot",
    "openpets:get-conversation-history",
    "openpets:voice-devices-save-preferences",
    "openpets:set-launch-at-login",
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
  assert.equal(isValidManagerCheckInHistoryCursor("cursor_123"), true);
  assert.equal(isValidManagerCheckInHistoryCursor("bad cursor!"), false);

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
});
