import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const MOCK_PGDB_URL = new URL("./mock-pgdb.mjs", import.meta.url).href;

function resolveTsCandidate(specifier, parentURL) {
  if (!parentURL || !specifier.startsWith(".")) return null;
  if (/\.(ts|js|mjs|cjs|json)$/i.test(specifier)) return null;
  const parentDir = path.dirname(fileURLToPath(parentURL));
  const candidates = [
    path.resolve(parentDir, `${specifier}.ts`),
    path.resolve(parentDir, specifier, "index.ts"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@skimtoken/shared-worker-kit/db/pgdb") {
      return { shortCircuit: true, url: MOCK_PGDB_URL };
    }
    const tsUrl = resolveTsCandidate(specifier, context.parentURL);
    if (tsUrl) {
      return { shortCircuit: true, url: tsUrl };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".ts")) {
      const sourceText = fs.readFileSync(fileURLToPath(url), "utf8");
      const { outputText } = ts.transpileModule(sourceText, {
        fileName: fileURLToPath(url),
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          esModuleInterop: true,
        },
      });
      return { shortCircuit: true, format: "module", source: outputText };
    }
    return nextLoad(url, context);
  },
});
