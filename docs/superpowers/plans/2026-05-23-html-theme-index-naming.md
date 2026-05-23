# HTML Theme and Index Naming Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply a Pi-like light theme to index and Claude/non-native session exports, make the Pi HTML fixture test self-contained, and replace index path labels with friendly unique names.

**Architecture:** Extract a shared light stylesheet in `src/html/render.ts`, use it for generic session and index pages, keep native Pi sessions delegated to Pi’s exporter, and compute index display names from parent directory plus formatted session timestamp with duplicate counters.

**Tech Stack:** TypeScript, Vitest, Node fs/path utilities.

---

### Task 1: Self-contained Pi fixture test

**Files:**
- Create: `tests/fixtures/pi/2026-05-17T20-45-35-572Z_019e37af-e7d4-755c-88e9-b40037a62c4c.jsonl`
- Modify: `tests/pi-native-html.test.ts`

- [ ] Copy the sandbox Pi session into `tests/fixtures/pi/`.
- [ ] Update the test to read the fixture from the repo instead of `/tmp/pplish-sandbox...`.
- [ ] Run `PPLISH_RUN_SANDBOX_TEST=1 npm test -- tests/pi-native-html.test.ts` and expect PASS.

### Task 2: Shared light theme for generic HTML

**Files:**
- Modify: `src/html/render.ts`
- Modify: `tests/html-render.test.ts`

- [ ] Write failing tests that generic session HTML and index HTML contain Pi-like light theme markers and no dark-only base colors.
- [ ] Replace `baseStyles` with light Pi-inspired CSS covering `.layout`, `.sidebar`, `.message-card`, `.harness-group`, and `.index-list`.
- [ ] Run targeted tests and expect PASS.

### Task 3: Friendly unique index names

**Files:**
- Modify: `src/html/render.ts`
- Modify: `tests/html-render.test.ts`

- [ ] Write failing tests for parent-directory plus formatted timestamp labels and duplicate `(2)` suffixes.
- [ ] Add helper functions for parent directory extraction, timestamp formatting, and unique display-name assignment.
- [ ] Ensure raw paths are not visible in index rows or metadata.
- [ ] Run targeted tests and expect PASS.

### Task 4: Full verification

- [ ] Run `npm run build` and expect exit 0.
- [ ] Run `npm test` and expect all non-sandbox tests pass.
- [ ] Run `PPLISH_RUN_SANDBOX_TEST=1 npm test -- tests/pi-native-html.test.ts` and expect PASS.
- [ ] Run the sandbox export command and compare generated Pi HTML with `tmp/pi.html` using `cmp`; expect `cmp:0`.
