import { describe, expect, it } from "vitest"
import { FIXTURE_CATALOG } from "@/test/workspace-fixtures"
import { parseCatalogSnapshot, parseSuiteInput, selectCatalog } from "./data"
import { FILE_CATALOG, FILE_INPUT } from "@/test/local-file-fixture"

describe("reference-only protocol catalog", () => {
  it("reads compact previews without accepting partial Case definitions or ambiguous labels", () => {
    const projected = selectCatalog(FIXTURE_CATALOG, "quick_options")
    const first = FIXTURE_CATALOG.test_cases[0]
    const label = { id: first.id, key: first.key, name: first.name }
    expect(projected.test_cases).toEqual([])
    expect(projected.suites).toEqual(FIXTURE_CATALOG.suites)
    expect(parseCatalogSnapshot(projected).case_labels?.[0]).toEqual(label)
    for (const labels of [null, {}, [label, label], [{ ...label, id: "bad" }], [{ ...label, definitions: {} }]]) {
      expect(() => parseCatalogSnapshot({ ...projected, case_labels: labels })).toThrow()
    }
    expect(() => parseCatalogSnapshot({ ...FIXTURE_CATALOG, case_labels: [label] })).toThrow()
  })

  it("preserves optional case descriptions and accepts existing cases without the field", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    delete catalog.test_cases[0].description
    expect(parseCatalogSnapshot(catalog).test_cases[0]).not.toHaveProperty("description")
    for (const description of ["", "Purpose: Verify a response.\nCoverage limits: One request."]) {
      catalog.test_cases[0].description = description
      const before = structuredClone(catalog)
      expect(parseCatalogSnapshot(catalog).test_cases[0].description).toBe(description)
      expect(catalog).toEqual(before)
    }
  })

  it.each([null, undefined, 7, false, [], {}])("rejects a non-string case description without modifying the input: %j", description => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    Object.assign(catalog.test_cases[0], { description })
    const before = structuredClone(catalog)
    expect(() => parseCatalogSnapshot(catalog)).toThrow()
    expect(catalog).toEqual(before)
  })

  it("parses only explicit current file declarations without reinterpreting ordinary object inputs", () => {
    expect(parseCatalogSnapshot(FILE_CATALOG)).toEqual(FILE_CATALOG)
    expect(parseSuiteInput(FILE_INPUT)).toEqual(FILE_INPUT)
    expect(parseSuiteInput({ ...FILE_INPUT, file: { ...FILE_INPUT.file, media_types: ["image/png"], max_bytes: 1 } })).toMatchObject({ type: "file" })
    const ordinary = { key: "asset", label: "Asset", type: "object", default: { asset_ref: "ordinary-json" }, bindings: [] }
    expect(parseSuiteInput(ordinary)).toEqual(ordinary)
    for (const invalid of [
      { ...FILE_INPUT, required: false }, { ...FILE_INPUT, default: "image" }, { ...FILE_INPUT, unit: "bytes" },
      { ...FILE_INPUT, enum: [] }, { ...FILE_INPUT, minimum: 1 }, { ...FILE_INPUT, maximum: 10 },
      { ...FILE_INPUT, file: undefined }, { ...FILE_INPUT, file_input: FILE_INPUT.file },
      ...[0, 1048577, 1.5].map(max_bytes => ({ ...FILE_INPUT, file: { ...FILE_INPUT.file, max_bytes } })),
      ...[[], ["image/png", "image/png"], ["image/gif"]].map(media_types => ({ ...FILE_INPUT, file: { ...FILE_INPUT.file, media_types } })),
      { ...FILE_INPUT, file: { ...FILE_INPUT.file, encoding: "base64" } },
      { ...FILE_INPUT, file: { ...FILE_INPUT.file, path: "private" } }, { ...ordinary, file: FILE_INPUT.file },
    ]) {
      const before = structuredClone(invalid)
      expect(() => parseSuiteInput(invalid)).toThrow()
      expect(invalid).toEqual(before)
    }
  })

  it("keeps saved performance plans available in the quick-test catalog", () => {
    const catalog = selectCatalog(FIXTURE_CATALOG, "quick_test")
    expect(catalog.plans).toEqual(FIXTURE_CATALOG.plans)
    expect(catalog.plans.some(plan => plan.performance)).toBe(true)
    expect(parseCatalogSnapshot(catalog).plans).toEqual(catalog.plans)
    expect(selectCatalog(FIXTURE_CATALOG, "connections").plans).toEqual([])
    expect(selectCatalog(FIXTURE_CATALOG, "definitions").plans).toEqual([])
  })

  it("accepts mapping protocol subsets", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.models[0].protocols = ["openai-chat", "openai-responses"]
    catalog.channel_models[0].protocols = ["openai-responses"]
    expect(parseCatalogSnapshot(catalog).channel_models[0].protocols).toEqual(["openai-responses"])
    catalog.channel_models[0].protocols = ["anthropic-messages"]
    expect(() => parseCatalogSnapshot(catalog)).toThrow()
  })

  it("rejects superseded model and mapping fields without changing input", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    const old = { ...catalog.models[0], protocol: "openai-chat" } as Record<string, unknown>
    delete old.protocols
    const input = { ...catalog, models: [old, ...catalog.models.slice(1)] }
    const before = structuredClone(input)
    expect(() => parseCatalogSnapshot(input)).toThrow()
    expect(input).toEqual(before)
    const missing = { ...catalog.channel_models[0] } as Record<string, unknown>
    delete missing.protocols
    expect(() => parseCatalogSnapshot({ ...catalog, channel_models: [missing, ...catalog.channel_models.slice(1)] })).toThrow()
  })
  it("parses the current contract with unpinned references and root seed", () => {
    const parsed = parseCatalogSnapshot(FIXTURE_CATALOG)
    expect(parsed.plans[0]).toMatchObject({ protocol: "openai-chat", seed: 1 })
    expect(parsed.plans[0]).not.toHaveProperty("model_ids")
    expect(parsed.suites[0].cases[0]).toEqual({ case_id: FIXTURE_CATALOG.test_cases[0].id })
  })
  it("preserves a dangling reference for run-time diagnostics rather than rejecting the whole catalog", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.suites[0].cases[0].case_id = "10000000-0000-4000-8000-000000000099"
    catalog.plans[0].entries[0].target_id = "10000000-0000-4000-8000-000000000098"
    expect(parseCatalogSnapshot(catalog).plans[0].entries[0].target_id).toBe(catalog.plans[0].entries[0].target_id)
  })
  it("rejects old pinned members and model-bound plans without modifying input", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    Object.assign(catalog.suites[0].cases[0], { revision: 1 })
    const before = structuredClone(catalog); expect(() => parseCatalogSnapshot(catalog)).toThrow(); expect(catalog).toEqual(before)
    const plan = structuredClone(FIXTURE_CATALOG); Object.assign(plan.plans[0], { model_ids: [] }); expect(() => parseCatalogSnapshot(plan)).toThrow()
    expect(() => parseCatalogSnapshot({ ...FIXTURE_CATALOG, schema_version: 3 })).toThrow()
  })
  it("keeps repeated references distinct while rejecting duplicate entry identity", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    const entry = { ...catalog.plans[0].entries[0], entry_id: "10000000-0000-4000-8000-000000000099" }
    catalog.plans[0].entries.push(entry); catalog.plans[0].entry_count = 2
    expect(parseCatalogSnapshot(catalog).plans[0].entries).toHaveLength(2)
    entry.entry_id = catalog.plans[0].entries[0].entry_id; expect(() => parseCatalogSnapshot(catalog)).toThrow()
  })
  it("rejects unsafe channel addresses and strips unrecognized credential fields", () => {
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.channels[0].base_url = "https://user:password@example.test"; expect(() => parseCatalogSnapshot(catalog)).toThrow()
    catalog.channels[0].base_url = "https://example.test"; Object.assign(catalog.channels[0], { api_key: "hidden" })
    expect(JSON.stringify(parseCatalogSnapshot(catalog))).not.toContain("hidden")
  })
})
