import type { IpcRenderer } from "electron";
import type { DefaultPetCarrierState } from "./chat-voice-controls.js";

const validFeelings = ["good", "steady", "stretched", "struggling", "need_support"] as const;
type FeelingCode = typeof validFeelings[number];

interface FeelingConfig {
  readonly code: FeelingCode;
  readonly defaultLabel: string;
  readonly svg: string;
}

const feelingConfigs: readonly FeelingConfig[] = [
  {
    code: "good",
    defaultLabel: "Good",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
  },
  {
    code: "steady",
    defaultLabel: "Steady",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="8" y1="15" x2="16" y2="15"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
  },
  {
    code: "stretched",
    defaultLabel: "Stretched",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 15c1-1 2-1.5 4-1.5s3 .5 4 1.5"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
  },
  {
    code: "struggling",
    defaultLabel: "Struggling",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
  },
  {
    code: "need_support",
    defaultLabel: "Need support",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  },
];

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readPetCheckInPendingCount(snapshot: unknown): number {
  if (!isObjectRecord(snapshot)) return 0;
  const count = snapshot.pendingCount;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return 0;
  return count;
}

function readPetCheckInActiveItem(snapshot: unknown): Record<string, unknown> | null {
  if (!isObjectRecord(snapshot) || !isObjectRecord(snapshot.activeItem)) {
    return null;
  }
  return snapshot.activeItem;
}

function readPetCheckInCycleId(item: Record<string, unknown> | null): string | null {
  return item && typeof item.cycleId === "string" && item.cycleId.trim() ? item.cycleId : null;
}

function readPetCheckInSubmitBinding(item: Record<string, unknown> | null): {
  readonly scheduleId: string;
  readonly scheduleRevision: number;
  readonly cycleId: string;
} | null {
  if (!item) return null;
  if (typeof item.scheduleId !== "string" || !item.scheduleId.trim()) return null;
  if (typeof item.scheduleRevision !== "number" || !Number.isSafeInteger(item.scheduleRevision) || item.scheduleRevision < 0) {
    return null;
  }
  const cycleId = readPetCheckInCycleId(item);
  if (!cycleId) return null;
  return {
    scheduleId: item.scheduleId,
    scheduleRevision: item.scheduleRevision,
    cycleId,
  };
}

function readPetCheckInVisibilityText(item: Record<string, unknown> | null): string | null {
  const notice = item?.visibilityNotice;
  if (!isObjectRecord(notice)) return null;
  if (typeof notice.text !== "string" || !notice.text.trim()) return null;
  return notice.text;
}

function readPetCheckInInvokeError(err: unknown): string {
  if (!isObjectRecord(err) || typeof err.message !== "string" || !err.message.trim()) {
    return "Couldn't share this check-in.";
  }
  const parts = err.message.split(": ");
  const last = parts[parts.length - 1].trim();
  return last || "Couldn't share this check-in.";
}

function syncCheckInButtonPresentation(btn: HTMLElement, count: number): void {
  const label = count > 1 ? `Check-in, ${count} due` : "Check-in";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
  const badge = btn.querySelector(".openpets-check-in-badge");
  if (!badge) return;
  if (count > 1) {
    badge.textContent = String(count);
    badge.classList.add("is-visible");
    badge.setAttribute("aria-hidden", "false");
  } else {
    badge.textContent = "";
    badge.classList.remove("is-visible");
    badge.setAttribute("aria-hidden", "true");
  }
}

export interface PetCheckInController {
  updateButton(): void;
  closePanel(): void;
  renderCheckIn(): void;
  onCarrierCollapsed(): void;
}

/**
 * Installs the default pet's on-pet check-in launcher badge and modal check-in
 * overlay connected to the main check-in coordinator.
 */
export function installDefaultPetManagerCheckIn(options: {
  readonly ipcRenderer: IpcRenderer;
  readonly carrierStateRef: { current: DefaultPetCarrierState };
}): PetCheckInController {
  const { ipcRenderer, carrierStateRef } = options;

  if (document.documentElement?.dataset?.petRole !== "default") {
    return {
      updateButton: () => undefined,
      closePanel: () => undefined,
      renderCheckIn: () => undefined,
      onCarrierCollapsed: () => undefined,
    };
  }

  let currentSnapshot: unknown = null;
  let selectedFeeling: FeelingCode | null = null;
  let noteText = "";
  let isBusy = false;
  let formErrorMessage: string | null = null;
  let latestSnapshotSequence = -1;
  let queueTotal = 0;
  let queueCompleted = 0;
  let viewedCycleId: string | null = null;
  let sessionOpen = false;

  const updateButton = (): void => {
    const pendingCount = readPetCheckInPendingCount(currentSnapshot);
    const shouldShow = pendingCount > 0;
    let petButtons = document.querySelector(".openpets-pet-buttons");
    const existingButtons = document.querySelectorAll("[data-openpets-check-in-button]");
    for (let index = 1; index < existingButtons.length; index += 1) {
      existingButtons[index].remove();
    }
    const existingBtn = document.querySelector<HTMLElement>("[data-openpets-check-in-button]");

    if (!shouldShow) {
      if (existingBtn) existingBtn.remove();
      petButtons = document.querySelector(".openpets-pet-buttons");
      if (petButtons && petButtons.children.length === 0) {
        petButtons.remove();
      }
      return;
    }

    if (!petButtons) {
      const hitbox = document.querySelector(".pet-hitbox");
      if (!hitbox) return;
      petButtons = document.createElement("div");
      petButtons.className = "openpets-pet-buttons";
      const shell = hitbox.querySelector(".pet-shell");
      if (shell) hitbox.insertBefore(petButtons, shell);
      else hitbox.appendChild(petButtons);
    }

    if (!existingBtn) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "openpets-companion-launcher openpets-check-in-button";
      btn.dataset.openpetsCheckInButton = "true";
      btn.setAttribute("aria-label", "Check-in");
      btn.setAttribute("title", "Check-in");
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M8 12.5l2.5 2.5 5.5-5.5"></path>
        </svg>
        <span class="openpets-check-in-badge" aria-hidden="true"></span>
      `;
      petButtons.appendChild(btn);
      syncCheckInButtonPresentation(btn, pendingCount);
    } else {
      if (existingBtn.parentElement !== petButtons) {
        petButtons.appendChild(existingBtn);
      }
      syncCheckInButtonPresentation(existingBtn, pendingCount);
    }
  };

  const panelEl = document.createElement("div");
  panelEl.className = "openpets-check-in-panel";
  panelEl.setAttribute("role", "dialog");
  panelEl.setAttribute("aria-label", "Check-in");

  const headerEl = document.createElement("div");
  headerEl.className = "check-in-header";
  const headerLeftEl = document.createElement("div");
  headerLeftEl.className = "check-in-header-left";
  const titleRowEl = document.createElement("div");
  titleRowEl.className = "check-in-title-row";
  const titleEl = document.createElement("h3");
  titleEl.className = "check-in-title";
  titleEl.textContent = "Check-in";
  const progressEl = document.createElement("p");
  progressEl.className = "check-in-progress";
  progressEl.hidden = true;
  titleRowEl.appendChild(titleEl);
  titleRowEl.appendChild(progressEl);

  const introEl = document.createElement("p");
  introEl.className = "check-in-intro";
  introEl.hidden = true;
  headerLeftEl.appendChild(titleRowEl);
  headerLeftEl.appendChild(introEl);

  const closeBtnEl = document.createElement("button");
  closeBtnEl.type = "button";
  closeBtnEl.className = "check-in-close-btn";
  closeBtnEl.setAttribute("aria-label", "Close check-in");
  closeBtnEl.innerHTML = `
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18"/>
      <line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  `;
  headerEl.appendChild(headerLeftEl);
  headerEl.appendChild(closeBtnEl);
  panelEl.appendChild(headerEl);

  const bodyEl = document.createElement("div");
  bodyEl.className = "check-in-body";
  const errorBannerEl = document.createElement("div");
  errorBannerEl.className = "check-in-error-banner";
  errorBannerEl.style.display = "none";
  bodyEl.appendChild(errorBannerEl);

  const feelingsLabelEl = document.createElement("div");
  feelingsLabelEl.className = "check-in-label";
  feelingsLabelEl.textContent = "How are you feeling?";
  bodyEl.appendChild(feelingsLabelEl);

  const feelingsGridEl = document.createElement("div");
  feelingsGridEl.className = "check-in-feelings-grid";
  feelingsGridEl.setAttribute("role", "radiogroup");
  feelingsGridEl.setAttribute("aria-label", "How are you feeling?");

  const feelingButtonEls = new Map<FeelingCode, HTMLButtonElement>();
  for (const config of feelingConfigs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "check-in-feeling-btn";
    btn.dataset.code = config.code;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.innerHTML = `
      <div class="check-in-feeling-icon">${config.svg}</div>
      <span class="check-in-feeling-name">${config.defaultLabel}</span>
    `;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (isBusy) return;
      selectedFeeling = config.code;
      formErrorMessage = null;
      renderCheckIn();
    });
    feelingsGridEl.appendChild(btn);
    feelingButtonEls.set(config.code, btn);
  }
  bodyEl.appendChild(feelingsGridEl);

  const noteFieldEl = document.createElement("div");
  noteFieldEl.className = "check-in-note-field";
  const noteLabelRowEl = document.createElement("div");
  noteLabelRowEl.className = "check-in-label";
  noteLabelRowEl.innerHTML = `
    <span>Note</span>
    <span class="check-in-char-counter">0 / 500</span>
  `;
  const charCounterEl = noteLabelRowEl.querySelector(".check-in-char-counter");
  const textareaEl = document.createElement("textarea");
  textareaEl.className = "check-in-textarea";
  textareaEl.maxLength = 500;
  textareaEl.rows = 3;
  textareaEl.placeholder = "";
  textareaEl.addEventListener("input", () => {
    noteText = textareaEl.value;
    if (charCounterEl) {
      charCounterEl.textContent = `${textareaEl.value.length} / 500`;
    }
  });
  noteFieldEl.appendChild(noteLabelRowEl);
  noteFieldEl.appendChild(textareaEl);
  bodyEl.appendChild(noteFieldEl);

  const visibilityNoticeEl = document.createElement("div");
  visibilityNoticeEl.className = "check-in-visibility-notice";
  visibilityNoticeEl.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="16" x2="12" y2="12"/>
      <line x1="12" y1="8" x2="12.01" y2="8"/>
    </svg>
    <span class="check-in-visibility-text"></span>
  `;
  const visibilityTextEl = visibilityNoticeEl.querySelector(".check-in-visibility-text");
  bodyEl.appendChild(visibilityNoticeEl);
  panelEl.appendChild(bodyEl);

  const footerEl = document.createElement("div");
  footerEl.className = "check-in-footer";
  const submitBtnEl = document.createElement("button");
  submitBtnEl.type = "button";
  submitBtnEl.className = "check-in-submit-btn";
  submitBtnEl.disabled = true;
  submitBtnEl.innerHTML = "<span>Share</span>";
  footerEl.appendChild(submitBtnEl);
  panelEl.appendChild(footerEl);
  document.body.appendChild(panelEl);

  const resetFormFields = (): void => {
    selectedFeeling = null;
    noteText = "";
    textareaEl.value = "";
    if (charCounterEl) charCounterEl.textContent = "0 / 500";
  };

  const closeCheckIn = (): void => {
    void ipcRenderer.invoke("openpets:default-pet-check-in-close").catch(() => undefined);
    carrierStateRef.current = "collapsed";
    document.documentElement.dataset.checkInExpanded = "false";
    sessionOpen = false;
  };

  const beginCheckInSession = (): void => {
    if (sessionOpen) return;
    const item = readPetCheckInActiveItem(currentSnapshot);
    const cycleId = readPetCheckInCycleId(item);
    if (cycleId !== viewedCycleId) {
      resetFormFields();
      viewedCycleId = cycleId;
    }
    queueTotal = readPetCheckInPendingCount(currentSnapshot);
    queueCompleted = 0;
    formErrorMessage = null;
    sessionOpen = true;
  };

  function renderCheckIn(): void {
    const item = readPetCheckInActiveItem(currentSnapshot);
    const pendingCount = readPetCheckInPendingCount(currentSnapshot);
    if (sessionOpen && pendingCount <= 0 && !isBusy) {
      closeCheckIn();
      return;
    }
    const binding = readPetCheckInSubmitBinding(item);
    const visibilityText = readPetCheckInVisibilityText(item);
    const missingMessages: string[] = [];

    if (pendingCount > 0 && !item) {
      missingMessages.push("This check-in is missing its details.");
    }

    const title = item && typeof item.title === "string" ? item.title.trim() : "";
    if (title) {
      titleEl.textContent = title;
      panelEl.setAttribute("aria-label", title);
    } else {
      titleEl.textContent = "Check-in";
      panelEl.setAttribute("aria-label", "Check-in");
      if (item) missingMessages.push("This check-in is missing its schedule name.");
    }

    const introduction = item && typeof item.introduction === "string" ? item.introduction.trim() : "";
    if (introduction) {
      introEl.textContent = introduction;
      introEl.hidden = false;
    } else {
      introEl.textContent = "";
      introEl.hidden = true;
    }

    const showProgress = queueTotal > 1 && pendingCount > 0;
    if (showProgress) {
      progressEl.textContent = `${queueCompleted + 1} of ${queueTotal}`;
      progressEl.hidden = false;
    } else {
      progressEl.textContent = "";
      progressEl.hidden = true;
    }

    const notePlaceholder = item && typeof item.notePlaceholder === "string" ? item.notePlaceholder.trim() : "";
    textareaEl.placeholder = notePlaceholder;

    if (visibilityTextEl) {
      visibilityTextEl.textContent = visibilityText ?? "";
    }
    visibilityNoticeEl.hidden = !visibilityText;
    if (item && !visibilityText) {
      missingMessages.push("Check-in visibility details are unavailable.");
    }

    const itemLabels = item && isObjectRecord(item.labels) ? item.labels : null;
    for (const [code, btn] of feelingButtonEls.entries()) {
      const labelSpan = btn.querySelector(".check-in-feeling-name");
      const rawLabel = itemLabels ? itemLabels[code] : undefined;
      const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
      if (labelSpan && label) {
        labelSpan.textContent = label;
      }
    }

    if (item && !binding) {
      missingMessages.push("This check-in is missing its schedule details.");
    }

    const displayedError = formErrorMessage || missingMessages[0] || null;
    if (displayedError) {
      errorBannerEl.textContent = displayedError;
      errorBannerEl.style.display = "flex";
    } else {
      errorBannerEl.style.display = "none";
    }

    for (const [code, btn] of feelingButtonEls.entries()) {
      const isSelected = selectedFeeling === code;
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-checked", isSelected ? "true" : "false");
      btn.disabled = isBusy;
    }

    textareaEl.disabled = isBusy;
    const canShare = Boolean(!isBusy && selectedFeeling && binding && visibilityText);
    submitBtnEl.disabled = !canShare;
    panelEl.setAttribute("aria-busy", isBusy ? "true" : "false");
    submitBtnEl.innerHTML = isBusy
      ? `
        <svg class="check-in-submit-spinner" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
          <circle cx="12" cy="12" r="10" stroke-dasharray="32" stroke-dashoffset="12"/>
        </svg>
        <span>Sharing...</span>
      `
      : "<span>Share</span>";
  }

  const applySnapshot = (snapshot: unknown, sequence?: number, opts?: { readonly skipRender?: boolean }): void => {
    if (!isObjectRecord(snapshot)) return;
    if (typeof sequence === "number") {
      if (sequence < latestSnapshotSequence) return;
      latestSnapshotSequence = sequence;
    }
    currentSnapshot = snapshot;
    updateButton();
    if (opts?.skipRender) return;
    if (isBusy) return;
    if (document.documentElement.dataset.checkInExpanded === "true") {
      renderCheckIn();
    }
  };

  const handleSubmit = async (): Promise<void> => {
    if (isBusy || !selectedFeeling) return;

    if (!validFeelings.includes(selectedFeeling)) {
      formErrorMessage = "Please select a valid feeling.";
      renderCheckIn();
      return;
    }

    const trimmedNote = noteText.trim();
    if (trimmedNote.length > 500) {
      formErrorMessage = "Note must not exceed 500 characters.";
      renderCheckIn();
      return;
    }

    const item = readPetCheckInActiveItem(currentSnapshot);
    const binding = readPetCheckInSubmitBinding(item);
    const visibilityText = readPetCheckInVisibilityText(item);
    if (!binding || !visibilityText) {
      formErrorMessage = !binding
        ? "This check-in is missing its schedule details."
        : "Check-in visibility details are unavailable.";
      renderCheckIn();
      return;
    }

    const previousCycleId = binding.cycleId;
    isBusy = true;
    formErrorMessage = null;
    renderCheckIn();

    try {
      const payload = {
        scheduleId: binding.scheduleId,
        scheduleRevision: binding.scheduleRevision,
        cycleId: binding.cycleId,
        feelingCode: selectedFeeling,
        note: trimmedNote.length > 0 ? trimmedNote : null,
      };
      const result: unknown = await ipcRenderer.invoke("openpets:default-pet-check-in-submit", payload);
      isBusy = false;
      if (result) applySnapshot(result, undefined, { skipRender: true });
      const nextItem = readPetCheckInActiveItem(currentSnapshot);
      const nextCount = readPetCheckInPendingCount(currentSnapshot);
      const nextCycleId = readPetCheckInCycleId(nextItem);
      if (nextCount <= 0) {
        resetFormFields();
        formErrorMessage = null;
        viewedCycleId = null;
        queueTotal = 0;
        queueCompleted = 0;
        sessionOpen = false;
        closeCheckIn();
        return;
      }
      if (!nextItem || !nextCycleId) {
        resetFormFields();
        formErrorMessage = "The next check-in is missing its details.";
        renderCheckIn();
        return;
      }
      if (nextCycleId === previousCycleId) {
        formErrorMessage = "This check-in is still due.";
        renderCheckIn();
        return;
      }
      resetFormFields();
      formErrorMessage = null;
      queueCompleted += 1;
      queueTotal = Math.max(queueTotal, queueCompleted + nextCount);
      viewedCycleId = nextCycleId;
      renderCheckIn();
    } catch (err) {
      isBusy = false;
      formErrorMessage = readPetCheckInInvokeError(err);
      renderCheckIn();
    }
  };

  const openCheckIn = (): void => {
    beginCheckInSession();
    carrierStateRef.current = "expanded-check-in";
    document.documentElement.dataset.checkInExpanded = "true";
    document.documentElement.dataset.chatExpanded = "false";
    document.documentElement.dataset.compactComposerOpen = "false";
    renderCheckIn();
    void ipcRenderer
      .invoke("openpets:default-pet-check-in-open")
      .then((snapshot: unknown) => {
        if (snapshot) applySnapshot(snapshot);
      })
      .catch((err: unknown) => {
        formErrorMessage = readPetCheckInInvokeError(err);
        renderCheckIn();
      });
  };

  closeBtnEl.addEventListener("click", (e) => {
    e.stopPropagation();
    closeCheckIn();
  });

  submitBtnEl.addEventListener("click", (e) => {
    e.stopPropagation();
    void handleSubmit();
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    const checkInButton = target instanceof Element ? target.closest("[data-openpets-check-in-button]") : null;
    if (!checkInButton) return;
    event.preventDefault();
    event.stopPropagation();
    openCheckIn();
  }, true);

  ipcRenderer.on("openpets:default-pet-check-in-event", (_event, payload: unknown) => {
    if (!isObjectRecord(payload)) return;
    const snapshot = payload.type === "snapshot" ? payload.snapshot : payload;
    const sequence = typeof payload.sequence === "number" ? payload.sequence : undefined;
    if (snapshot) applySnapshot(snapshot, sequence);
  });

  void ipcRenderer
    .invoke("openpets:default-pet-chat-is-bound")
    .then((bound: unknown) => {
      if (!bound) return;
      return ipcRenderer
        .invoke("openpets:default-pet-check-in-get-snapshot")
        .then((snapshot: unknown) => {
          if (snapshot) applySnapshot(snapshot);
        });
    })
    .catch(() => undefined);

  renderCheckIn();

  return {
    updateButton,
    closePanel: closeCheckIn,
    renderCheckIn: () => {
      beginCheckInSession();
      renderCheckIn();
    },
    onCarrierCollapsed: () => {
      sessionOpen = false;
    },
  };
}
