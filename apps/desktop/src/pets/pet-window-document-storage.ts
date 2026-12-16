import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** One file for the lifetime of one carrier, independent of role or artwork. */
export function createPetWindowDocumentStorage(userDataPath: string) {
  const directory = join(userDataPath, "rendered-pets");
  const filePath = join(directory, `carrier-${randomUUID()}.html`);

  return {
    async write(html: string): Promise<string> {
      await mkdir(directory, { recursive: true });
      await writeFile(filePath, html, "utf8");
      return filePath;
    },
    async dispose(): Promise<void> {
      await rm(filePath, { force: true });
    },
  };
}
