/**
 * add-user.ts — add a team account that can sign in to the dashboard (3 Dec 2026). The password is never written to a
 * file: give it in the NEW_USER_PASSWORD environment variable, or pass --generate to make a strong one (printed once).
 *
 * Inputs:  --email=… --name=… [--generate] [--role=super_admin]; env NEW_USER_PASSWORD; repo-root .env (Supabase)
 * Outputs: the new account (and the generated password when --generate)
 * Used by: the operator / Claude. Workflow: workflows/manage_accounts.md
 *
 *   NEW_USER_PASSWORD='…' npx tsx scripts/add-user.ts --email=test@leadgen.com --name=Ramona
 *   npx tsx scripts/add-user.ts --email=john@example.com --name=John --generate
 */
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { randomBytes } from "node:crypto";
loadEnv({ path: path.resolve(process.cwd(), "..", ".env") });

import { createAccount, passwordProblem } from "@/lib/auth/accounts";

function arg(name: string): string | undefined {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes("=") ? hit.slice(hit.indexOf("=") + 1) : "true";
}

async function main() {
  const email = arg("email");
  const name = arg("name");
  if (!email || !name) throw new Error("Give --email=… and --name=…");
  const generated = arg("generate") === "true";
  const password = generated ? `${randomBytes(9).toString("base64url")}7a` : process.env.NEW_USER_PASSWORD ?? "";
  if (!password) throw new Error("Set NEW_USER_PASSWORD, or pass --generate");
  const why = passwordProblem(password);
  if (why) throw new Error(`Password not accepted: ${why}`);
  const role = arg("role");
  const a = await createAccount({ email, password, name, role });
  console.log(`Account added: ${a.name} <${a.email}>${role ? ` (role: ${role})` : ""}`);
  if (generated) console.log(`Password (shown once, hand it over privately): ${password}`);
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
});
