/**
 * Load aegis-api sandbox starter helpers without a static import.
 * A literal `import(".../aegis-api/src/...")` pulls that tree into `tsc -p tsconfig.build.json`
 * and fails TS6059 (files outside id's rootDir) — which broke Railway `Dockerfile.salanor-id`.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type pg from "pg";

export type SandboxStarterPackModule = {
  ensureSandboxStarterPack: (
    client: pg.PoolClient,
    organizationId: string,
    options?: { force?: boolean },
  ) => Promise<unknown>;
  ensureSandboxApproverRoles: (
    client: pg.PoolClient,
    organizationId: string,
  ) => Promise<unknown>;
};

export async function loadSandboxStarterPack(): Promise<SandboxStarterPackModule> {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../../aegis-api/dist/tenants/sandbox-starter-pack.js"),
    join(here, "../../../aegis-api/src/tenants/sandbox-starter-pack.js"),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      return (await import(pathToFileURL(path).href)) as SandboxStarterPackModule;
    }
  }
  // Non-literal path so `tsc` does not resolve / typecheck aegis-api sources.
  const rel = ["../../../aegis-api/src/tenants/", "sandbox-starter-pack.js"].join("");
  return (await import(rel)) as SandboxStarterPackModule;
}
