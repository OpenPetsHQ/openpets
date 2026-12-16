const { contextBridge, ipcRenderer } = require("electron");

const api = {
  getPetsState: () => ipcRenderer.invoke("openpets:get-pets-state"),
  getCompanions: () => ipcRenderer.invoke("openpets:get-companions"),
  getFullscreenStatus: () => ipcRenderer.invoke("openpets:get-fullscreen-status"),
  setPrimaryCompanion: (id) => ipcRenderer.invoke("openpets:set-primary-companion", id),
  updateCompanion: (id, patch) => ipcRenderer.invoke("openpets:update-companion", id, patch),
  setPluginPresenter: (pluginId, id) => ipcRenderer.invoke("openpets:set-plugin-presenter", pluginId, id),
  getTeamsSnapshot: () => ipcRenderer.invoke("openpets:teams-snapshot"),
  submitTeamsEnrollment: (displayName) =>
    ipcRenderer.invoke("openpets:teams-enroll", displayName),
  syncTeamsNow: () => ipcRenderer.invoke("openpets:teams-sync"),
  approveTeamPluginPermissions: (id, approvalToken) =>
    ipcRenderer.invoke(
      "openpets:teams-approve-plugin-permissions",
      id,
      approvalToken,
    ),
  setTeamPluginEnabled: (id, enabled) =>
    ipcRenderer.invoke(
      "openpets:teams-set-plugin-enabled",
      id,
      enabled,
    ),
  leaveTeams: () => ipcRenderer.invoke("openpets:teams-leave"),
  getManagerCheckInsSnapshot: () => {
    return ipcRenderer.invoke("openpets:manager-check-ins-snapshot");
  },
  syncManagerCheckIns: () => {
    return ipcRenderer.invoke("openpets:manager-check-ins-sync");
  },
  getManagerCheckInsHistory: (cursor) => {
    return ipcRenderer.invoke("openpets:manager-check-ins-history", cursor);
  },
  setManagerCheckInDevicePaused: (paused) => {
    return ipcRenderer.invoke("openpets:manager-check-ins-set-device-paused", paused);
  },
  getSettingsState: () => ipcRenderer.invoke("openpets:get-settings-state"),
  getAppLaunchers: () => ipcRenderer.invoke("openpets:app-launchers-get"),
  addAppLauncher: (name) => ipcRenderer.invoke("openpets:app-launcher-add", name),
  renameAppLauncher: (id, name) => ipcRenderer.invoke("openpets:app-launcher-rename", id, name),
  changeAppLauncherTarget: (id) => ipcRenderer.invoke("openpets:app-launcher-change-target", id),
  moveAppLauncher: (id, direction) => ipcRenderer.invoke("openpets:app-launcher-move", id, direction),
  removeAppLauncher: (id) => ipcRenderer.invoke("openpets:app-launcher-remove", id),
  getVoiceDevices: () => ipcRenderer.invoke("openpets:voice-devices-get"),
  refreshVoiceDevices: () => ipcRenderer.invoke("openpets:voice-devices-refresh"),
  saveVoiceDevicePreferences: (preferences) => ipcRenderer.invoke("openpets:voice-devices-save-preferences", preferences),
  getConversationHistory: () => ipcRenderer.invoke("openpets:get-conversation-history"),
  deleteConversationHistoryMessage: (id) => ipcRenderer.invoke("openpets:delete-conversation-history-message", id),
  clearConversationHistory: () => ipcRenderer.invoke("openpets:clear-conversation-history"),
  getLanStatus: () => ipcRenderer.invoke("openpets:get-lan-status"),
  getI18n: () => ipcRenderer.invoke("openpets:get-i18n"),
  updatePreferences: (patch) => ipcRenderer.invoke("openpets:update-preferences", patch),
  getLaunchAtLogin: () => ipcRenderer.invoke("openpets:get-launch-at-login"),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke("openpets:set-launch-at-login", enabled),
  showTestSpeechBubble: () => ipcRenderer.invoke("openpets:show-test-speech-bubble"),
  getUpdateStatus: () => ipcRenderer.invoke("openpets:get-update-status"),
  checkForUpdates: () => ipcRenderer.invoke("openpets:check-for-updates"),
  openUpdateReleasePage: (version) => ipcRenderer.invoke("openpets:open-update-release-page", version),
  openUpdateReleaseNotes: (version) => ipcRenderer.invoke("openpets:open-update-release-notes", version),
  snoozeUpdate: (version) => ipcRenderer.invoke("openpets:snooze-update", version),
  skipUpdateVersion: (version) => ipcRenderer.invoke("openpets:skip-update-version", version),
  getUnifiedUpdateSnapshot: () => ipcRenderer.invoke("openpets:get-unified-update-snapshot"),
  checkAllUpdates: () => ipcRenderer.invoke("openpets:check-all-updates"),
  downloadAppUpdate: (version) => ipcRenderer.invoke("openpets:download-app-update", version),
  restartToInstallUpdate: () => ipcRenderer.invoke("openpets:restart-to-install-update"),
  applyPetUpdates: () => ipcRenderer.invoke("openpets:apply-pet-updates"),
  onUpdateSnapshotChanged: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("openpets:update-snapshot-changed", listener);
    return () => ipcRenderer.removeListener("openpets:update-snapshot-changed", listener);
  },
  getWhatsNew: () => ipcRenderer.invoke("openpets:whats-new-get"),
  getAnnouncements: (openDialogId) => ipcRenderer.invoke("openpets:announcements-get", openDialogId),
  refreshAnnouncements: (openDialogId) => ipcRenderer.invoke("openpets:announcements-refresh", openDialogId),
  dismissAnnouncement: (id, target) => ipcRenderer.invoke("openpets:announcements-dismiss", id, target),
  markAnnouncementsFeedSeen: (ids) => ipcRenderer.invoke("openpets:announcements-mark-feed-seen", ids),
  openAnnouncementLink: (id, slot) => ipcRenderer.invoke("openpets:announcements-open-link", id, slot),
  markWhatsNewSeen: () => ipcRenderer.invoke("openpets:whats-new-mark-seen"),
  openWhatsNewLink: (version, linkId) => ipcRenderer.invoke("openpets:whats-new-open-link", version, linkId),
  getFeedbackProfile: () => ipcRenderer.invoke("openpets:feedback-profile-get"),
  listFeedback: (query) => ipcRenderer.invoke("openpets:feedback-list", query),
  findSimilarFeedback: (query, category, locale) => ipcRenderer.invoke("openpets:feedback-similar", query, category, locale),
  getFeedbackDetail: (postId, locale) => ipcRenderer.invoke("openpets:feedback-detail", postId, locale),
  createFeedbackPost: (input) => ipcRenderer.invoke("openpets:feedback-create", input),
  editFeedbackPost: (postId, patch) => ipcRenderer.invoke("openpets:feedback-edit", postId, patch),
  deleteFeedbackPost: (postId) => ipcRenderer.invoke("openpets:feedback-delete", postId),
  voteFeedbackPost: (postId, on) => ipcRenderer.invoke("openpets:feedback-vote", postId, on),
  addFeedbackComment: (postId, input) => ipcRenderer.invoke("openpets:feedback-comment-add", postId, input),
  deleteFeedbackComment: (commentId) => ipcRenderer.invoke("openpets:feedback-comment-delete", commentId),
  reportFeedback: (input) => ipcRenderer.invoke("openpets:feedback-report", input),
  getStudioSession: (refresh) => ipcRenderer.invoke("openpets:studio-session-get", refresh),
  startStudioEmailAuth: (email) => ipcRenderer.invoke("openpets:studio-auth-email-start", email),
  verifyStudioEmailAuth: (challengeId, code) => ipcRenderer.invoke("openpets:studio-auth-email-verify", challengeId, code),
  startStudioGoogleAuth: () => ipcRenderer.invoke("openpets:studio-auth-google-start"),
  logoutStudio: () => ipcRenderer.invoke("openpets:studio-auth-logout"),
  listFeed: (query) => ipcRenderer.invoke("openpets:feed-list", query),
  getPetChoice: () => ipcRenderer.invoke("openpets:feed-pet-choice-get"),
  votePetChoice: (roundId, candidate) => ipcRenderer.invoke("openpets:feed-pet-choice-vote", roundId, candidate),
  getFeedChallenges: () => ipcRenderer.invoke("openpets:feed-challenges-get"),
  heartFeedItem: (input) => ipcRenderer.invoke("openpets:feed-heart", input),
  listFeedComments: (input) => ipcRenderer.invoke("openpets:feed-comments-list", input),
  addFeedComment: (input) => ipcRenderer.invoke("openpets:feed-comment-add", input),
  deleteFeedComment: (commentId) => ipcRenderer.invoke("openpets:feed-comment-delete", commentId),
  reportFeedItem: (input) => ipcRenderer.invoke("openpets:feed-report", input),
  pickFeedImages: (remaining) => ipcRenderer.invoke("openpets:feed-pick-images", remaining),
  stageFeedImageBytes: (input) => ipcRenderer.invoke("openpets:feed-stage-image-bytes", input),
  unstageFeedImage: (handle) => ipcRenderer.invoke("openpets:feed-unstage-image", handle),
  createFeedMoment: (input) => ipcRenderer.invoke("openpets:feed-moment-create", input),
  deleteFeedMoment: (momentId) => ipcRenderer.invoke("openpets:feed-moment-delete", momentId),
  installFeedCommunityPet: (projectId) => ipcRenderer.invoke("openpets:feed-install-community-pet", projectId),
  copyFeedShareLink: (target) => ipcRenderer.invoke("openpets:feed-copy-share-link", target),
  openStudioWebPath: (path) => ipcRenderer.invoke("openpets:feed-open-studio-path", path),
  onStudioSessionChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:studio-session-changed", listener);
    return () => ipcRenderer.removeListener("openpets:studio-session-changed", listener);
  },
  onStudioAuthError: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on("openpets:studio-auth-error", listener);
    return () => ipcRenderer.removeListener("openpets:studio-auth-error", listener);
  },
  resetDefaultPetPosition: () =>ipcRenderer.invoke("openpets:reset-default-pet-position"),
  getPluginsSnapshot: () => ipcRenderer.invoke("openpets:plugins-snapshot"),
  setInspectedPluginId: (id) => ipcRenderer.invoke("openpets:plugins-inspected-id", id),
  getPluginCatalogSnapshot: (refresh) => ipcRenderer.invoke("openpets:plugins-catalog-snapshot", refresh),
  getMarketplacePlugins: (query) => ipcRenderer.invoke("openpets:plugins-marketplace-list", query),
  getMarketplacePlugin: (id) => ipcRenderer.invoke("openpets:plugins-marketplace-detail", id),
  setPluginEnabled: (id, enabled) => ipcRenderer.invoke("openpets:plugins-set-enabled", id, enabled),
  savePluginConfig: (id, config) => ipcRenderer.invoke("openpets:plugins-save-config", id, config),
  pickPluginConfigSound: (id) => ipcRenderer.invoke("openpets:plugins-pick-config-sound", id),
  reloadPlugin: (id) => ipcRenderer.invoke("openpets:plugins-reload", id),
  refreshLocalPlugin: (id) => ipcRenderer.invoke("openpets:plugins-refresh-local", id),
  executePluginCommand: (id, commandId, args) => ipcRenderer.invoke("openpets:plugins-execute-command", id, commandId, args),
  loadLocalPlugin: () => ipcRenderer.invoke("openpets:plugins-load-local"),
  installCatalogPlugin: (id) => ipcRenderer.invoke("openpets:plugins-install-catalog", id),
  updateCatalogPlugin: (id) => ipcRenderer.invoke("openpets:plugins-update-catalog", id),
  uninstallPlugin: (id) => ipcRenderer.invoke("openpets:plugins-uninstall", id),
  stopLocalOverride: (id) => ipcRenderer.invoke("openpets:plugins-stop-local-override", id),
  resetPluginData: (id) => ipcRenderer.invoke("openpets:plugins-reset-data", id),
  revealPluginFolder: (id) => ipcRenderer.invoke("openpets:plugins-reveal-folder", id),
  getPluginInspector: (id) => ipcRenderer.invoke("openpets:plugins-inspector", id),
  getPluginOverview: (id) => ipcRenderer.invoke("openpets:plugins-overview", id),
  executePluginOverviewAction: (id, actionId) => ipcRenderer.invoke("openpets:plugins-overview-action", id, actionId),
  getProviderProfiles: () => ipcRenderer.invoke("openpets:provider-profiles-get"),
  saveProviderConfiguration: (input) => ipcRenderer.invoke("openpets:provider-profile-save", input),
  testProviderConfiguration: (input) => ipcRenderer.invoke("openpets:provider-profile-test", input),
  beginProviderTranscriptionTest: (input) => ipcRenderer.invoke("openpets:provider-profile-test-begin", input),
  finishProviderTranscriptionTest: (sessionId) => ipcRenderer.invoke("openpets:provider-profile-test-finish", sessionId),
  cancelProviderTranscriptionTest: (sessionId) => ipcRenderer.invoke("openpets:provider-profile-test-cancel", sessionId),
  playProviderPreview: (bytes, mimeType) => ipcRenderer.invoke("openpets:provider-preview-play", bytes, mimeType),
  stopProviderPreview: () => ipcRenderer.invoke("openpets:provider-preview-stop"),
  createProviderProfile: (profile) => ipcRenderer.invoke("openpets:provider-profile-create", profile),
  updateProviderProfile: (id, patch) => ipcRenderer.invoke("openpets:provider-profile-update", id, patch),
  deleteProviderProfile: (id) => ipcRenderer.invoke("openpets:provider-profile-delete", id),
  selectProviderProfile: (role, id) => ipcRenderer.invoke("openpets:provider-profile-select", role, id),
  updateProviderGates: (patch) => ipcRenderer.invoke("openpets:provider-gates-update", patch),
  setProviderProfileCredential: (id, value) => ipcRenderer.invoke("openpets:provider-profile-credential-set", id, value),
  getProviderProfileCredentialStatus: (id) => ipcRenderer.invoke("openpets:provider-profile-credential-status", id),
  deleteProviderProfileCredential: (id) => ipcRenderer.invoke("openpets:provider-profile-credential-delete", id),
  getCatalog: () => ipcRenderer.invoke("openpets:get-catalog"),
  getMotionCatalog: () => ipcRenderer.invoke("openpets:get-motion-catalog"),
  getMotionUnlocks: (options) => ipcRenderer.invoke("openpets:get-motion-unlocks", options),
  claimMotionUnlock: (targetKey) => ipcRenderer.invoke("openpets:claim-motion-unlock", targetKey),
  startPrimaryFetch: () => ipcRenderer.invoke("openpets:start-primary-fetch"),
  onMotionUnlocksChanged: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("openpets:motion-unlocks-changed", listener);
    return () => ipcRenderer.removeListener("openpets:motion-unlocks-changed", listener);
  },
  getCatalogPage: (page) => ipcRenderer.invoke("openpets:get-catalog-page", page),
  getCatalogSearch: () => ipcRenderer.invoke("openpets:get-catalog-search"),
  getCatalogInsights: () => ipcRenderer.invoke("openpets:get-catalog-insights"),
  recordCatalogPetView: (slug) => ipcRenderer.invoke("openpets:record-catalog-pet-view", slug),
  setPetFavorite: (petId, favorited, insightsSlug) =>
    ipcRenderer.invoke("openpets:set-pet-favorite", { petId, favorited, insightsSlug }),
  getCodexPets: () => ipcRenderer.invoke("openpets:get-codex-pets"),
  setDefaultPet: (petId) => ipcRenderer.invoke("openpets:set-default-pet", petId),
  setPetPoolOrder: (ids) => ipcRenderer.invoke("openpets:set-pet-pool-order", ids),
  getPetWardrobe: (petId) => ipcRenderer.invoke("openpets:get-pet-wardrobe", petId),
  getPetAnimations: (petId, outfitId) => ipcRenderer.invoke("openpets:get-pet-animations", { petId, outfitId }),
  getPetAnimationClip: (petId, clipId) => ipcRenderer.invoke("openpets:get-pet-animation-clip", { petId, clipId }),
  getPetActivities: (petId) => ipcRenderer.invoke("openpets:get-pet-activities", petId),
  setPetActivityEnabled: (petId, activityId, enabled) => ipcRenderer.invoke("openpets:set-pet-activity-enabled", { petId, activityId, enabled }),
  playPetActivity: (petId, activityId) => ipcRenderer.invoke("openpets:play-pet-activity", { petId, activityId }),
  updatePetWardrobe: (petId, patch) => ipcRenderer.invoke("openpets:update-pet-wardrobe", { petId, patch }),
  retryPetOutfit: (petId, outfitId) => ipcRenderer.invoke("openpets:retry-pet-outfit", { petId, outfitId }),
  onPetWardrobeChanged: (callback) => {
    const listener = (_event, petId) => callback(petId);
    ipcRenderer.on("openpets:pet-wardrobe-changed", listener);
    return () => ipcRenderer.removeListener("openpets:pet-wardrobe-changed", listener);
  },
  installPetWardrobe: (petId) => ipcRenderer.invoke("openpets:install-pet-wardrobe", petId),
  installPet: (petId) => ipcRenderer.invoke("openpets:install-pet", petId),
  onPetInstallProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("openpets:pet-install-progress", listener);
    return () => ipcRenderer.removeListener("openpets:pet-install-progress", listener);
  },
  installLocalPet: () => ipcRenderer.invoke("openpets:install-local-pet"),
  importCodexPet: (petId) => ipcRenderer.invoke("openpets:import-codex-pet", petId),
  openGallery: () => ipcRenderer.invoke("openpets:open-gallery"),
  openStudio: () => ipcRenderer.invoke("openpets:open-studio"),
  openCreatorPage: (creatorId) => ipcRenderer.invoke("openpets:open-creator-page", creatorId),
  openMarketplacePage: (pluginId) => ipcRenderer.invoke("openpets:open-marketplace-page", pluginId),
  openOrganizationsPage: () => ipcRenderer.invoke("openpets:open-organizations-page"),
  removePet: (petId) => ipcRenderer.invoke("openpets:remove-pet", petId),
  onRouteChange: (callback) => {
    const listener = (_event, route) => callback(route);
    ipcRenderer.on("openpets:control-center-route", listener);
    return () => ipcRenderer.removeListener("openpets:control-center-route", listener);
  },
  onManagerCheckInsRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:manager-check-ins-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:manager-check-ins-refresh", listener);
  },
  onPluginsRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:plugins-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:plugins-refresh", listener);
  },
  onPluginOverviewChanged: (callback) => {
    const listener = (_event, pluginId) => callback(pluginId);
    ipcRenderer.on("openpets:plugin-overview-changed", listener);
    return () => ipcRenderer.removeListener("openpets:plugin-overview-changed", listener);
  },
  onDashboardRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:dashboard-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:dashboard-refresh", listener);
  },
  onSettingsRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:settings-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:settings-refresh", listener);
  },
  onCompanionsRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:companions-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:companions-refresh", listener);
  },
  onPetsRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:pets-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:pets-refresh", listener);
  },
  onProvidersRefresh: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("openpets:providers-refresh", listener);
    return () => ipcRenderer.removeListener("openpets:providers-refresh", listener);
  },
  getAiSetupSnapshot: () => ipcRenderer.invoke("openpets:ai-setup-snapshot"),
  getAiSetupPrompt: () => ipcRenderer.invoke("openpets:ai-setup-prompt"),
  getAiSetupSkill: () => ipcRenderer.invoke("openpets:ai-setup-skill"),
  clearAiSetupActivity: () => ipcRenderer.invoke("openpets:ai-setup-clear-activity"),
  onAiSetupActivity: (callback) => {
    const listener = (_event, items) => callback(items);
    ipcRenderer.on("openpets:ai-setup-activity", listener);
    return () => ipcRenderer.removeListener("openpets:ai-setup-activity", listener);
  },
  onUpdateStatusChanged: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("openpets:update-status-changed", listener);
    return () => ipcRenderer.removeListener("openpets:update-status-changed", listener);
  },
  getIntegrationsState: (selectedPetId, commandMode) => ipcRenderer.invoke("openpets:agent-setup-snapshot", selectedPetId, commandMode),
  runIntegrationAction: (action, selectedPetId, commandMode) => ipcRenderer.invoke("openpets:agent-setup-action", action, selectedPetId, commandMode),
  updateIntegrationCommandPaths: (patch) => ipcRenderer.invoke("openpets:agent-setup-command-paths", patch),
  getRemoteSnapshot: () => ipcRenderer.invoke("openpets:remote-get-snapshot"),
  configureRemote: (input) => ipcRenderer.invoke("openpets:remote-configure", input),
  pairRemoteClient: (input) => ipcRenderer.invoke("openpets:remote-pair-client", input),
  rotateRemoteClient: (clientId) => ipcRenderer.invoke("openpets:remote-rotate-client", clientId),
  revokeRemoteClient: (clientId) => ipcRenderer.invoke("openpets:remote-revoke-client", clientId),
};

contextBridge.exposeInMainWorld("openPetsControlCenter", api);
