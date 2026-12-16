import type { IpcRenderer } from "electron";
import { dispatchTrustedLayerShellMenuClick } from "./layer-shell-menu-click.js";

interface LayerShellMenuItem {
  readonly type?: string;
  readonly label?: string;
  readonly enabled?: boolean;
  readonly clickIndex?: number;
  readonly submenu?: readonly LayerShellMenuItem[];
}

interface LayerShellMenuPayload {
  readonly menuId?: number;
  readonly x?: number;
  readonly y?: number;
  readonly items?: readonly LayerShellMenuItem[];
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Installs the in-renderer fallback context menu used under Linux Wayland
 * layer-shell mode, where native Electron popup menus cannot grab pointer input.
 */
export function installLayerShellContextMenu(options: {
  readonly ipcRenderer: IpcRenderer;
  readonly setInteractiveHit: (interactive: boolean, source?: string) => void;
}): void {
  const { ipcRenderer, setInteractiveHit } = options;
  let overlay: HTMLDivElement | null = null;

  const style = document.createElement("style");
  style.textContent = `
    .openpets-context-menu { position: fixed; z-index: 1000; box-sizing: border-box; overflow: auto; padding: 4px; border: 1px solid rgba(30,41,59,.16); border-radius: 8px; background: rgba(255,255,255,.98); box-shadow: 0 10px 30px rgba(15,23,42,.2), 0 2px 6px rgba(15,23,42,.1); color: #1e293b; font: 13px/1.35 system-ui,sans-serif; pointer-events: auto; -webkit-app-region: no-drag; }
    .openpets-context-item { display: block; box-sizing: border-box; width: 100%; min-height: 30px; margin: 0; border: 0; border-radius: 5px; padding: 6px 12px; background: transparent; color: inherit; font: inherit; text-align: left; white-space: nowrap; cursor: pointer; }
    .openpets-context-item:hover { background: rgba(37,99,235,.12); }
    button.openpets-context-item:disabled { color: #94a3b8; cursor: default; }
    .openpets-context-separator { height: 1px; margin: 4px 7px; background: rgba(30,41,59,.11); }
    .openpets-context-group { margin: 0; }
    .openpets-context-group > summary { list-style: none; padding-right: 24px; position: relative; }
    .openpets-context-group > summary::-webkit-details-marker { display: none; }
    .openpets-context-group > summary::after { content: "›"; position: absolute; right: 10px; }
    .openpets-context-group[open] > summary::after { transform: rotate(90deg); }
    .openpets-context-children { padding-left: 8px; }
  `;
  document.head.appendChild(style);

  const close = (): void => {
    overlay?.remove();
    overlay = null;
  };

  const appendItems = (
    items: readonly LayerShellMenuItem[] | undefined,
    container: HTMLElement,
    menuId: number | undefined,
    depth = 0,
  ): void => {
    for (const item of items ?? []) {
      if (item.type === "separator") {
        const separator = document.createElement("div");
        separator.className = "openpets-context-separator";
        container.appendChild(separator);
        continue;
      }
      if (item.submenu?.length) {
        const group = document.createElement("details");
        group.className = "openpets-context-group";
        const summary = document.createElement("summary");
        summary.className = "openpets-context-item";
        summary.textContent = item.label || "";
        group.appendChild(summary);
        const children = document.createElement("div");
        children.className = "openpets-context-children";
        appendItems(item.submenu, children, menuId, depth + 1);
        group.appendChild(children);
        container.appendChild(group);
        continue;
      }
      const row = document.createElement("button");
      row.type = "button";
      row.className = "openpets-context-item";
      row.textContent = item.label || "";
      row.style.paddingLeft = `${12 + depth * 12}px`;
      const clickIndex = item.clickIndex;
      row.disabled = item.enabled === false || typeof clickIndex !== "number" || typeof menuId !== "number";
      if (!row.disabled && typeof clickIndex === "number" && typeof menuId === "number") {
        row.addEventListener("click", (event) => {
          dispatchTrustedLayerShellMenuClick(event, menuId, clickIndex, close, (selection) => {
            ipcRenderer.send("openpets:pet-menu-select", selection);
          });
        });
      }
      container.appendChild(row);
    }
  };

  ipcRenderer.on("openpets:pet-menu-data", (_event, menu: unknown) => {
    close();
    const payload = (isObjectRecord(menu) ? menu : {}) as LayerShellMenuPayload;
    const root = document.createElement("div");
    root.className = "openpets-context-menu";
    root.addEventListener("mousedown", (event) => event.stopPropagation());
    root.addEventListener("contextmenu", (event) => event.preventDefault());
    appendItems(payload.items, root, payload.menuId);
    document.body.appendChild(root);

    const width = 232;
    const maxHeight = Math.min(360, Math.max(120, window.innerHeight - 12));
    const requestedX = typeof payload.x === "number" && Number.isFinite(payload.x) ? payload.x : window.innerWidth / 2;
    const requestedY = typeof payload.y === "number" && Number.isFinite(payload.y) ? payload.y : window.innerHeight / 2;
    root.style.width = `${width}px`;
    root.style.maxHeight = `${maxHeight}px`;
    root.style.left = `${Math.max(6, Math.min(requestedX, window.innerWidth - width - 6))}px`;
    root.style.top = `${Math.max(6, Math.min(requestedY, window.innerHeight - Math.min(root.scrollHeight, maxHeight) - 6))}px`;
    overlay = root;
    setInteractiveHit(true, "context-menu");
  });

  ipcRenderer.on("openpets:pet-menu-close", close);

  document.addEventListener("mousedown", (event) => {
    const target = event.target;
    if (overlay && (!(target instanceof Node) || !overlay.contains(target))) {
      close();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
}
