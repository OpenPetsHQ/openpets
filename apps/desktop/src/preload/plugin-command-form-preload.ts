import { ipcRenderer } from "electron";
import { resolvePluginCommandFormChannels } from "./plugin-command-form-channels.js";

interface CommandFormOption {
  readonly value: string;
  readonly label?: string;
}

interface CommandFormField {
  readonly id: string;
  readonly label: string;
  readonly type: string;
  readonly default?: unknown;
  readonly min?: number;
  readonly max?: number;
  readonly maxLength?: number;
  readonly required?: boolean;
  readonly options?: readonly CommandFormOption[];
}

interface CommandFormPayload {
  readonly title: string;
  readonly form: {
    readonly submitLabel?: string;
    readonly fields: readonly CommandFormField[];
  };
}

const channels = resolvePluginCommandFormChannels(process.argv);

window.addEventListener("DOMContentLoaded", () => {
  const payloadElement = document.getElementById("openpets-command-form-data");
  if (!payloadElement || !payloadElement.textContent) return;

  const data = JSON.parse(payloadElement.textContent) as CommandFormPayload;
  const form = document.querySelector("form");
  const fields = document.getElementById("fields");
  const errorBanner = document.querySelector(".error");
  const heading = document.querySelector("h1");
  const submitButton = document.querySelector(".primary");
  const cancelButton = document.getElementById("cancel");
  if (!form || !fields || !errorBanner || !heading || !submitButton || !cancelButton) return;

  heading.textContent = data.title;
  submitButton.textContent = data.form.submitLabel || "Set";
  const values: Record<string, string | number | boolean> = {};

  function resize(): void {
    if (!channels) return;
    requestAnimationFrame(() => {
      const root = document.documentElement;
      ipcRenderer.send(channels.resizeChannel, {
        width: Math.ceil(Math.max(root.scrollWidth, document.body.scrollWidth) + 2),
        height: Math.ceil(Math.max(root.scrollHeight, document.body.scrollHeight) + 2),
      });
    });
  }

  function addOption(select: HTMLSelectElement, option: CommandFormOption): void {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label || option.value;
    select.appendChild(element);
  }

  for (const field of data.form.fields) {
    const box = document.createElement("div");
    box.className = "field";
    const label = document.createElement("label");
    label.textContent = field.label;
    label.htmlFor = field.id;

    let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (field.type === "textarea") {
      input = document.createElement("textarea");
    } else if (field.type === "select") {
      const select = document.createElement("select");
      for (const option of field.options || []) {
        addOption(select, option);
      }
      input = select;
    } else if (field.type === "boolean") {
      label.className = "check";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      label.prepend(checkbox);
      input = checkbox;
    } else {
      const textInput = document.createElement("input");
      if (field.type === "number") textInput.type = "number";
      else if (field.type === "time") textInput.type = "time";
      else if (field.type === "date") textInput.type = "date";
      else textInput.type = "text";
      input = textInput;
    }

    input.id = field.id;
    input.name = field.id;
    if (field.default !== undefined) {
      if (input instanceof HTMLInputElement && input.type === "checkbox") {
        input.checked = Boolean(field.default);
      } else {
        input.value = String(field.default);
      }
    }
    if (input instanceof HTMLInputElement) {
      if (field.min !== undefined) input.min = String(field.min);
      if (field.max !== undefined) input.max = String(field.max);
    }
    if ((input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) && field.maxLength !== undefined) {
      input.maxLength = field.maxLength;
    }
    if (field.required) input.required = true;

    if (field.type === "boolean") {
      box.append(label);
    } else {
      box.append(label, input);
    }
    fields.append(box);
    input.addEventListener("input", resize);
  }

  new ResizeObserver(resize).observe(document.body);
  resize();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBanner.textContent = "";
    if (!channels) {
      errorBanner.textContent = "Command form channel is unavailable.";
      resize();
      return;
    }
    for (const field of data.form.fields) {
      const element = form.elements.namedItem(field.id);
      if (element instanceof HTMLInputElement) {
        values[field.id] = element.type === "number"
          ? Number(element.value)
          : element.type === "checkbox"
            ? Boolean(element.checked)
            : element.value;
      } else if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
        values[field.id] = element.value;
      }
    }
    try {
      await ipcRenderer.invoke(channels.submitChannel, values);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errorBanner.textContent = message;
      resize();
    }
  });

  cancelButton.addEventListener("click", () => {
    window.close();
  });
});
