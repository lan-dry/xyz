#!/usr/bin/env node
/** Run migrate-cli on empty + demo-copy; save logs (no secret output). */
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = join(root, "docs/launch/_raw");
mkdirSync(rawDir, { recursive: true });

if (existsSync(join(root, ".env"))) {
  let text = readFileSync(join(root, ".env"), "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq < 1) continue;
    const k = t.slice(0, eq).trim();
    if (!process.env[k]) process.env[k] = t.slice(eq + 1).trim();
  }
}

const base = new URL(process.env.DATABASE_URL);
const emptyName = "aegis_migrate_empty";
const demoCopy = "aegis_migrate_demo_copy";

function migrate(dbName, outFile) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${dbName}`;
  const r = spawnSync(
    "pnpm",
    ["--filter", "aegis-api", "exec", "tsx", "src/db/migrate-cli.ts"],
    {
      encoding: "utf8",
      cwd: root,
      shell: true,
      env: {
        ...process.env,
        DATABASE_URL: url.toString(),
        MIGRATION_DATABASE_URL: url.toString(),
      },
    },
  );
  writeFileSync(
    join(rawDir, outFile),
    `status=${r.status}\n${r.stdout ?? ""}\n${r.stderr ?? ""}`,
    "utf8",
  );
  return r.status ?? 1;
}

const e1 = migrate(emptyName, "round5-stage-c-migrate-empty.txt");
const e2 = migrate(demoCopy, "round5-stage-c-migrate-demo-copy.txt");
process.exit(e1 !== 0 || e2 !== 0 ? 1 : 0);