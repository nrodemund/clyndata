# 0002 – Backend in plain ESM JavaScript, no build step

**Status:** accepted

## Context
The minimal mode should "just start" with `node`. A compile step (tsc or a
bundler) adds tooling, slows iteration and complicates deployment of single
modules.

## Decision
Write the backend in modern ESM JavaScript with JSDoc type annotations and
`// @ts-check`. Type checking can run in the editor or CI with `tsc --noEmit`
without emitting code. The frontend uses TypeScript, where Vite already
provides the build.

## Consequences
- `node` runs the sources directly, without a build step.
- Types are a little more verbose (JSDoc).
- We can revisit this once Node's native type stripping is stable in all
  supported LTS versions.
