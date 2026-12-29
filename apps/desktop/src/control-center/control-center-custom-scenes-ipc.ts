import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";

export function installControlCenterCustomScenesIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly listCustomScenes: () => Promise<readonly string[]>;
  readonly addCustomScene: (bytes: unknown) => Promise<string>;
  readonly removeCustomScene: (id: unknown) => Promise<void>;
  readonly debug: (message: string, fields: Record<string, unknown>) => void;
}): void {
  options.registerHandle("openpets:list-custom-scenes", () => options.listCustomScenes());
  options.registerHandle("openpets:add-custom-scene", async (_event, bytes: unknown) => {
    const id = await options.addCustomScene(bytes);
    options.debug("custom scene added", { id });
    return id;
  });
  options.registerHandle("openpets:remove-custom-scene", async (_event, id: unknown) => {
    await options.removeCustomScene(id);
    options.debug("custom scene removed", { id });
  });
}
