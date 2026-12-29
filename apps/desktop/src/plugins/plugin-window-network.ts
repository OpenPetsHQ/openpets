import type { Session, WebContents } from "electron";

/**
 * Nothing listens here. Plugin windows load only local content, so no
 * legitimate request ever needs this proxy.
 */
const unreachableProxy = "socks5://127.0.0.1:1";

/**
 * Keep plugin windows off the network so `ctx.net` and its approved hosts stay
 * the only way out. CSP and `webRequest` do not cover WebRTC: the handling
 * policy stops its UDP traffic, and the unreachable proxy stops the TCP
 * fallback that the policy still allows.
 */
export async function blockDirectPluginNetwork(pluginSession: Session, contents: WebContents): Promise<void> {
  contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  await pluginSession.setProxy({
    mode: "fixed_servers",
    proxyRules: unreachableProxy,
    proxyBypassRules: "<-loopback>",
  });
}
