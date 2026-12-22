#!/usr/bin/env node
/**
 * Dependency & Supply-Chain Security Audit (Offline-safe + Online npm audit with timeout).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = process.cwd();
const pkgPath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const pyReqPath = path.join(root, 'services', 'swarm-agent', 'requirements.txt');

const issues = [];

// 1. Check package.json & package-lock.json hygiene
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
for (const section of ['dependencies', 'devDependencies']) {
  const deps = pkg[section] || {};
  for (const [name, ver] of Object.entries(deps)) {
    const v = String(ver || '').trim();
    if (v === '*' || v === 'latest') {
      issues.push(`[HIGH] Unpinned wildcard version for ${name}: "${v}"`);
    }
    if (/^http:\/\//i.test(v)) {
      issues.push(`[HIGH] Insecure plain HTTP dependency URL for ${name}: "${v}"`);
    }
  }
}

if (!fs.existsSync(lockPath)) {
  issues.push('[MEDIUM] Missing package-lock.json (non-reproducible installs).');
} else {
  const lockRaw = fs.readFileSync(lockPath, 'utf8');
  if (/"resolved":\s*"http:\/\//i.test(lockRaw)) {
    issues.push('[HIGH] package-lock.json contains plain HTTP resolved URLs.');
  }
}

// 2. Check Python requirements hygiene
if (fs.existsSync(pyReqPath)) {
  const lines = fs.readFileSync(pyReqPath, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  for (const line of lines) {
    if (!/[=<>~]=/.test(line)) {
      issues.push(`[MEDIUM] Unpinned Python dependency in requirements.txt: "${line}"`);
    }
  }
}

// 3. Optional online npm audit with bounded 8s timeout (never hangs offline)
let onlineAuditStatus = 'skipped_offline';
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const auditRun = spawnSync(
  npmCmd,
  [
    'audit',
    '--omit=dev',
    '--audit-level=high',
    '--json',
    '--fetch-retries=0',
    '--fetch-retry-mintimeout=1000',
    '--fetch-retry-maxtimeout=2000',
  ],
  {
    cwd: root,
    encoding: 'utf8',
    timeout: 8000,
    killSignal: 'SIGKILL',
    shell: process.platform === 'win32',
  }
);
if (auditRun.error && (auditRun.error.code === 'ETIMEDOUT' || auditRun.signal === 'SIGKILL')) {
  onlineAuditStatus = 'offline_timeout_8s';
} else if (auditRun.stdout) {
  try {
    const parsed = JSON.parse(auditRun.stdout);
    if (parsed && parsed.metadata && parsed.metadata.vulnerabilities) {
      const v = parsed.metadata.vulnerabilities;
      const highCrit = Number(v.high || 0) + Number(v.critical || 0);
      onlineAuditStatus = highCrit === 0 ? 'passed_0_high_critical' : `found_${highCrit}_high_critical`;
      if (highCrit > 0) {
        issues.push(`[HIGH] npm audit reported ${v.critical || 0} critical and ${v.high || 0} high vulnerabilities.`);
      }
    }
  } catch {
    onlineAuditStatus = 'registry_unreachable';
  }
}

console.log(`Dependency Audit Summary: static_issues=${issues.length}, online_npm_audit=${onlineAuditStatus}`);
for (const iss of issues) {
  console.error('  -', iss);
}
if (issues.length > 0) {
  process.exit(1);
}
console.log('✅ Dependency & supply-chain hygiene checks PASSED.');
