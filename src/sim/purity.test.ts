import { expect, test } from "vitest";

// tsconfig.sim.json catches browser globals; this catches what it can't. A sim
// source imports only other sim sources: no packages at all, and no relative
// path that leaves src/sim once resolved against the importing file. It also
// rejects hidden sources of nondeterminism: any use of Math beyond a few pure
// functions (so `const { random } = Math` fails too), Date, performance and
// crypto.
//
// It is a text scan, not a parser: comments are removed first, so prose can't
// look like an import and a comment can't hide one. A string containing a
// comment marker would confuse it; the sim has none.
const sources = import.meta.glob<string>(
  ["./**/*.{ts,tsx,mts,cts}", "!./**/*.test.{ts,tsx,mts,cts}"],
  { query: "?raw", import: "default", eager: true },
);

const importSpecifier = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

const nondeterminism =
  /\bMath\b(?!\.(?:min|max|floor|ceil|abs|hypot|imul)\b)|\bDate\b|\bperformance\b|\bcrypto\b/;

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, "");
}

// `path` is relative to src/sim, like the glob's keys ("./crew.ts").
function importsLeavingSim(path: string, source: string): string[] {
  const leaving: string[] = [];

  for (const match of withoutComments(source).matchAll(importSpecifier)) {
    const specifier = match[1] ?? "";
    const isRelative = specifier.startsWith("./") || specifier.startsWith("../");

    if (!isRelative || !staysInSim(path, specifier)) {
      leaving.push(specifier);
    }
  }

  return leaving;
}

function staysInSim(path: string, specifier: string): boolean {
  const folders = path.split("/").slice(1, -1);

  for (const segment of specifier.split("/")) {
    if (segment === "..") {
      if (folders.length === 0) {
        return false;
      }

      folders.pop();
    } else if (segment !== "." && segment !== "") {
      folders.push(segment);
    }
  }

  return true;
}

test("the guard reads the sim's sources", () => {
  expect(Object.keys(sources).length).toBeGreaterThan(10);
});

test.each(Object.entries(sources))("%s stays pure and deterministic", (path, source) => {
  expect(importsLeavingSim(path, source)).toEqual([]);
  expect(withoutComments(source)).not.toMatch(nondeterminism);
});

test.each([
  ["./rng.ts", 'import { Application } from "pixi.js";'],
  ["./rng.ts", 'import "pixi.js/unsafe-eval";'],
  ["./rng.ts", 'import { createSignal } from "solid-js";'],
  ["./rng.ts", 'const app = await import("../app/app");'],
  ["./rng.ts", 'import "../sim/../app/app";'],
  ["./rng.ts", 'import { Stage } from /* renderer */ "../app/stage";'],
  ["./nested/view.tsx", 'export { Stage } from "../../app/stage";'],
])("the guard rejects, in %s, %s", (path, line) => {
  expect(importsLeavingSim(path, line)).not.toEqual([]);
});

test.each([
  ["./crew.ts", 'import type { Watch } from "./watch";'],
  ["./crew/activity.ts", 'import type { Watch } from "../watch";'],
  ["./nested/deep/x.ts", 'import { DECK } from "../../deck";'],
  ["./crew.ts", '// For debugging, start from "corridor".'],
])("the guard allows, in %s, %s", (path, line) => {
  expect(importsLeavingSim(path, line)).toEqual([]);
});

test.each([
  "const startedAt = Date();",
  "Date.now()",
  "new Date()",
  "performance.now()",
  "Math.random()",
  "const { random } = Math;",
  'Math["random"]()',
  "crypto.getRandomValues(bytes)",
])("the guard rejects %s", (line) => {
  expect(line).toMatch(nondeterminism);
});

test("the guard allows the pure Math functions the sim uses", () => {
  expect("Math.min(a, b) + Math.floor(c) + Math.ceil(c) + Math.imul(d, e)").not.toMatch(
    nondeterminism,
  );
});
