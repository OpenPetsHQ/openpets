import type {
  ControlCenterInvokeArgs,
  ControlCenterInvokeChannel,
  ControlCenterInvokeResult,
  ControlCenterIpcSenderEvent,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";

export type RawControlCenterHandleRegistrar<TEvent extends ControlCenterIpcSenderEvent> = (
  channel: ControlCenterInvokeChannel,
  handler: (event: TEvent, ...args: unknown[]) => unknown | Promise<unknown>,
) => void;

/**
 * Wraps an IPC handle registrar so every Control Center route enforces sender
 * authorization centrally before invoking its typed channel handler.
 */
export function createTypedControlCenterRegistrar<TEvent extends ControlCenterIpcSenderEvent>({
  handle,
  authorizeSender,
}: {
  readonly handle: RawControlCenterHandleRegistrar<TEvent>;
  readonly authorizeSender: (event: TEvent) => void;
}): TypedControlCenterRegisterHandle<TEvent> {
  return <C extends ControlCenterInvokeChannel>(
    channel: C,
    handler: (
      event: TEvent,
      ...args: ControlCenterInvokeArgs<C>
    ) => ControlCenterInvokeResult<C> | Promise<ControlCenterInvokeResult<C>>,
  ) => {
    handle(channel, (event, ...args) => {
      authorizeSender(event);
      return handler(event, ...(args as unknown as ControlCenterInvokeArgs<C>));
    });
  };
}
