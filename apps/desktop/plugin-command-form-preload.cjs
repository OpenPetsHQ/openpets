const { ipcRenderer } = require("electron");

window.addEventListener("DOMContentLoaded", () => {
  const payloadElement = document.getElementById("openpets-command-form-data");
  if (!payloadElement || !payloadElement.textContent) return;

  const data = JSON.parse(payloadElement.textContent);
  const form = document.querySelector("form");
  const fields = document.getElementById("fields");
  const errorBanner = document.querySelector(".error");
  const heading = document.querySelector("h1");
  const submitButton = document.querySelector(".primary");
  const cancelButton = document.getElementById("cancel");
  if (!form || !fields || !errorBanner || !heading || !submitButton || !cancelButton) return;

  heading.textContent = data.title;
  submitButton.textContent = data.form.submitLabel || "Set";
  const values = {};

  function resize() {
    requestAnimationFrame(() => {
      const root = document.documentElement;
      ipcRenderer.send(String(data.resizeChannel), {
        width: Math.ceil(Math.max(root.scrollWidth, document.body.scrollWidth) + 2),
        height: Math.ceil(Math.max(root.scrollHeight, document.body.scrollHeight) + 2),
      });
    });
  }

  function addOption(select, option) {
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

    let input;
    if (field.type === "textarea") {
      input = document.createElement("textarea");
    } else if (field.type === "select") {
      input = document.createElement("select");
      for (const option of field.options || []) {
        addOption(input, option);
      }
    } else if (field.type === "boolean") {
      label.className = "check";
      input = document.createElement("input");
      input.type = "checkbox";
      label.prepend(input);
    } else {
      input = document.createElement("input");
      if (field.type === "number") input.type = "number";
      else if (field.type === "time") input.type = "time";
      else if (field.type === "date") input.type = "date";
      else input.type = "text";
    }

    input.id = field.id;
    input.name = field.id;
    if (field.default !== undefined) {
      if (input.type === "checkbox") input.checked = Boolean(field.default);
      else input.value = field.default;
    }
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    if (field.maxLength !== undefined) input.maxLength = field.maxLength;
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
    for (const field of data.form.fields) {
      const element = form.elements[field.id];
      values[field.id] = element.type === "number"
        ? Number(element.value)
        : element.type === "checkbox"
          ? Boolean(element.checked)
          : element.value;
    }
    try {
      await ipcRenderer.invoke(String(data.channel), values);
    } catch (error) {
      errorBanner.textContent = String((error && error.message) || error);
      resize();
    }
  });

  cancelButton.addEventListener("click", () => {
    window.close();
  });
});
