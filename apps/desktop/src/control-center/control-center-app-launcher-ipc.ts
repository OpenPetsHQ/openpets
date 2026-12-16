import type { AppLauncherService } from "../app-launcher/app-launcher-service.js";

export interface ControlCenterAppLauncherIpcEvent {
  readonly sender: { readonly id: number };
}

export type ControlCenterAppLauncherIpcHandler<Event extends ControlCenterAppLauncherIpcEvent = ControlCenterAppLauncherIpcEvent> = (
  event: Event,
  ...args: unknown[]
) => unknown | Promise<unknown>;

export interface ControlCenterAppLauncherIpcOptions<Event extends ControlCenterAppLauncherIpcEvent> {
  readonly registerHandle: (channel: string, handler: ControlCenterAppLauncherIpcHandler<Event>) => void;
  readonly authorizeSender: (event: Event) => void;
  readonly service: AppLauncherService;
  readonly pickTarget: (event: Event) => Promise<string | undefined>;
}

export function installControlCenterAppLauncherIpcHandlers<Event extends ControlCenterAppLauncherIpcEvent>(
  options: ControlCenterAppLauncherIpcOptions<Event>,
): void {
  options.registerHandle("openpets:app-launchers-get", (event) => {
    options.authorizeSender(event);
    return options.service.list();
  });

  options.registerHandle("openpets:app-launcher-add", async (event, name) => {
    options.authorizeSender(event);
    const targetPath = await options.pickTarget(event);
    if (targetPath !== undefined) await options.service.add(name, targetPath);
    return options.service.list();
  });

  options.registerHandle("openpets:app-launcher-rename", (event, id, name) => {
    options.authorizeSender(event);
    return options.service.rename(id, name);
  });

  options.registerHandle("openpets:app-launcher-change-target", async (event, id) => {
    options.authorizeSender(event);
    const targetPath = await options.pickTarget(event);
    if (targetPath !== undefined) await options.service.replaceTarget(id, targetPath);
    return options.service.list();
  });

  options.registerHandle("openpets:app-launcher-move", (event, id, direction) => {
    options.authorizeSender(event);
    return options.service.move(id, direction);
  });

  options.registerHandle("openpets:app-launcher-remove", (event, id) => {
    options.authorizeSender(event);
    return options.service.remove(id);
  });
}
