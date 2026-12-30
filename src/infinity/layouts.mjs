import { readTrustedJson, reply } from "../billing/http.mjs";
import { createVault } from "../members/vault.mjs";
import { WIDGETS } from "../../design-preview/public/assets/js/model.js";

const RECORD = "presets";
const LIMIT = 8;
const WIDGET_IDS = new Set(WIDGETS.map(widget => widget.id));
const snapshot = record => ({ version: record?.version ?? 0, presets: record?.value?.presets ?? [] });

function validatedWidgets(value) {
  if (!Array.isArray(value) || value.length !== WIDGET_IDS.size) return null;
  const seen = new Set();
  const widgets = [];
  for (const widget of value) {
    if (!widget || !WIDGET_IDS.has(widget.id) || seen.has(widget.id) ||
        (widget.size !== "small" && widget.size !== "wide") || typeof widget.on !== "boolean") return null;
    seen.add(widget.id);
    widgets.push({ id: widget.id, size: widget.size, on: widget.on });
  }
  return widgets;
}

export async function layoutPresets(request, { config, openDatabase }, vaultId, now) {
  const vault = createVault({ db: openDatabase(), keys: config.keys, vaultId: `preset:${vaultId}`, now });
  const current = async () => snapshot((await vault.pull(0)).records.find(record => record.key === RECORD));
  if (request.method === "GET") return reply(200, await current());

  const body = await readTrustedJson(request, config.rp.origin);
  if (!body || !Number.isSafeInteger(body.version) || body.version < 0 || !["save", "delete"].includes(body.action)) {
    return reply(400, { error: "invalid_request" });
  }

  const { version, presets } = await current();
  if (version !== body.version) return reply(409, { error: "stale_layouts", version, presets });
  let next;
  if (body.action === "save") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const widgets = validatedWidgets(body.widgets);
    if (!name || name.length > 48 || !widgets) return reply(400, { error: "invalid_preset" });
    if (presets.length >= LIMIT) return reply(409, { error: "preset_limit", version, presets });
    if (presets.some(preset => preset.name.toLowerCase() === name.toLowerCase())) {
      return reply(409, { error: "duplicate_name", version, presets });
    }
    next = [...presets, { id: crypto.randomUUID(), name, widgets }];
  } else {
    next = presets.filter(preset => preset.id !== body.id);
    if (next.length === presets.length) return reply(400, { error: "invalid_preset" });
  }

  const { saved, conflicts } = await vault.push([{ key: RECORD, base: version, value: { presets: next } }]);
  if (saved.length) return reply(200, { version: saved[0].version, presets: next });
  return reply(409, { error: "stale_layouts", ...snapshot(conflicts[0]) });
}
