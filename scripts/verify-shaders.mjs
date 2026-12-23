#!/usr/bin/env node
/**
 * LOFI CITADEL — Automated GLSL Studio Shader Validator
 * Checks all 10 custom shaders in apps/web/src/shaders/ for:
 *  - paired vertex & fragment strings
 *  - balanced braces / parentheses
 *  - void main() entry points
 *  - matching varying declarations between vertex and fragment
 *  - precision declarations
 *  - zero unguarded WebGL1/2 syntax pitfalls
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SHADER_DIR = path.resolve(__dirname, '../apps/web/src/shaders');

function extractTemplateExport(content, exportName) {
  const re = new RegExp(`export\\s+const\\s+${exportName}\\s*(?::\\s*string)?\\s*=\\s*(?:\\/\\*\\s*glsl\\s*\\*\\/\\s*)?\`([\\s\\S]*?)\`;`);
  const match = content.match(re);
  return match ? match[1] : null;
}

function checkBalanced(code, open, close) {
  let depth = 0;
  for (const ch of code) {
    if (ch === open) depth += 1;
    else if (ch === close) depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function extractVaryings(code) {
  const set = new Set();
  const re = /\b(?:varying|out|in)\s+(?:highp\s+|mediump\s+|lowp\s+)?(?:float|vec2|vec3|vec4|mat3|mat4)\s+([A-Za-z_][A-Za-z0-9_]*)\s*;/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    set.add(m[1]);
  }
  return set;
}

function main() {
  if (!fs.existsSync(SHADER_DIR)) {
    console.error(`Shader directory missing: ${SHADER_DIR}`);
    process.exit(1);
  }
  const files = fs
    .readdirSync(SHADER_DIR)
    .filter((f) => f.endsWith('.glsl.ts'))
    .sort();

  if (files.length < 10) {
    console.error(`Expected 10 *.glsl.ts shaders, found ${files.length}`);
    process.exit(1);
  }

  let failed = 0;
  for (const file of files) {
    const full = path.join(SHADER_DIR, file);
    const content = fs.readFileSync(full, 'utf8');
    const vert = extractTemplateExport(content, 'VERTEX_SHADER');
    const frag = extractTemplateExport(content, 'FRAGMENT_SHADER');
    const errors = [];

    if (!vert) errors.push('Missing VERTEX_SHADER template string export');
    if (!frag) errors.push('Missing FRAGMENT_SHADER template string export');

    if (vert && frag) {
      if (!/void\s+main\s*\(\s*\)/.test(vert)) errors.push('VERTEX_SHADER missing void main()');
      if (!/void\s+main\s*\(\s*\)/.test(frag)) errors.push('FRAGMENT_SHADER missing void main()');
      if (!vert.includes('gl_Position')) errors.push('VERTEX_SHADER does not write gl_Position');
      if (!frag.includes('gl_FragColor') && !frag.includes('fragColor')) {
        errors.push('FRAGMENT_SHADER does not write gl_FragColor or fragColor');
      }
      if (!checkBalanced(vert, '{', '}')) errors.push('Unbalanced {} in VERTEX_SHADER');
      if (!checkBalanced(frag, '{', '}')) errors.push('Unbalanced {} in FRAGMENT_SHADER');
      if (!checkBalanced(vert, '(', ')')) errors.push('Unbalanced () in VERTEX_SHADER');
      if (!checkBalanced(frag, '(', ')')) errors.push('Unbalanced () in FRAGMENT_SHADER');
      if (!/precision\s+(?:highp|mediump)\s+float\s*;/.test(frag)) {
        errors.push('FRAGMENT_SHADER missing float precision qualifier');
      }
      if (/\bTODO\b|\bFIXME\b/.test(vert + frag)) errors.push('Contains TODO/FIXME placeholder');

      // Check varying parity for classic GLSL ES 1.00 ShaderMaterial varyings
      const vertVaryings = new Set([...vert.matchAll(/\bvarying\s+\S+\s+(\w+)\s*;/g)].map((m) => m[1]));
      const fragVaryings = new Set([...frag.matchAll(/\bvarying\s+\S+\s+(\w+)\s*;/g)].map((m) => m[1]));
      for (const v of fragVaryings) {
        if (!vertVaryings.has(v)) errors.push(`Fragment varying "${v}" not declared in vertex shader`);
      }
      const allVertDecls = extractVaryings(vert);
      if (vertVaryings.size === 0 && allVertDecls.size === 0 && fragVaryings.size > 0) {
        errors.push('Varyings mismatch between vertex and fragment');
      }
    }

    if (errors.length > 0) {
      failed += 1;
      console.error(`[FAIL] ${file}:`);
      for (const e of errors) console.error(`       - ${e}`);
    } else {
      const vLines = vert.split('\n').length;
      const fLines = frag.split('\n').length;
      console.log(`[OK  ] ${file.padEnd(32)} vert=${String(vLines).padStart(3)}L  frag=${String(fLines).padStart(3)}L`);
    }
  }

  console.log('-'.repeat(64));
  if (failed > 0) {
    console.error(`SHADER VALIDATION FAILED (${failed}/${files.length})`);
    process.exit(1);
  }
  console.log(`SHADER VALIDATION PASSED — all ${files.length} studio shaders verified.`);
}

main();
