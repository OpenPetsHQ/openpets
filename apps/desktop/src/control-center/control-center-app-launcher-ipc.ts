import type { AppLauncherService } from "../app-launcher/app-launcher-service.js";
import type {
  ControlCenterIpcSenderEvent,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";

export type ControlCenterAppLauncherIpcEvent = ControlCenterIpcSenderEvent;

export interface ControlCenterAppLauncherIpcOptions<Event extends ControlCenterIpcSenderEvent> {
  readonly registerHandle: TypedControlCenterRegisterHandle<Event>;
  readonly service: AppLauncherService;
  readonly pickTarget: (event: Event) => Promise<string | undefined>;
}

export function installControlCenterAppLauncherIpcHandlers<Event extends ControlCenterIpcSenderEvent>(
  options: ControlCenterAppLauncherIpcOptions<Event>,
): void {
  options.registerHandle("openpets:app-launchers-get", () => options.service.list());

  options.registerHandle("openpets:app-launcher-add", async (event, name: unknown) => {
    const targetPath = await options.pickTarget(event);
    if (targetPath !== undefined) await options.service.add(name, targetPath);
    return options.service.list();
  });

  options.registerHandle("openpets:app-launcher-rename", (_event, id: unknown, name: unknown) => {
    return options.service.rename(id, name);
  });

  options.registerHandle("openpets:app-launcher-change-target", async (event, id: unknown) => {
    const targetPath = await options.pickTarget(event);
    if (targetPath !== undefined) await options.service.replaceTarget(id, targetPath);
    return options.service.list();
  });

  options.registerHandle("openpets:app-launcher-move", (_event, id: unknown, direction: unknown) => {
    return options.service.move(id, direction);
  });

  options.registerHandle("openpets:app-launcher-remove", (_event, id: unknown) => {
    return options.service.remove(id);
  });
}
