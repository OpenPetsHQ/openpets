export interface LayerShellMenuClickEvent {
  readonly isTrusted?: boolean;
  stopPropagation(): void;
}

export interface LayerShellMenuSelection {
  readonly menuId: number;
  readonly index: number;
}

export function dispatchTrustedLayerShellMenuClick(
  event: LayerShellMenuClickEvent | null | undefined,
  menuId: number,
  index: number,
  closeMenu: () => void,
  sendSelection: (selection: LayerShellMenuSelection) => void,
): boolean {
  if (
    event?.isTrusted !== true
    || !Number.isSafeInteger(menuId)
    || !Number.isSafeInteger(index)
    || index < 0
  ) {
    return false;
  }
  event.stopPropagation();
  closeMenu();
  sendSelection({ menuId, index });
  return true;
}
