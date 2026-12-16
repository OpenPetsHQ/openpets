import type { IpcRenderer } from "electron";
import { escapeHtml, renderMarkdown } from "../../pets/pet-chat-markdown.js";
import {
  deriveFullPanelVoiceAction,
  deriveTalkButtonPresentation,
  shouldAcceptConversationSnapshot,
  shouldAcceptTalkSnapshot,
  shouldShowPromptSuggestions,
  transitionChatDraft,
  type ChatDraftState,
  type ChatDraftTransition,
  type ConversationSnapshotOrder,
  type TalkSnapshotOrder,
} from "../../pets/pet-chat-view-state.js";
import {
  buildCompactComposerDom,
  buildFullChatPanelDom,
  composerStylesText,
} from "./chat-panel-dom.js";
import {
  createInitialConversationSnapshot,
  createInitialVoiceSnapshot,
  formatVoiceStatusText,
  isValidConversationSnapshot,
  isValidVoiceSnapshot,
  renderChatVoiceControls,
  updateOnPetTalkButton,
  type ConversationSnapshot,
  type DefaultPetCarrierState,
  type VoiceSnapshot,
} from "./chat-voice-controls.js";

const defaultPromptSuggestions = [
  "What can you do?",
  "Check system status",
  "Summarize activity",
];

const validCarrierStates = new Set<DefaultPetCarrierState>([
  "collapsed",
  "compact-chat",
  "expanded-chat",
  "expanded-check-in",
  "expanded-session",
]);

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export interface DefaultPetChatCheckInBridge {
  renderCheckIn(): void;
  closePanel(): void;
  onCarrierCollapsed(): void;
}

export interface DefaultPetChatController {
  refreshTalkButton(): void;
}

/**
 * Installs the default pet's compact composer and attached assistant chat panel,
 * synchronized with carrier panel state and manager check-in overlay transitions.
 */
export function installDefaultPetChat(options: {
  readonly ipcRenderer: IpcRenderer;
  readonly carrierStateRef: { current: DefaultPetCarrierState };
  readonly getCheckInBridge: () => DefaultPetChatCheckInBridge;
}): DefaultPetChatController {
  const { ipcRenderer, carrierStateRef, getCheckInBridge } = options;

  let latestVoiceSnapshot: VoiceSnapshot = createInitialVoiceSnapshot();
  if (document.documentElement?.dataset?.petRole !== "default") {
    return {
      refreshTalkButton: () => updateOnPetTalkButton(latestVoiceSnapshot),
    };
  }

  let conversationSnapshot: ConversationSnapshot = createInitialConversationSnapshot();
  let voiceSnapshot: VoiceSnapshot = createInitialVoiceSnapshot();
  let conversationOrder: ConversationSnapshotOrder = { sequence: -1, revision: -1 };
  let voiceOrder: TalkSnapshotOrder = { sessionId: -1, sequence: -1 };
  let draftState: ChatDraftState = { draft: "", expanded: false, compactOpen: false };
  let errorToastTimer: ReturnType<typeof setTimeout> | null = null;
  let userScrolledUp = false;
  let latestPanelStateSequence = -1;

  const updateDraftState = (transition: ChatDraftTransition): void => {
    draftState = transitionChatDraft(draftState, transition);
  };

  const compact = buildCompactComposerDom();
  const panel = buildFullChatPanelDom();

  const composerStyle = document.createElement("style");
  composerStyle.setAttribute("data-openpets-composer-styles", "true");
  composerStyle.textContent = composerStylesText;
  const styleTarget = document.head || document.documentElement || document.body;
  if (styleTarget && typeof styleTarget.appendChild === "function") {
    styleTarget.appendChild(composerStyle);
  }

  if (typeof ResizeObserver !== "undefined") {
    const panelResizeObserver = new ResizeObserver((entries) => {
      if (!draftState.expanded) return;
      for (const entry of entries) {
        if (entry.target === panel.panelEl) {
          const height = Math.round(
            entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect?.height ?? panel.panelEl.offsetHeight,
          );
          if (height > 0) {
            ipcRenderer.send("openpets:default-pet-chat-panel-resize", height);
          }
        }
      }
    });
    panelResizeObserver.observe(panel.panelEl);
  }

  const showErrorToast = (msg: string | null): void => {
    if (errorToastTimer) clearTimeout(errorToastTimer);
    if (msg) {
      panel.errorText.textContent = msg;
      panel.errorBanner.style.display = "flex";
      compact.compactError.textContent = msg;
      compact.compactError.style.display = "block";
      errorToastTimer = setTimeout(() => {
        panel.errorBanner.style.display = "none";
        compact.compactError.style.display = "none";
      }, 6000);
    } else {
      panel.errorBanner.style.display = "none";
      compact.compactError.style.display = "none";
    }
  };

  const autoResizeInput = (): void => {
    panel.input.style.height = "auto";
    panel.input.style.height = `${Math.min(96, Math.max(36, panel.input.scrollHeight))}px`;
  };

  const autoResizeCompactInput = (): void => {
    compact.compactInput.style.height = "auto";
    // The renderer stylesheet owns the compact geometry contract's max-height;
    // leave the inline height unconstrained so CSS and the Linux input shape
    // cannot drift apart when multiline content grows.
    compact.compactInput.style.height = `${Math.max(28, compact.compactInput.scrollHeight)}px`;
  };

  const updateSendButtonState = (): void => {
    const text = panel.input.value.trim();
    const isBusy = conversationSnapshot.activity !== "idle";
    panel.sendBtn.disabled = text.length === 0 || isBusy;
    panel.sendBtn.style.display = isBusy ? "none" : "flex";
    panel.cancelTurnBtn.style.display = isBusy ? "flex" : "none";
  };

  const updateCompactSendButtonState = (): void => {
    const text = compact.compactInput.value.trim();
    const isBusy = conversationSnapshot.activity !== "idle";
    compact.compactSendBtn.disabled = text.length === 0 || isBusy;
    compact.compactSendBtn.style.display = isBusy ? "none" : "flex";
    compact.compactCancelBtn.style.display = isBusy ? "flex" : "none";
  };

  const setCompactOpen = (open: boolean): void => {
    const nextOpen = Boolean(open);
    if (draftState.compactOpen === nextOpen) return;
    updateDraftState({ type: "compact-changed", compactOpen: nextOpen });
    document.documentElement.dataset.compactComposerOpen = draftState.compactOpen ? "true" : "false";
    if (draftState.compactOpen) {
      compact.compactInput.value = draftState.draft;
      autoResizeCompactInput();
      updateCompactSendButtonState();
      setTimeout(() => compact.compactInput.focus(), 30);
    }
    ipcRenderer.send(
      draftState.compactOpen ? "openpets:default-pet-chat-compact-open" : "openpets:default-pet-chat-compact-close",
    );
  };

  const renderStatus = (): void => {
    const act = conversationSnapshot.activity;
    const isBusy = act !== "idle";
    const activeAction = (conversationSnapshot.items || []).find((item) => (
      item.kind === "action"
      && item.toolName === conversationSnapshot.activeToolName
      && (item.status === "pending" || item.status === "running")
    ));
    const activeLabel = activeAction?.kind === "action" && typeof activeAction.label === "string"
      ? activeAction.label
      : undefined;

    if (isBusy) {
      compact.compactStatusDot.style.display = "inline-block";
      compact.compactLabel.textContent = act === "thinking"
        ? "Thinking..."
        : act === "acting"
          ? (activeLabel ? `Doing: ${activeLabel}` : "Acting...")
          : "Responding...";
    } else {
      compact.compactStatusDot.style.display = "none";
      compact.compactLabel.textContent = "Chat";
    }

    panel.statusPill.className = "chat-status-pill";
    if (act === "thinking") {
      panel.statusPill.classList.add("is-thinking");
      panel.statusText.textContent = "Thinking...";
    } else if (act === "acting") {
      panel.statusPill.classList.add("is-acting");
      panel.statusText.textContent = activeLabel ? `Doing: ${activeLabel}` : "Acting...";
    } else if (act === "responding") {
      panel.statusPill.classList.add("is-responding");
      panel.statusText.textContent = "Responding...";
    } else if (voiceSnapshot.status !== "idle" && voiceSnapshot.status !== "ended") {
      panel.statusPill.classList.add("is-voice");
      panel.statusText.textContent = formatVoiceStatusText(voiceSnapshot);
    } else {
      panel.statusText.textContent = "Ready";
    }
  };

  const renderTranscript = (): void => {
    const items = conversationSnapshot.items || [];
    if (items.length === 0) {
      panel.transcript.innerHTML = `
        <div class="chat-empty">
          <div class="chat-empty-icon" aria-hidden="true">🐾</div>
          <div class="chat-empty-title">Hi, how can I help?</div>
          <div class="chat-empty-subtitle">Ask questions, generate actions, or start a voice conversation.</div>
        </div>
      `;
    } else {
      const parts: string[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === "message") {
          const isUser = item.role === "user";
          const isLast = i === items.length - 1;
          const showCursor = !isUser && (item.partial || (isLast && conversationSnapshot.activity === "responding"));
          const bubbleContent = isUser ? escapeHtml(item.text) : renderMarkdown(item.text);
          const cursorHtml = showCursor ? '<span class="chat-typing-cursor" aria-hidden="true"></span>' : "";
          parts.push(`
            <div class="chat-msg ${isUser ? "is-user" : "is-assistant"}" data-msg-id="${escapeHtml(item.id)}">
              <div class="chat-msg-bubble">${bubbleContent}${cursorHtml}</div>
            </div>
          `);
        } else if (item.kind === "action") {
          const statusClass = `is-${item.status}`;
          parts.push(`
            <div class="chat-action-card" data-action-id="${escapeHtml(item.id)}">
              <div class="chat-action-left">
                <svg class="chat-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                <span class="chat-action-name">${escapeHtml(item.label || "Capability action")}</span>
              </div>
              <span class="chat-action-badge ${statusClass}">${escapeHtml(item.status)}</span>
            </div>
          `);
        }
      }
      panel.transcript.innerHTML = parts.join("");
    }

    if (!userScrolledUp) {
      panel.transcript.scrollTop = panel.transcript.scrollHeight;
    }
  };

  const renderSuggestions = (): void => {
    if (shouldShowPromptSuggestions(conversationSnapshot, defaultPromptSuggestions.length)) {
      panel.suggestions.style.display = "flex";
      panel.suggestions.innerHTML = defaultPromptSuggestions
        .slice(0, 3)
        .map((suggestion) => `
          <button type="button" class="chat-chip" data-suggestion="${escapeHtml(suggestion)}">${escapeHtml(suggestion)}</button>
        `)
        .join("");
    } else {
      panel.suggestions.style.display = "none";
      panel.suggestions.innerHTML = "";
    }
  };

  const renderAll = (): void => {
    renderStatus();
    renderChatVoiceControls({
      ipcRenderer,
      voiceSnapshot,
      voiceBtn: panel.voiceBtn,
      voiceBtnLabel: panel.voiceBtnLabel,
      voiceBanner: panel.voiceBanner,
      voiceBannerText: panel.voiceBannerText,
      voiceBannerActions: panel.voiceBannerActions,
    });
    // Suggestions change the transcript's height; lay them out before the
    // transcript pins itself to the newest message.
    renderSuggestions();
    renderTranscript();
    updateSendButtonState();
    updateCompactSendButtonState();
    updateOnPetTalkButton(voiceSnapshot);
  };

  const applyConversationSnapshot = (snapshot: unknown): boolean => {
    if (!isValidConversationSnapshot(snapshot)) return false;
    const order: ConversationSnapshotOrder = {
      sequence: snapshot.lastSequence,
      revision: snapshot.revision,
    };
    if (!shouldAcceptConversationSnapshot(conversationOrder, snapshot)) return false;
    conversationOrder = order;
    conversationSnapshot = snapshot;
    renderAll();
    return true;
  };

  const applyVoiceSnapshot = (snapshot: unknown, sequence = 0): boolean => {
    if (!isValidVoiceSnapshot(snapshot)) return false;
    const order: TalkSnapshotOrder = { sessionId: snapshot.sessionId, sequence };
    if (!shouldAcceptTalkSnapshot(voiceOrder, order.sessionId, order.sequence)) return false;
    voiceOrder = order;
    voiceSnapshot = snapshot;
    latestVoiceSnapshot = snapshot;
    renderAll();
    return true;
  };

  const sendMessage = (textToSend?: string): void => {
    const text = (textToSend ?? panel.input.value).trim();
    if (!text) return;
    panel.input.value = "";
    compact.compactInput.value = "";
    updateDraftState({ type: "draft-changed", draft: "" });
    autoResizeInput();
    autoResizeCompactInput();
    updateSendButtonState();
    updateCompactSendButtonState();
    userScrolledUp = false;

    void ipcRenderer.invoke("openpets:default-pet-chat-send-message", text).catch((err: unknown) => {
      const msg = err instanceof Error && err.message ? err.message : "Failed to send message";
      showErrorToast(msg);
    });
  };

  const sendCompactMessage = (textToSend?: string): void => {
    const text = (textToSend ?? compact.compactInput.value).trim();
    if (!text) return;
    compact.compactInput.value = "";
    panel.input.value = "";
    updateDraftState({ type: "draft-changed", draft: "" });
    autoResizeCompactInput();
    autoResizeInput();
    updateCompactSendButtonState();
    updateSendButtonState();
    setCompactOpen(false);
    userScrolledUp = false;

    void ipcRenderer.invoke("openpets:default-pet-chat-send-message", text).catch((err: unknown) => {
      const msg = err instanceof Error && err.message ? err.message : "Failed to send message";
      showErrorToast(msg);
    });
  };

  panel.transcript.addEventListener("scroll", () => {
    userScrolledUp =
      panel.transcript.scrollTop + panel.transcript.clientHeight < panel.transcript.scrollHeight - 35;
  }, { passive: true });

  panel.suggestions.addEventListener("click", (event) => {
    const target = event.target;
    const chip = target instanceof Element ? target.closest<HTMLElement>("[data-suggestion]") : null;
    if (!chip) return;
    const text = chip.dataset.suggestion;
    if (!text) return;
    panel.input.value = text;
    compact.compactInput.value = text;
    updateDraftState({ type: "draft-changed", draft: text });
    autoResizeInput();
    autoResizeCompactInput();
    updateSendButtonState();
    updateCompactSendButtonState();
    sendMessage(text);
  });

  compact.compactInput.addEventListener("input", () => {
    updateDraftState({ type: "draft-changed", draft: compact.compactInput.value });
    panel.input.value = draftState.draft;
    autoResizeCompactInput();
    autoResizeInput();
    updateCompactSendButtonState();
    updateSendButtonState();
  });

  compact.compactInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendCompactMessage();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setCompactOpen(false);
    }
  });

  compact.compactForm.addEventListener("submit", (event) => {
    event.preventDefault();
    sendCompactMessage();
  });

  compact.compactCancelBtn.addEventListener("click", () => {
    void ipcRenderer.invoke("openpets:default-pet-chat-cancel-turn").catch(() => undefined);
  });

  compact.compactOpenChatBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    updateDraftState({ type: "draft-changed", draft: compact.compactInput.value });
    setCompactOpen(false);
    ipcRenderer.send("openpets:default-pet-chat-expand");
  });

  compact.compactCloseBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    updateDraftState({ type: "draft-changed", draft: compact.compactInput.value });
    setCompactOpen(false);
  });

  panel.input.addEventListener("input", () => {
    updateDraftState({ type: "draft-changed", draft: panel.input.value });
    compact.compactInput.value = draftState.draft;
    autoResizeInput();
    autoResizeCompactInput();
    updateSendButtonState();
    updateCompactSendButtonState();
  });

  panel.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    } else if (event.key === "Escape") {
      event.preventDefault();
      updateDraftState({ type: "draft-changed", draft: panel.input.value });
      ipcRenderer.send("openpets:default-pet-chat-collapse");
    }
  });

  panel.composer.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage();
  });

  panel.cancelTurnBtn.addEventListener("click", () => {
    void ipcRenderer.invoke("openpets:default-pet-chat-cancel-turn").catch(() => undefined);
  });

  panel.voiceBtn.addEventListener("click", () => {
    const action = deriveFullPanelVoiceAction(voiceSnapshot);
    if (action === "start") {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-start").catch((err: unknown) => {
        const msg = err instanceof Error && err.message ? err.message : "Failed to start voice";
        showErrorToast(msg);
      });
    } else if (action === "retry") {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-retry").catch(() => undefined);
    } else if (action === "unmute") {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-unmute").catch(() => undefined);
    } else {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-mute").catch(() => undefined);
    }
  });

  panel.closeBtn.addEventListener("click", () => {
    updateDraftState({ type: "draft-changed", draft: panel.input.value });
    ipcRenderer.send("openpets:default-pet-chat-collapse");
  });

  panel.errorDismiss.addEventListener("click", () => {
    showErrorToast(null);
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    const talkButton = target instanceof Element ? target.closest("[data-openpets-talk-button]") : null;
    if (!talkButton) return;
    event.preventDefault();
    event.stopPropagation();
    const presentation = deriveTalkButtonPresentation(latestVoiceSnapshot);
    if (!presentation.disabled) {
      void ipcRenderer.invoke("openpets:default-pet-chat-voice-toggle").catch(() => undefined);
    }
  }, true);

  document.addEventListener("click", (event) => {
    const target = event.target;
    const launcher = target instanceof Element ? target.closest("[data-openpets-companion-launcher]") : null;
    if (!launcher || launcher.closest("[data-openpets-check-in-button]")) return;
    event.preventDefault();
    event.stopPropagation();
    if (draftState.expanded) {
      updateDraftState({ type: "draft-changed", draft: panel.input.value });
      ipcRenderer.send("openpets:default-pet-chat-collapse");
    } else {
      setCompactOpen(!draftState.compactOpen);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (document.documentElement.dataset.checkInExpanded === "true") {
      getCheckInBridge().closePanel();
      return;
    }
    if (draftState.expanded) {
      updateDraftState({ type: "draft-changed", draft: panel.input.value });
      ipcRenderer.send("openpets:default-pet-chat-collapse");
    } else if (draftState.compactOpen) {
      setCompactOpen(false);
    }
  });

  const handleCarrierPanelState = (payload: unknown): void => {
    const obj = isObjectRecord(payload) ? payload : null;
    const rawState = obj && typeof obj.state === "string"
      ? obj.state
      : (typeof payload === "string" ? payload : null);
    if (!rawState || !validCarrierStates.has(rawState as DefaultPetCarrierState)) return;
    const nextState = rawState as DefaultPetCarrierState;

    if (obj && typeof obj.sequence === "number" && Number.isFinite(obj.sequence)) {
      if (obj.sequence < latestPanelStateSequence) return;
      latestPanelStateSequence = obj.sequence;
    } else if (latestPanelStateSequence >= 0) {
      return;
    } else {
      latestPanelStateSequence = 0;
    }

    carrierStateRef.current = nextState;
    if (nextState === "expanded-check-in") {
      document.documentElement.dataset.chatExpanded = "false";
      document.documentElement.dataset.checkInExpanded = "true";
      document.documentElement.dataset.compactComposerOpen = "false";
      updateDraftState({ type: "expanded-changed", expanded: false });
      updateDraftState({ type: "compact-changed", compactOpen: false });
      getCheckInBridge().renderCheckIn();
    } else if (nextState === "expanded-chat") {
      document.documentElement.dataset.checkInExpanded = "false";
      document.documentElement.dataset.chatExpanded = "true";
      document.documentElement.dataset.compactComposerOpen = "false";
      updateDraftState({ type: "expanded-changed", expanded: true });
      updateDraftState({ type: "compact-changed", compactOpen: false });
      panel.input.value = draftState.draft;
      compact.compactInput.value = draftState.draft;
      autoResizeInput();
      autoResizeCompactInput();
      renderAll();
      if (typeof panel.panelEl.offsetHeight === "number" && panel.panelEl.offsetHeight > 0) {
        ipcRenderer.send("openpets:default-pet-chat-panel-resize", Math.round(panel.panelEl.offsetHeight));
      }
    } else if (nextState === "expanded-session") {
      // The practice session overlay owns the carrier; every chat surface closes.
      document.documentElement.dataset.checkInExpanded = "false";
      document.documentElement.dataset.chatExpanded = "false";
      document.documentElement.dataset.compactComposerOpen = "false";
      updateDraftState({ type: "expanded-changed", expanded: false });
      updateDraftState({ type: "compact-changed", compactOpen: false });
      getCheckInBridge().onCarrierCollapsed();
    } else if (nextState === "compact-chat") {
      document.documentElement.dataset.checkInExpanded = "false";
      document.documentElement.dataset.chatExpanded = "false";
      document.documentElement.dataset.compactComposerOpen = "true";
      updateDraftState({ type: "compact-changed", compactOpen: true });
      updateDraftState({ type: "expanded-changed", expanded: false });
      compact.compactInput.value = draftState.draft;
      autoResizeCompactInput();
      updateCompactSendButtonState();
      getCheckInBridge().onCarrierCollapsed();
    } else if (nextState === "collapsed") {
      document.documentElement.dataset.checkInExpanded = "false";
      document.documentElement.dataset.chatExpanded = "false";
      document.documentElement.dataset.compactComposerOpen = "false";
      updateDraftState({ type: "compact-changed", compactOpen: false });
      updateDraftState({ type: "expanded-changed", expanded: false });
      getCheckInBridge().onCarrierCollapsed();
    }
  };

  ipcRenderer.on("openpets:default-pet-panel-state", (_event, payload: unknown) => {
    handleCarrierPanelState(payload);
  });

  ipcRenderer.on("openpets:default-pet-chat-expansion-changed", (_event, expanded: unknown) => {
    if (!expanded) {
      carrierStateRef.current = "collapsed";
      document.documentElement.dataset.chatExpanded = "false";
      document.documentElement.dataset.checkInExpanded = "false";
      getCheckInBridge().onCarrierCollapsed();
      updateDraftState({ type: "expanded-changed", expanded: false });
      updateDraftState({ type: "draft-changed", draft: panel.input.value });
      renderAll();
      return;
    }
    if (carrierStateRef.current === "expanded-check-in" || document.documentElement.dataset.checkInExpanded === "true") {
      document.documentElement.dataset.chatExpanded = "false";
      return;
    }
    const wasExpanded = draftState.expanded;
    updateDraftState({ type: "expanded-changed", expanded: Boolean(expanded) });
    document.documentElement.dataset.chatExpanded = draftState.expanded ? "true" : "false";
    if (draftState.expanded) {
      setCompactOpen(false);
      panel.input.value = draftState.draft;
      compact.compactInput.value = draftState.draft;
      autoResizeInput();
      autoResizeCompactInput();
      renderAll();
      setTimeout(() => panel.input.focus(), 60);
      if (typeof panel.panelEl.offsetHeight === "number" && panel.panelEl.offsetHeight > 0) {
        ipcRenderer.send("openpets:default-pet-chat-panel-resize", Math.round(panel.panelEl.offsetHeight));
      }
    } else {
      if (wasExpanded) {
        updateDraftState({ type: "draft-changed", draft: panel.input.value });
      }
      renderAll();
    }
  });

  ipcRenderer.on("openpets:default-pet-chat-compact-changed", (_event, open: unknown) => {
    const nextOpen = Boolean(open);
    if (draftState.compactOpen === nextOpen) return;
    updateDraftState({ type: "compact-changed", compactOpen: nextOpen });
    document.documentElement.dataset.compactComposerOpen = nextOpen ? "true" : "false";
    if (nextOpen) {
      compact.compactInput.value = draftState.draft;
      autoResizeCompactInput();
      updateCompactSendButtonState();
      setTimeout(() => compact.compactInput.focus(), 30);
    }
  });

  ipcRenderer.on("openpets:default-pet-chat-event", (_event, payload: unknown) => {
    if (!isObjectRecord(payload)) return;
    if (payload.type === "snapshot" && payload.snapshot) {
      applyConversationSnapshot(payload.snapshot);
    }
  });

  ipcRenderer.on("openpets:default-pet-chat-voice-event", (_event, payload: unknown) => {
    if (!isObjectRecord(payload)) return;
    if (payload.type === "snapshot" && payload.snapshot) {
      applyVoiceSnapshot(payload.snapshot, typeof payload.sequence === "number" ? payload.sequence : 0);
    }
  });

  // Only the bound primary companion window owns Pet Assistant chat/voice.
  // Secondary companion windows stay quiet until promoted and bound by main.
  void ipcRenderer
    .invoke("openpets:default-pet-chat-is-bound")
    .then((bound: unknown) => {
      if (!bound) return;
      void ipcRenderer.invoke("openpets:default-pet-chat-get-snapshot")
        .then((snap: unknown) => {
          if (snap) applyConversationSnapshot(snap);
        })
        .catch(() => undefined);

      void ipcRenderer.invoke("openpets:default-pet-chat-get-voice-snapshot")
        .then((snap: unknown) => {
          if (snap) applyVoiceSnapshot(snap, 0);
        })
        .catch(() => undefined);
    })
    .catch(() => undefined);

  void ipcRenderer
    .invoke("openpets:default-pet-panel-get-state")
    .then((state: unknown) => {
      handleCarrierPanelState(state);
    })
    .catch(() => undefined);

  renderAll();

  return {
    refreshTalkButton: () => updateOnPetTalkButton(latestVoiceSnapshot),
  };
}
