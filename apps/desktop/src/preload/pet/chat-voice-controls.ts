import type { IpcRenderer } from "electron";
import {
  deriveTalkButtonPresentation,
  type TalkSnapshot,
} from "../../pets/pet-chat-view-state.js";

export type ConversationActivity = "idle" | "thinking" | "acting" | "responding";

export type VoiceStatus = "idle" | "active" | "paused" | "ending" | "ended";

export interface ConversationMessageItem {
  readonly kind: "message";
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly partial?: boolean;
}

export interface ConversationActionItem {
  readonly kind: "action";
  readonly id: string;
  readonly label?: string;
  readonly toolName?: string;
  readonly status: string;
}

export type ConversationItem = ConversationMessageItem | ConversationActionItem;

export interface ConversationSnapshot {
  readonly conversationId: string;
  readonly items: readonly ConversationItem[];
  readonly activity: ConversationActivity;
  readonly activeToolName?: string;
  readonly lastSequence: number;
  readonly revision: number;
}

export interface VoiceSnapshot extends TalkSnapshot {
  readonly sessionId: number;
  readonly status: VoiceStatus | string;
  readonly activity: string | null;
  readonly muted: boolean;
  readonly conversationId: string;
  readonly generation: number;
  readonly turnId: string | null;
  readonly userTranscript: string | null;
  readonly assistantTranscript: string | null;
  readonly interruptionCount: number;
  readonly error: { readonly message?: string } | null;
  readonly shortcut: string | null;
  readonly shortcutStatus: string;
  readonly shortcutReason: string | null;
}

export type DefaultPetCarrierState =
  | "collapsed"
  | "compact-chat"
  | "expanded-chat"
  | "expanded-check-in"
  | "expanded-session";

export function createInitialConversationSnapshot(): ConversationSnapshot {
  return {
    conversationId: "pet-assistant",
    items: [],
    activity: "idle",
    lastSequence: 0,
    revision: 0,
  };
}

export function createInitialVoiceSnapshot(): VoiceSnapshot {
  return {
    sessionId: 0,
    status: "idle",
    activity: null,
    muted: false,
    conversationId: "pet-assistant",
    generation: 0,
    turnId: null,
    userTranscript: null,
    assistantTranscript: null,
    interruptionCount: 0,
    error: null,
    shortcut: null,
    shortcutStatus: "unregistered",
    shortcutReason: null,
  };
}

export function isValidConversationSnapshot(value: unknown): value is ConversationSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.lastSequence === "number" && typeof candidate.revision === "number";
}

export function isValidVoiceSnapshot(value: unknown): value is VoiceSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.sessionId === "number"
    && typeof candidate.status === "string"
    && typeof candidate.muted === "boolean"
  );
}

/** Updates the on-pet Talk launcher button state to reflect the current voice snapshot. */
export function updateOnPetTalkButton(snapshot: VoiceSnapshot): void {
  const talkBtn = document.querySelector<HTMLButtonElement>("[data-openpets-talk-button]");
  if (!talkBtn) return;
  const presentation = deriveTalkButtonPresentation(snapshot);
  talkBtn.classList.toggle("is-active", presentation.active);
  talkBtn.classList.toggle("is-processing", presentation.processing);
  talkBtn.disabled = presentation.disabled;
  if (presentation.disabled) {
    talkBtn.setAttribute("disabled", "true");
    talkBtn.setAttribute("aria-disabled", "true");
  } else if (typeof talkBtn.removeAttribute === "function") {
    talkBtn.removeAttribute("disabled");
    talkBtn.removeAttribute("aria-disabled");
  }
  talkBtn.setAttribute("aria-label", presentation.ariaLabel);
  talkBtn.setAttribute("title", presentation.title);
}

/** Renders the voice banner, button labels, and inline Mute/Retry/Interrupt/End actions. */
export function renderChatVoiceControls(options: {
  readonly ipcRenderer: IpcRenderer;
  readonly voiceSnapshot: VoiceSnapshot;
  readonly voiceBtn: HTMLButtonElement;
  readonly voiceBtnLabel: HTMLElement;
  readonly voiceBanner: HTMLElement;
  readonly voiceBannerText: HTMLElement;
  readonly voiceBannerActions: HTMLElement;
}): void {
  const {
    ipcRenderer,
    voiceSnapshot,
    voiceBtn,
    voiceBtnLabel,
    voiceBanner,
    voiceBannerText,
    voiceBannerActions,
  } = options;
  const status = voiceSnapshot.status;
  const activity = voiceSnapshot.activity;
  const isMuted = voiceSnapshot.muted;
  const isEnded = status === "idle" || status === "ended";

  voiceBtn.className = "chat-voice-btn";
  if (!isEnded) {
    voiceBtn.classList.add("is-active");
    if (isMuted) voiceBtn.classList.add("is-muted");
  }

  if (isEnded) {
    voiceBtnLabel.textContent = "Talk";
    voiceBanner.style.display = "none";
    return;
  }

  voiceBtnLabel.textContent = status === "paused"
    ? "Retry"
    : isMuted
      ? "Unmute"
      : activity === "listening"
        ? "Listening"
        : activity === "thinking"
          ? "Thinking"
          : activity === "acting"
            ? "Acting"
            : activity === "speaking"
              ? "Speaking"
              : "Active";
  voiceBanner.style.display = "flex";

  if (status === "paused") {
    voiceBannerText.textContent = voiceSnapshot.error?.message || "Voice paused";
  } else if (activity === "listening") {
    voiceBannerText.textContent = isMuted ? "Microphone is muted" : "Listening to you...";
  } else if (activity === "thinking" || activity === "acting") {
    voiceBannerText.textContent = "Thinking...";
  } else if (activity === "speaking") {
    voiceBannerText.textContent = "Speaking...";
  } else {
    voiceBannerText.textContent = "Voice connected";
  }

  voiceBannerActions.innerHTML = "";
  if (status === "paused") {
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "chat-voice-action-btn";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", () => {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-retry").catch(() => undefined);
    });
    voiceBannerActions.appendChild(retryBtn);
  } else if (status !== "ending") {
    const muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "chat-voice-action-btn";
    muteBtn.textContent = isMuted ? "Unmute" : "Mute";
    muteBtn.addEventListener("click", () => {
      if (isMuted) {
        void ipcRenderer.invoke("openpets:default-pet-chat-voice-unmute").catch(() => undefined);
      } else {
        void ipcRenderer.invoke("openpets:default-pet-chat-voice-mute").catch(() => undefined);
      }
    });
    voiceBannerActions.appendChild(muteBtn);

    if (activity === "speaking") {
      const interruptBtn = document.createElement("button");
      interruptBtn.type = "button";
      interruptBtn.className = "chat-voice-action-btn";
      interruptBtn.textContent = "Interrupt";
      interruptBtn.addEventListener("click", () => {
        void ipcRenderer.invoke("openpets:default-pet-chat-voice-interrupt").catch(() => undefined);
      });
      voiceBannerActions.appendChild(interruptBtn);
    }
  }

  if (status !== "ending") {
    const endBtn = document.createElement("button");
    endBtn.type = "button";
    endBtn.className = "chat-voice-action-btn is-end";
    endBtn.textContent = "End";
    endBtn.addEventListener("click", () => {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-end").catch(() => undefined);
    });
    voiceBannerActions.appendChild(endBtn);
  }
}

export function formatVoiceStatusText(voiceSnapshot: VoiceSnapshot): string {
  if (voiceSnapshot.muted) return "Muted";
  if (voiceSnapshot.activity === "listening") return "Listening...";
  if (voiceSnapshot.activity === "thinking") return "Thinking...";
  if (voiceSnapshot.activity === "acting") return "Acting...";
  if (voiceSnapshot.activity === "speaking") return "Speaking...";
  return "Voice active";
}
