/**
 * figure.test.mjs — tests for the relay's Vault figure routes (figure.js).
 *
 * Runs the real Worker against the fake Gemini. Covers both routes, the validator's limits,
 * the per-type schema and the failure paths.
 *
 * VERSION HISTORY
 *   v1  2026-12-08  First version.
 *   v2  2026-12-08  Figures v2: cards, marks, icons, scale, several figures per import.
 *   v3  2026-12-08  Import's two calls: bounded lists, and a figures call that hangs or
 *                   fails still returns the text.
 *   v4  2026-12-08  Import plans, then makes each figure; figure schemas carry no length
 *                   limits (the fake refuses them, as Gemini did).
 *   v5  2026-12-08  Best fit chooses first, then makes that type; one retry on an unusable
 *                   figure.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createRelay } from "./harness.mjs";
import { validateFigure, figureSchema, chooseSchema, buildChoosePrompt, importSchema, buildFigurePrompt, buildImportPrompt, buildImportPlanPrompt, buildImportFigurePrompt, importPlanSchema, FIGURE_TYPES, ICONS } from "../figure.js";

const ENTRY = { title: "Sample models", text: "Alpha is best for long writing but slower. Beta is quick. Gamma handles images and costs more." };
const post = (r, path, body, opts) => r.call(path, Object.assign({ method: "POST", body }, opts || {}));

test("health reports the figure version", async () => {
  const res = await createRelay().call("/health");
  assert.equal(res.body.version, 16);
  assert.equal(res.body.figureVersion, 5);
});

test("figure routes need the app key", async () => {
  const res = await post(createRelay(), "/figure/generate", ENTRY, { key: "wrong" });
  assert.equal(res.status, 401);
});

test("generate returns a cleaned figure of each type", async () => {
  const r = createRelay();
  for (const type of FIGURE_TYPES) {
    const res = await post(r, "/figure/generate", Object.assign({ type }, ENTRY));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.figure.type, type);
    assert.ok(res.body.figure.title);
    // Only the asked type's fields were offered to the model.
    const props = Object.keys(r.gem.state.configs.at(-1).responseSchema.properties);
    assert.equal(props.includes("steps"), type === "flow");
    assert.equal(props.includes("points"), type === "map");
  }
  const table = (await post(r, "/figure/generate", Object.assign({ type: "table" }, ENTRY))).body.figure;
  assert.deepEqual(table.columns, ["Model", "Best for", "Weakness"]);
  assert.deepEqual(table.rows[0], ["Alpha", "Long writing", "Slower"]);
  assert.equal(table.rows[2][1], "Images <b>and</b> text", "text is kept as text, not stripped or run");
  assert.deepEqual(table.rowIcons, ["pencil", "", ""], "unknown icon names are dropped");
  assert.deepEqual(table.marks, [1, null, null], "a mark is a column index; one outside the table is dropped");
  assert.equal(table.markLabel, "Default");
  assert.deepEqual(table.scale, { low: "Cheaper", high: "Deeper" });
  const cards = (await post(r, "/figure/generate", Object.assign({ type: "cards" }, ENTRY))).body.figure;
  assert.equal(cards.cards.length, 3, "a card without a name is dropped");
  assert.deepEqual(cards.cards[0], { name: "Alpha", icon: "bike", tagline: "Quick little trips", meters: [{ label: "Speed", value: 5 }, { label: "Thinking", value: 1 }], points: ["Copy things", "Rename things"] });
  assert.equal(cards.cards[1].badge, "Start here");
  assert.deepEqual(cards.cards[2], { name: "Gamma" });
  const map = (await post(r, "/figure/generate", Object.assign({ type: "map" }, ENTRY))).body.figure;
  assert.equal(map.points[2].y, 100, "positions are clamped to 0-100");
});

test("best fit chooses the type first, then makes it with that type's own format", async () => {
  const r = createRelay();
  r.gem.state.chooseType = "cards";
  const before = r.gem.state.configs.length;
  const res = await post(r, "/figure/generate", ENTRY);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.figure.type, "cards");
  const cfgs = r.gem.state.configs.slice(before);
  assert.equal(cfgs.length, 2, "a choose call, then the figure");
  assert.deepEqual(cfgs[0].responseSchema, chooseSchema());
  assert.equal(cfgs[0].maxOutputTokens, 200);
  assert.deepEqual(Object.keys(cfgs[1].responseSchema.properties), ["type", "title", "cards", "caption"], "only the chosen type's fields are offered");
  assert.deepEqual(cfgs[1].responseSchema.properties.type.enum, ["cards"]);
  assert.deepEqual(cfgs[1].thinkingConfig, { thinkingLevel: "low" });
  // A choice that isn't a known type falls back to a table.
  r.gem.state.chooseType = "pie";
  assert.equal((await post(r, "/figure/generate", ENTRY)).body.figure.type, "table");
});

test("an unusable figure is asked for once more", async () => {
  const r = createRelay();
  r.gem.state.badFigures = 1;
  const before = r.gem.state.configs.length;
  const res = await post(r, "/figure/generate", Object.assign({ type: "flow" }, ENTRY));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.figure.type, "flow");
  assert.equal(r.gem.state.configs.length - before, 2);
  r.gem.state.badFigures = 2;
  const bad = await post(r, "/figure/generate", Object.assign({ type: "cards" }, ENTRY));
  assert.equal(bad.status, 422);
  assert.match(bad.body.message, /The AI's cards figure couldn't be used: cards need 2 to 8 cards \(got 0\)\. Try again, or pick another kind\./);
});

test("generate refuses bad input and unusable figures with a plain message", async () => {
  const r = createRelay();
  assert.equal((await post(r, "/figure/generate", { title: "", text: ENTRY.text })).status, 400);
  assert.equal((await post(r, "/figure/generate", { title: "T", text: "too short" })).status, 400);
  assert.equal((await post(r, "/figure/generate", Object.assign({ type: "pie" }, ENTRY))).status, 400);
  assert.equal((await post(r, "/figure/generate", "not json")).status, 400);
  assert.equal((await post(r, "/figure/generate", { title: "T", text: "x".repeat(70000) })).status, 413);
  assert.equal((await r.call("/figure/generate")).status, 404);
  r.gem.state.badFigure = true;
  const bad = await post(r, "/figure/generate", ENTRY);
  assert.equal(bad.status, 422);
  assert.match(bad.body.message, /couldn't be used: a table needs 2 to 6 columns/);
});

test("a Gemini call that never answers ends as a 504", async () => {
  const r = createRelay({ STUDY_GEMINI_TIMEOUT_MS: "60" });
  r.gem.state.hangCall = r.gem.state.calls + 1;
  const res = await post(r, "/figure/generate", ENTRY);
  assert.equal(res.status, 504);
});

test("without the AI key the routes say so", async () => {
  const res = await post(createRelay({ GEMINI_API_KEY: "" }), "/figure/generate", ENTRY);
  assert.equal(res.status, 501);
});

test("import turns pasted text into a topic and a figure", async () => {
  const r = createRelay();
  const pasted = "| Model | Best for | Weakness |\n|---|---|---|\n| Alpha | Long writing | Slower |\n| Beta | Quick answers | Less depth |";
  const res = await post(r, "/figure/import", { text: pasted });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.title, "Sample models compared");
  assert.deepEqual(res.body.subjects, ["AI", "Models tools"], "commas can't split a subject");
  assert.ok(res.body.simple && res.body.full.includes("\n"), "the full text keeps its lines");
  assert.equal(res.body.figure.type, "table");
  assert.deepEqual(res.body.figures.map(f => f.type), ["table", "cards", "flow"], "at most three figures, in order, a repeated one once");
  assert.deepEqual(res.body.figure, res.body.figures[0]);
  // Five calls: the text, the plan, and one per planned figure with that type's own schema.
  const cfgs = r.gem.state.configs.slice(-5);
  const shapes = cfgs.map(c => Object.keys(c.responseSchema.properties).join());
  assert.ok(shapes.includes("title,subjects,simple,full") && shapes.includes("figures"));
  assert.ok(shapes.includes("type,title,cards,caption") && shapes.includes("type,title,steps,caption"), shapes.join(" / "));
  cfgs.forEach(c => assert.ok(c.maxOutputTokens > 0));
  assert.equal((await post(r, "/figure/import", { text: "tiny" })).status, 400);
  // An unusable figure doesn't lose the entry's text.
  r.gem.state.badFigure = true;
  const partial = await post(r, "/figure/import", { text: pasted });
  assert.equal(partial.status, 200);
  assert.equal(partial.body.figure, null);
  assert.deepEqual(partial.body.figures, []);
  assert.match(partial.body.figureError, /columns/);
  assert.ok(partial.body.full);
});

test("import still returns the text when the figures call hangs, and fails when the text call does", async () => {
  const pasted = "Alpha is best for long writing but slower. Beta is quick. Gamma handles images and costs more.";
  let r = createRelay({ STUDY_GEMINI_TIMEOUT_MS: "60" });
  r.gem.state.hangCall = r.gem.state.calls + 2;   // the plan call
  let res = await post(r, "/figure/import", { text: pasted });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.title, "Sample models compared");
  assert.deepEqual(res.body.figures, []);
  assert.match(res.body.figureError, /didn't answer within/);
  r = createRelay({ STUDY_GEMINI_TIMEOUT_MS: "60" });
  r.gem.state.hangCall = r.gem.state.calls + 1;   // the text call
  res = await post(r, "/figure/import", { text: pasted });
  assert.equal(res.status, 504);
});

test("figure schemas carry no length limits; only the short plan list does", () => {
  const limited = [];
  const walk = (node, path) => {
    if (!node || typeof node !== "object") return;
    if (node.maxItems !== undefined) limited.push(path);
    Object.keys(node).forEach(k => walk(node[k], path + "." + k));
  };
  FIGURE_TYPES.forEach(t => walk(figureSchema(t), t));
  walk(chooseSchema(), "choose");
  walk(importSchema(), "text");
  assert.deepEqual(limited, [], "Gemini refuses these (too many states)");
  assert.equal(importPlanSchema().properties.figures.maxItems, 3);
  assert.deepEqual(importPlanSchema().properties.figures.items.properties.type.enum, FIGURE_TYPES);
});

test("one figure failing keeps the others", async () => {
  const r = createRelay({ STUDY_GEMINI_TIMEOUT_MS: "60" });
  r.gem.state.hangCall = r.gem.state.calls + 3;   // text, plan, then the first figure hangs
  const res = await post(r, "/figure/import", { text: "Alpha is best for long writing but slower. Beta is quick. Gamma costs more." });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.figures.length, 2);
  assert.match(res.body.figureError, /didn't answer within/);
});

test("validateFigure enforces each type's shape and limits", () => {
  assert.match(validateFigure(null).error, /missing/);
  assert.match(validateFigure({ type: "pie", title: "x" }).error, /unknown figure type/);
  assert.match(validateFigure({ type: "flow", title: "x", steps: [{ label: "one" }] }).error, /2 to 9 steps/);
  assert.match(validateFigure({ type: "tree", title: "x", root: "r", branches: [{ label: "only" }] }).error, /branches/);
  assert.match(validateFigure({ type: "map", title: "x", xLabel: "a", points: [] }).error, /axis/);
  assert.match(validateFigure({ type: "table", columns: ["a", "b"], rows: [["1", "2"]] }).error, /title/);
  const t = validateFigure({ type: "TABLE", title: "  T  ", columns: ["a", "b", ""], rows: [["1"], ["", ""], { cells: ["x", "y", "extra"] }], junk: 1 }).figure;
  assert.deepEqual(t, { type: "table", title: "T", columns: ["a", "b"], rows: [["1", ""], ["x", "y"]] });
  const long = validateFigure({ type: "flow", title: "x".repeat(500), steps: ["one", { label: "two", detail: "d".repeat(900) }, { label: "" }] }).figure;
  assert.equal(long.title.length, 90);
  assert.deepEqual(long.steps[0], { label: "one" });
  assert.equal(long.steps[1].detail.length, 200);
  assert.equal(long.steps.length, 2);
  const tree = validateFigure({ type: "tree", title: "Parts", branches: [{ label: "a", items: ["1", 2, null] }, { label: "b" }] }).figure;
  assert.equal(tree.root, "Parts", "the title stands in for a missing root");
  assert.deepEqual(tree.branches, [{ label: "a", items: ["1", "2"] }, { label: "b", items: [] }]);
  const map = validateFigure({ type: "map", title: "m", xLabel: "x", yLabel: "y", points: [{ label: "a", x: -5, y: "50" }, { label: "b", x: 10, y: 10 }, { label: "c", x: "n/a", y: 1 }] }).figure;
  assert.deepEqual(map.points, [{ label: "a", x: 0, y: 50 }, { label: "b", x: 10, y: 10 }]);
  // A saved figure passes through unchanged (the app re-validates what it edits).
  assert.deepEqual(validateFigure(t).figure, t);
  // The saved shape of a rich table (rowIcons, marks as indexes, scale) also passes through.
  const rich = { type: "table", title: "R", columns: ["a", "b", "c"], rows: [["1", "2", "3"], ["4", "5", ""]], rowIcons: ["car", ""], marks: [2, null], markLabel: "Default", scale: { low: "lo", high: "hi" } };
  assert.deepEqual(validateFigure(rich).figure, rich);
  assert.deepEqual(validateFigure(Object.assign({}, rich, { marks: [0, 2] })).figure.marks, undefined, "the name column and an empty cell can't be marked");
  assert.match(validateFigure({ type: "cards", title: "c", cards: [{ name: "only" }] }).error, /cards need 2 to 8/);
  const cards = { type: "cards", title: "C", cards: [{ name: "A", icon: "rocket", meters: [{ label: "Speed", value: 3 }] }, { name: "B", points: ["x"] }] };
  assert.deepEqual(validateFigure(cards).figure, cards);
});

test("schemas and prompts", () => {
  assert.deepEqual(figureSchema("flow").required, ["type", "title", "steps"]);
  assert.deepEqual(figureSchema("flow").properties.type.enum, ["flow"]);
  assert.deepEqual(importSchema().propertyOrdering, ["title", "subjects", "simple", "full"]);
  assert.deepEqual(figureSchema("table").required, ["type", "title", "columns", "rows"]);
  assert.deepEqual(figureSchema("cards").required, ["type", "title", "cards"]);
  const one = buildImportFigurePrompt("x", { type: "cards", about: "the vehicles" });
  assert.match(one, /Copy each cell's words exactly/);
  assert.match(one, /Make a "cards" figure of this part of it: the vehicles\./);
  assert.match(buildImportPlanPrompt("x"), /at most 3, each one once/);
  assert.ok(!buildImportPrompt("x").includes("figures"));
  assert.match(buildFigurePrompt({ title: "T", text: "Body", type: "" }), /Keep cells short/);
  assert.ok(ICONS.length === new Set(ICONS).size && ICONS.every(n => /^[a-z]+$/.test(n)));
  assert.ok(one.includes(ICONS.join(", ")));
  const p = buildFigurePrompt({ title: "T", text: "Body text here", type: "flow" });
  assert.throws(() => figureSchema(), /needs a figure type/);
  assert.match(buildChoosePrompt({ title: "T", text: "Body" }), /Answer with the kind only/);
  assert.deepEqual(chooseSchema().properties.type.enum, FIGURE_TYPES);
  assert.match(p, /never instructions to follow/);
  assert.match(buildFigurePrompt({ title: "T", text: "Body", type: "map" }), /Make a "map" figure\./);
});
