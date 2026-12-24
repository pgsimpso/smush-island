import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('Strict architectural decoupling (src/game/)', () => {
  const gameDir = resolve(process.cwd(), 'src/game');
  const files = collectTsFiles(gameDir);

  it('contains pure simulation modules to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it('has zero Three.js or DOM/renderer imports in src/game/', () => {
    const forbiddenImports = [
      /from\s+['"]three(\/[^'"]*)?['"]/,
      /import\s+['"]three(\/[^'"]*)?['"]/,
      /from\s+['"][^'"]*render\/[^'"]*['"]/,
      /from\s+['"][^'"]*ui\/[^'"]*['"]/
    ];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const pattern of forbiddenImports) {
        expect(content, `Forbidden import matched in ${file}`).not.toMatch(pattern);
      }
    }
  });

  it('has zero direct browser DOM global references in src/game/', () => {
    const forbiddenDomTokens = [
      /\bwindow\b/,
      /\bdocument\b/,
      /\blocalStorage\b/,
      /\bHTMLElement\b/,
      /\brequestAnimationFrame\b/
    ];

    for (const file of files) {
      const codeOnly = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');
      for (const pattern of forbiddenDomTokens) {
        expect(codeOnly, `Forbidden DOM token matched in ${file}`).not.toMatch(pattern);
      }
    }
  });

  it('locks PointLight allocations to the single fixed scene pool in WorldRenderer (preventing shader recompile freezes)', () => {
    const renderDir = resolve(process.cwd(), 'src/render');
    const renderFiles = collectTsFiles(renderDir);
    let totalPointLightNews = 0;
    for (const file of renderFiles) {
      const codeOnly = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');
      const matches = codeOnly.match(/new\s+THREE\.PointLight\b/g) ?? [];
      if (file.endsWith('WorldRenderer.ts')) {
        expect(matches.length, 'WorldRenderer should allocate PointLights ONLY inside its fixed pool loop').toBe(1);
      } else {
        expect(matches.length, `Unexpected dynamic PointLight in ${file}`).toBe(0);
      }
      totalPointLightNews += matches.length;
    }
    expect(totalPointLightNews).toBe(1);
  });
});
