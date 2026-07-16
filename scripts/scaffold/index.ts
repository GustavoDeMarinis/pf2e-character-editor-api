/**
 * CLI for the module scaffolder.
 *
 *   npm run scaffold -- <path-to-spec.ts> [--dry] [--force]
 *
 * --dry    print what would be written (and the wiring checklist) without writing.
 * --force  overwrite existing module files (default: refuse if the module dir exists).
 */
import fs from "fs";
import path from "path";
import { generate, ModuleSpec } from "./generator";

const repoRoot = path.resolve(__dirname, "..", "..");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const specArg = args.find((a) => !a.startsWith("--"));

if (!specArg) {
  console.error("Usage: npm run scaffold -- <path-to-spec.ts> [--dry] [--force]");
  process.exit(1);
}

const specPath = path.resolve(process.cwd(), specArg);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mod = require(specPath);
const spec: ModuleSpec = mod.spec ?? mod.default;

if (!spec || !spec.entity) {
  console.error(`No valid \`spec\` export (with an \`entity\`) found in ${specArg}`);
  process.exit(1);
}

const dry = flags.has("--dry");
const force = flags.has("--force");

const { files, wiring } = generate(spec);

const moduleDir = path.join(repoRoot, "src", "api", spec.entity);
if (fs.existsSync(moduleDir) && !force && !dry) {
  console.error(`Module dir already exists: ${moduleDir}\nUse --force to overwrite or --dry to preview.`);
  process.exit(1);
}

for (const file of files) {
  const abs = path.join(repoRoot, file.path);
  if (dry) {
    console.log(`\n----- ${file.path} -----\n${file.content}`);
    continue;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, file.content, "utf8");
  console.log(`  wrote ${file.path}`);
}

console.log(wiring);

if (dry) console.log("(dry run — no files written)");
