import { chmodSync, lstatSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

/** Best-effort POSIX permission tightening before lstat verification. */
export function tryChmod(target: string, mode: number): void {
  try {
    chmodSync(target, mode);
  } catch {
    // Subsequent lstatSync checks enforce the required directory/socket permissions.
    return;
  }
}

export function getUserIdForPath(): string {
  if (typeof process.getuid === "function") return String(process.getuid());
  try {
    return userInfo().username.replace(/[^a-zA-Z0-9_-]/g, "_");
  } catch {
    return "user";
  }
}

export function getSecureXdgRuntimeDir(): string | null {
  const dir = process.env.XDG_RUNTIME_DIR;
  if (!dir) return null;

  try {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) return null;
    if ((stat.mode & 0o777) !== 0o700) return null;
    return dir;
  } catch {
    return null;
  }
}

export function ensurePrivateRuntimeDir(dir: string): void {
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`OpenPets IPC runtime path is not a safe directory: ${dir}`);
  }

  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new Error(`OpenPets IPC runtime directory is not owned by the current user: ${dir}`);
  }

  tryChmod(dir, 0o700);
  const updated = lstatSync(dir);
  if ((updated.mode & 0o777) !== 0o700) {
    throw new Error(`OpenPets IPC runtime directory is not private: ${dir}`);
  }
}

export function getSocketRuntimeDir(): string {
  const xdg = process.platform === "linux" ? getSecureXdgRuntimeDir() : null;
  if (xdg) {
    return join(xdg, "openpets");
  }

  return join("/tmp", `openpets-${getUserIdForPath()}`);
}
