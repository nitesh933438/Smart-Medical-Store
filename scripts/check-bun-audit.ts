import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface PolicyException {
  id: number;
  ghsa: string;
  package: string;
  severity: string;
  scope: string;
  dependencyChain: string;
  expiresAt: string;
  rationale: string;
}

interface AdvisoryPolicy {
  schemaVersion: number;
  packageManager: string;
  reviewedAt: string;
  productionAuditMustBeClean: boolean;
  blockSeverities: string[];
  approvedDevExceptions: PolicyException[];
}

interface AuditEntry {
  id: number;
  url?: string;
  title?: string;
  severity: string;
  vulnerable_versions?: string;
}

function parseJsonPayload(raw: string): Record<string, AuditEntry[]> {
  const start = raw.indexOf("{");
  if (start === -1) {
    throw new Error(`Expected JSON output from bun audit, got:\n${raw}`);
  }
  return JSON.parse(raw.slice(start)) as Record<string, AuditEntry[]>;
}

async function runAudit(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["bun", "audit", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

async function main() {
  const policyPath = resolve("docs/DEPENDENCY-ADVISORY-POLICY.json");
  const policy = JSON.parse(readFileSync(policyPath, "utf8")) as AdvisoryPolicy;

  const today = new Date().toISOString().slice(0, 10);
  const blockedSeverities = new Set(
    policy.blockSeverities.map((s) => s.toLowerCase()),
  );

  // 1. Production dependencies must have ZERO advisories.
  if (policy.productionAuditMustBeClean) {
    const prod = await runAudit(["--prod"]);
    if (prod.code !== 0) {
      console.error("FAIL: bun audit --prod reported production vulnerabilities.");
      console.error(prod.stdout || prod.stderr);
      process.exit(1);
    }
    console.log("PASS: bun audit --prod reported 0 production vulnerabilities.");
  }

  // 2. Full dev+prod audit validated against explicit, expiring exceptions.
  const full = await runAudit(["--json"]);
  const report = parseJsonPayload(full.stdout);
  const approvedById = new Map<number, PolicyException>();

  for (const exc of policy.approvedDevExceptions) {
    approvedById.set(exc.id, exc);
  }

  const failures: string[] = [];
  const accepted: string[] = [];

  for (const [pkg, entries] of Object.entries(report)) {
    for (const entry of entries) {
      const severity = entry.severity.toLowerCase();
      if (blockedSeverities.has(severity)) {
        failures.push(
          `Blocked ${severity} advisory on ${pkg} (id=${entry.id}): ${entry.title ?? entry.url ?? ""}`,
        );
        continue;
      }

      const exc = approvedById.get(entry.id);
      if (!exc) {
        failures.push(
          `Unapproved ${severity} advisory on ${pkg} (id=${entry.id}): ${entry.title ?? entry.url ?? ""}`,
        );
        continue;
      }

      if (exc.package !== pkg) {
        failures.push(
          `Policy mismatch for id=${entry.id}: expected ${exc.package}, got ${pkg}.`,
        );
        continue;
      }

      if (exc.severity.toLowerCase() !== severity) {
        failures.push(
          `Severity mismatch for id=${entry.id} (${pkg}): policy allows ${exc.severity}, audit reported ${severity}.`,
        );
        continue;
      }

      if (!entry.url || !entry.url.includes(exc.ghsa)) {
        failures.push(
          `GHSA mismatch for id=${entry.id} (${pkg}): expected URL containing ${exc.ghsa}, got ${entry.url ?? "(missing)"}.`,
        );
        continue;
      }

      if (!/^\d{4}-\d{2}-\d{2}$/.test(exc.expiresAt)) {
        failures.push(
          `Invalid expiresAt format for id=${entry.id} (${pkg}): "${exc.expiresAt}" (expected YYYY-MM-DD).`,
        );
        continue;
      }

      if (today > exc.expiresAt) {
        failures.push(
          `Expired advisory exception id=${entry.id} (${pkg}, ${exc.ghsa}) expired on ${exc.expiresAt}.`,
        );
        continue;
      }

      accepted.push(`${pkg} (${exc.ghsa}, id=${entry.id}, ${severity}, expires ${exc.expiresAt})`);
    }
  }

  if (accepted.length > 0) {
    console.log("Approved dev/build-only exceptions in policy:");
    for (const line of accepted) {
      console.log(`  - ${line}`);
    }
  }

  if (failures.length > 0) {
    console.error("FAIL: Dependency advisory policy check failed:");
    for (const msg of failures) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  console.log(
    `PASS: All ${accepted.length} dev/build-only moderate advisories match active policy exceptions.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
