import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function collectFiles(
  dir: string,
  extensions: ReadonlySet<string>,
  out: string[] = [],
): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, extensions, out);
    } else {
      const extIdx = entry.lastIndexOf('.');
      const ext = extIdx >= 0 ? entry.slice(extIdx) : '';
      if (extensions.has(ext)) {
        out.push(full);
      }
    }
  }
  return out;
}

describe('Anti-Cheat & Zero-Ban Architecture Security Audit', () => {
  const root = '/home/antigravity';
  const codeFiles = [
    ...collectFiles(join(root, 'packages'), new Set(['.ts', '.tsx', '.js'])),
    ...collectFiles(join(root, 'apps'), new Set(['.ts', '.tsx', '.js'])),
  ];
  const manifestFiles = [
    join(root, 'package.json'),
    ...collectFiles(join(root, 'packages'), new Set(['.json'])),
    ...collectFiles(join(root, 'apps'), new Set(['.json'])),
  ];

  it('has zero native addon, OS hook, input injection, or packet capture npm dependencies', () => {
    const forbiddenDeps = [
      'node-gyp',
      'ffi-napi',
      'ref-napi',
      'koffi',
      'robotjs',
      'nut-js',
      '@nut-tree/nut-js',
      'bindings',
      'prebuild',
      'pcap',
      'cap',
      'iohook',
    ];

    for (const mf of manifestFiles) {
      const raw = readFileSync(mf, 'utf8');
      for (const dep of forbiddenDeps) {
        assert.equal(
          raw.includes(`"${dep}"`),
          false,
          `Forbidden dependency "${dep}" detected in ${mf}`,
        );
      }
    }
  });

  it('contains zero OS process handle, memory inspection, input synthesis, or native driver calls in source files', () => {
    const forbiddenCallPatterns: readonly RegExp[] = [
      /\bOpenProcess\s*\(/,
      /\bReadProcessMemory\s*\(/,
      /\bWriteProcessMemory\s*\(/,
      /\bVirtualQueryEx\s*\(/,
      /\bSendInput\s*\(/,
      /\bkeybd_event\s*\(/,
      /\bmouse_event\s*\(/,
      /\bPostMessage\s*\(/,
      /\bdlopen\s*\(/,
      /\bchild_process\b/,
    ];

    for (const file of codeFiles) {
      const text = readFileSync(file, 'utf8');
      for (const re of forbiddenCallPatterns) {
        assert.equal(
          re.test(text),
          false,
          `Forbidden OS/process pattern ${re} found in ${file}`,
        );
      }
    }
  });

  it('contains zero outbound network exfiltration calls inside CV and capture modules', () => {
    const captureFiles = [
      ...collectFiles(join(root, 'packages/cv-core'), new Set(['.ts', '.tsx', '.js'])),
      ...collectFiles(join(root, 'apps/web/src/capture'), new Set(['.ts', '.tsx', '.js'])),
    ];
    const networkPatterns: readonly RegExp[] = [
      /\bfetch\s*\(/,
      /\bXMLHttpRequest\b/,
      /\bWebSocket\b/,
      /\bsendBeacon\s*\(/,
      /\bEventSource\b/,
    ];

    for (const file of captureFiles) {
      const text = readFileSync(file, 'utf8');
      for (const re of networkPatterns) {
        assert.equal(
          re.test(text),
          false,
          `Network API ${re} forbidden in offline capture module ${file}`,
        );
      }
    }
  });

  it('enforces strict offline Content-Security-Policy in apps/web/index.html', () => {
    const html = readFileSync(join(root, 'apps/web/index.html'), 'utf8');
    assert.ok(html.includes('Content-Security-Policy'));
    assert.ok(html.includes("connect-src 'self' blob: data:"));
    assert.ok(html.includes("default-src 'self'"));
  });
});
