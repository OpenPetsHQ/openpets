import { useEffect, useState } from "react";
import type { ControlCenterApi } from "../../../../ipc/control-center-ipc-contract.js";
import { controlCenterApi } from "../../control-center-api.js";
import { useI18n } from "../../i18n.js";
import { ProviderLibrary } from "./ProviderLibrary.js";
import { ProviderModal } from "./ProviderModal.js";
import { ProviderQuickStart } from "./ProviderQuickStart.js";
import { ProviderRoleOverview } from "./ProviderRoleOverview.js";
import type {
  ProviderConfigurationSaveInput,
  ProviderConfigurationTestResult,
  ProviderControlCenterSnapshot,
  ProviderProfileSummary,
  ProviderRole,
} from "./types.js";

// Plugin audio/microphone permission gates are deliberately NOT part of this
// section: they only govern plugins and live in the Plugin Platform tab.
export type ProvidersSectionApi = Pick<
  ControlCenterApi,
  | "selectProviderProfile"
  | "createProviderProfile"
  | "updateProviderProfile"
  | "saveProviderConfiguration"
  | "testProviderConfiguration"
  | "beginProviderTranscriptionTest"
  | "finishProviderTranscriptionTest"
  | "cancelProviderTranscriptionTest"
  | "playProviderPreview"
  | "stopProviderPreview"
  | "deleteProviderProfile"
  | "setProviderProfileCredential"
  | "deleteProviderProfileCredential"
  | "openProviderKeyPage"
>;

export type ProvidersSectionProps = {
  readonly snapshot: ProviderControlCenterSnapshot | null;
  readonly loading?: boolean;
  readonly loadError?: string | null;
  readonly onRetryLoad?: () => void;
  /** A service picked elsewhere, whose form should open as soon as this shows. */
  readonly connecting?: { readonly presetId?: string } | null;
  readonly onConnectingOpened?: () => void;
  readonly onSnapshotChange: (snapshot: ProviderControlCenterSnapshot) => void;
  readonly busy: string;
  readonly run: (label: string, fn: () => Promise<void>) => Promise<void>;
  readonly setMessage: (msg: string) => void;
  readonly setError: (err: string) => void;
  readonly api?: ProvidersSectionApi;
};

export function ProvidersSection({
  snapshot,
  loading = false,
  loadError = null,
  onRetryLoad,
  connecting = null,
  onConnectingOpened,
  onSnapshotChange,
  busy,
  run,
  setMessage,
  setError,
  api: injectedApi,
}: ProvidersSectionProps) {
  const { t } = useI18n();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ProviderProfileSummary | null>(null);
  const [initialPresetId, setInitialPresetId] = useState<string | undefined>(undefined);
  const [activeKeyDrawerId, setActiveKeyDrawerId] = useState<string | null>(null);

  const getApi = (): ProvidersSectionApi => {
    if (injectedApi) return injectedApi;
    return controlCenterApi();
  };

  function handleOpenCreate(presetId?: string) {
    setEditingProfile(null);
    setInitialPresetId(presetId);
    setModalOpen(true);
  }

  useEffect(() => {
    if (!connecting) return;
    handleOpenCreate(connecting.presetId);
    onConnectingOpened?.();
  }, [connecting]);

  function handleOpenEdit(profile: ProviderProfileSummary) {
    setEditingProfile(profile);
    setInitialPresetId(undefined);
    setModalOpen(true);
  }

  function handleRequestKeyDrawer(profileId: string) {
    setActiveKeyDrawerId(profileId);
    window.requestAnimationFrame(() => {
      const target = document.querySelector(`[data-provider-row-id="${CSS.escape(profileId)}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function handleSelectRole(role: ProviderRole, profileId: string | null) {
    void run(t("settings.providers.busy.selecting"), async () => {
      try {
        const next = await getApi().selectProviderProfile(role, profileId);
        onSnapshotChange(next);
        setMessage(
          profileId
            ? t("settings.providers.toast.profileActivated")
            : t("settings.providers.toast.roleDisabled"),
        );
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t("settings.providers.toast.selectFailed"));
      }
    });
  }

  function handleDeleteProfile(id: string) {
    void run(t("settings.providers.busy.deleting"), async () => {
      try {
        const next = await getApi().deleteProviderProfile(id);
        onSnapshotChange(next);
        setActiveKeyDrawerId((current) => (current === id ? null : current));
        setMessage(t("settings.providers.toast.profileDeleted"));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t("settings.providers.toast.deleteFailed"));
      }
    });
  }

  async function handleSaveCredential(id: string, value: string) {
    await run(t("settings.providers.busy.savingKey"), async () => {
      try {
        const next = await getApi().setProviderProfileCredential(id, value);
        onSnapshotChange(next);
        setMessage(t("settings.providers.toast.keySaved"));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t("settings.providers.toast.keySaveFailed"));
      }
    });
  }

  async function handleDeleteCredential(id: string) {
    await run(t("settings.providers.busy.removingKey"), async () => {
      try {
        const next = await getApi().deleteProviderProfileCredential(id);
        onSnapshotChange(next);
        setMessage(t("settings.providers.toast.keyRemoved"));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t("settings.providers.toast.keyRemoveFailed"));
      }
    });
  }

  async function handleModalSave(input: ProviderConfigurationSaveInput) {
    const { isEditing, activatedRoles } = input;
    let failure: unknown;
    let failed = false;
    await run(
      isEditing ? t("settings.providers.busy.updating") : t("settings.providers.busy.creating"),
      async () => {
        try {
          const nextSnapshot = await getApi().saveProviderConfiguration(input);
          setMessage(
            isEditing
              ? t("settings.providers.toast.updated")
              : activatedRoles.length > 0
                ? t("settings.providers.toast.createdActivated")
                : t("settings.providers.toast.createdSaved"),
          );
          onSnapshotChange(nextSnapshot);
        } catch (error) {
          failed = true;
          failure = error;
          throw error;
        }
      },
    );
    // `run` owns the page-level error state and deliberately swallows errors;
    // reject this modal action as well so the modal remains open and renders it.
    if (failed) throw failure;
  }

  async function handleModalTest(
    input: ProviderConfigurationSaveInput,
  ): Promise<ProviderConfigurationTestResult> {
    return getApi().testProviderConfiguration(input);
  }

  async function handleModalBeginTranscriptionTest(
    input: ProviderConfigurationSaveInput,
  ): Promise<{ readonly sessionId: string }> {
    return getApi().beginProviderTranscriptionTest(input);
  }

  async function handleModalFinishTranscriptionTest(
    sessionId: string,
  ): Promise<ProviderConfigurationTestResult> {
    return getApi().finishProviderTranscriptionTest(sessionId);
  }

  async function handleModalCancelTranscriptionTest(sessionId?: string): Promise<void> {
    await getApi().cancelProviderTranscriptionTest(sessionId);
  }

  const editingInUse = editingProfile !== null
    && Object.values(snapshot?.selections ?? {}).includes(editingProfile.id);
  const nothingConnected = snapshot !== null && !loadError && snapshot.profiles.length === 0;

  return (
    <div className="cc-stack">
      {nothingConnected ? (
        <ProviderQuickStart disabled={Boolean(busy)} onPick={handleOpenCreate} />
      ) : (
        <>
          <ProviderRoleOverview
            snapshot={snapshot}
            loading={loading}
            loadError={loadError}
            onRetryLoad={onRetryLoad}
            busy={busy}
            onSelectRole={handleSelectRole}
            onOpenCreate={handleOpenCreate}
            onOpenKeyDrawer={handleRequestKeyDrawer}
          />

          {!loadError && (
            <ProviderLibrary
              snapshot={snapshot}
              loading={loading}
              busy={busy}
              activeKeyDrawerId={activeKeyDrawerId}
              onActiveKeyDrawerIdChange={setActiveKeyDrawerId}
              onOpenCreate={handleOpenCreate}
              onOpenEdit={handleOpenEdit}
              onDeleteProfile={handleDeleteProfile}
              onSaveCredential={handleSaveCredential}
              onDeleteCredential={handleDeleteCredential}
            />
          )}
        </>
      )}

      <ProviderModal
        isOpen={modalOpen}
        editingProfile={editingProfile}
        editingInUse={editingInUse}
        initialPresetId={initialPresetId}
        presets={snapshot?.presets}
        busy={busy}
        onClose={() => setModalOpen(false)}
        onSave={handleModalSave}
        onTest={handleModalTest}
        onBeginTranscriptionTest={handleModalBeginTranscriptionTest}
        onFinishTranscriptionTest={handleModalFinishTranscriptionTest}
        onCancelTranscriptionTest={handleModalCancelTranscriptionTest}
        onPlayPreview={(bytes, mimeType) => getApi().playProviderPreview(bytes, mimeType)}
        onOpenKeyPage={(presetId) => getApi().openProviderKeyPage(presetId)}
        onStopPreview={() => getApi().stopProviderPreview()}
      />
    </div>
  );
}
