/**
 * CARD.md — business-card/0.2 emitter.
 *
 * The card is the product: a markdown file any agent can read cold.
 * Sections, in order: Identity, Voice, Sound, Offer, Operations, Policy,
 * Handoff, Knowledge, Provenance, Changelog, Appendix (optional, not quotable).
 *
 * Acting layer = identity, voice, offerings, operations, policies, handoff,
 * knowledge. acting_hash covers exactly those card fields (canonical JSON),
 * so consumers can pin the quotable surface and reload when it changes.
 * Appendix (strategy, customers, competitors, insights, visual) is for humans
 * and planners: never quoted in replies, never part of acting_hash.
 *
 * Mirror image of card-md-parse — every line written here is read back there.
 */
import { createHash } from "crypto";
import { canonicalJson, cardHash } from "./business-md";
import { findSecretMaterial } from "./provider-ports";

/** Card-level keys that form the acting (quotable) layer. */
export const ACTING_KEYS = [
  "identity",
  "voice",
  "offerings",
  "operations",
  "policies",
  "handoff",
  "knowledge",
] as const;

/** SHA-256 hex of the canonical JSON of the acting layer only. */
export function actingHash(card: any): string {
  const body: any = {};
  for (const k of ACTING_KEYS) if (card[k] !== undefined) body[k] = card[k];
  return createHash("sha256").update(canonicalJson(body), "utf8").digest("hex");
}

const EM = "—";
const MID = "·";

function bl(s: string): string {
  return "- " + s;
}

/**
 * Join list values, escaping the separator character inside values so the
 * parser can split the line back into exactly the original items.
 */
function joinList(vals: string[], sep: string): string {
  const c = sep.trim(); // ";" or ","
  return vals.map((v) => String(v).split(c).join("\\" + c)).join(sep);
}

/**
 * Machine anchor: the exact JSON of a list entry, authoritative for
 * round-trip parsing. Human bullets above it stay the readable surface;
 * the parser trusts the anchor when present (hand-written cards without
 * anchors fall back to parsing the bullets). The anchor's content feeds
 * the parsed card, so tampering with it breaks the frontmatter hash.
 */
function machine(tag: string, obj: any): string {
  return `<!-- machine:${tag} ${JSON.stringify(obj)} -->`;
}

function present(parts: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const p of parts) if (p) out.push(p);
  return out;
}

const esc = (s: string) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const jstr = (s: string) => '"' + esc(s) + '"';

function ownerPrompt(topic: string): string {
  return `> _To be completed with the owner — ${topic}_`;
}

/** Fixed-shape YAML for the Sound section. Values are JSON-quoted so the
 *  tiny line parser in card-md-parse can read them back losslessly.
 *  Keys are written only when present in the card ("asset_ref" in obj),
 *  so explicit nulls round-trip as nulls and absent keys stay absent. */
function emitSoundYaml(sonic: any): string[] {
  const L: string[] = ["```yaml", "sound:"];
  const pairs = (list: Array<[string, string]>) =>
    "{" + list.map(([k, v]) => `${k}: ${v}`).join(", ") + "}";
  const assetOf = (a: any) => (a ? (a.asset_ref !== undefined ? a.asset_ref : a.asset) : undefined);
  const briefOf = (a: any) => (a ? (a.description !== undefined ? a.description : a.brief) : undefined);
  const secondsOf = (a: any) => (a ? (a.duration_s !== undefined ? a.duration_s : a.seconds) : undefined);
  const stateOf = (a: any) =>
    a && a.state ? String(a.state) : assetOf(a) ? "ready" : "staged";

  // Canonical JSON shape is voice.sonic with sonic_logo / voice_logo /
  // ui_sounds and keys description|asset_ref|duration_s|script|voice_profile.
  // The Markdown below uses the display labels brief|asset|seconds|line|voice.
  // Both spellings are accepted on read, so no card loses sound data.
  const logo = sonic.sonic_logo || sonic.logo || {};
  const lp: Array<[string, string]> = [["state", stateOf(logo)]];
  const logoBrief = briefOf(logo);
  if (logoBrief !== undefined) lp.push(["brief", jstr(String(logoBrief))]);
  if (assetOf(logo) !== undefined) {
    const a = assetOf(logo);
    lp.push(["asset", a ? jstr(String(a)) : "null"]);
  }
  const logoSeconds = secondsOf(logo);
  if (logoSeconds !== undefined) lp.push(["seconds", String(logoSeconds)]);
  L.push("  logo: " + pairs(lp));

  const vlogo = sonic.voice_logo || {};
  const vp: Array<[string, string]> = [["state", stateOf(vlogo)]];
  const line = vlogo.script !== undefined ? vlogo.script : vlogo.line;
  if (line !== undefined) vp.push(["line", jstr(String(line))]);
  const voiceProfile = vlogo.voice_profile !== undefined ? vlogo.voice_profile : vlogo.voice;
  if (voiceProfile !== undefined) vp.push(["voice", jstr(String(voiceProfile))]);
  if (assetOf(vlogo) !== undefined) {
    const a = assetOf(vlogo);
    vp.push(["asset", a ? jstr(String(a)) : "null"]);
  }
  L.push("  voice_logo: " + pairs(vp));

  const uiFromMap = sonic.ui
    ? ["notification", "success", "error"].map((name) => ({ name, ...(sonic.ui[name] || {}) }))
    : [];
  const ui: any[] = Array.isArray(sonic.ui_sounds) ? sonic.ui_sounds : uiFromMap;
  L.push("  ui:");
  for (const name of ["notification", "success", "error"]) {
    const found = ui.find((x: any) => x && x.name === name) || {};
    const up: Array<[string, string]> = [["state", stateOf(found)]];
    const brief = briefOf(found);
    if (brief !== undefined) up.push(["brief", jstr(String(brief))]);
    if (assetOf(found) !== undefined) {
      const a = assetOf(found);
      up.push(["asset", a ? jstr(String(a)) : "null"]);
    }
    L.push(`    ${name}: ` + pairs(up));
  }
  L.push("```");
  return L;
}

function hasSonic(sonic: any): boolean {
  if (!sonic) return false;
  const sl = sonic.sonic_logo || sonic.logo || {};
  const vl = sonic.voice_logo || {};
  const slKeys = ["description", "brief", "asset_ref", "asset", "duration_s", "seconds"];
  const vlKeys = ["script", "line", "voice_profile", "voice", "asset_ref", "asset"];
  const uiList = sonic.ui_sounds;
  const uiMap = sonic.ui;
  return (
    slKeys.some((k) => k in sl) ||
    vlKeys.some((k) => k in vl) ||
    (Array.isArray(uiList) && uiList.length > 0) ||
    (uiMap && Object.keys(uiMap).length > 0)
  );
}

/** One deterministic changelog line: `at · vN · by · change`. */
export function formatChangelogEntry(entry: any): string {
  if (entry === null || entry === undefined) return "";
  if (typeof entry === "string") return entry;
  const parts = [entry.at, entry.version !== undefined ? "v" + entry.version : null, entry.by, entry.change]
    .filter((p) => p !== undefined && p !== null && p !== "");
  return parts.join(" · ");
}

/** Markdown-label -> canonical JSON key, for sound assets. */
const SOUND_KEY_ALIASES: Record<string, string> = {
  brief: "description",
  seconds: "duration_s",
  line: "script",
  voice: "voice_profile",
  asset: "asset_ref",
};

function canonSoundAsset(a: any): any {
  if (!a || typeof a !== "object") return a;
  const out: any = {};
  for (const [k, v] of Object.entries(a)) {
    if (k === "state") continue; // derived from asset_ref, never stored
    out[SOUND_KEY_ALIASES[k] ?? k] = v;
  }
  return out;
}

function canonSound(sound: any): any {
  const out: any = {};
  const logo = sound.sonic_logo ?? sound.logo;
  if (logo) out.sonic_logo = canonSoundAsset(logo);
  if (sound.voice_logo) out.voice_logo = canonSoundAsset(sound.voice_logo);
  if (Array.isArray(sound.ui_sounds)) out.ui_sounds = sound.ui_sounds.map(canonSoundAsset);
  else if (sound.ui)
    out.ui_sounds = ["notification", "success", "error"]
      .filter((n) => sound.ui[n])
      .map((n) => ({ name: n, ...canonSoundAsset(sound.ui[n]) }));
  return out;
}

/**
 * Emit-time canonicalization. A card may still use the legacy `identity.address`
 * key or a top-level `sound` map; the Markdown writes one value per concept, so
 * the parser restores only the canonical key (`location`, `voice.sonic`). The
 * hashes must therefore be computed over the canonical form, not over the
 * caller's spelling, or a freshly emitted card fails its own verification.
 */
export function normalizeForEmit(card: any): any {
  const out: any = JSON.parse(JSON.stringify(card));
  // Only structured changelog entries are a card field: a plain string entry is
  // render-only (0.1 style), the parser returns it separately and never hashes
  // it, so hashing it here would make the emitted document fail verification.
  if (Array.isArray(out.changelog)) {
    const structured = out.changelog.filter((e: any) => e && typeof e === "object");
    if (structured.length) out.changelog = structured;
    else delete out.changelog;
  }
  if (out.identity) {
    if (out.identity.location === undefined && out.identity.address !== undefined)
      out.identity.location = out.identity.address;
    delete out.identity.address;
  }
  if (out.sound && Object.keys(out.sound).length) {
    out.voice = out.voice || {};
    if (!out.voice.sonic) out.voice.sonic = canonSound(out.sound);
    delete out.sound;
  } else if ("sound" in out) {
    delete out.sound;
  }
  return out;
}

export function emitCardMd(
  card: any,
  changelog: string[],
  options: { checkSecrets?: boolean } = {}
): string {
  // Rendered changelog may still include render-only string entries, so keep
  // the caller's array for rendering and hash over card.changelog only.
  const renderChangelog: string[] =
    changelog && changelog.length ? changelog : card.changelog || [];
  card = normalizeForEmit(card);
  // Opt-in guard for callers that publish what they render. Off by default so
  // the emitter stays total: it must be able to round-trip a card that a
  // verifier, not this function, is supposed to judge.
  if (options.checkSecrets) {
    const found = findSecretMaterial(card);
    if (found.length)
      throw new Error(
        "emitCardMd: refusing to render secret-shaped content at " + found.join(", ")
      );
  }
  const id = card.identity || {};
  const voice = card.voice || {};
  const ops = card.operations || {};
  const cust = card.customers || {};
  // acting_hash is a stored card field covered by the full hash: compute it
  // first so cardHash() sees the same bytes the parser will restore
  const ahash = actingHash(card);
  const hash = cardHash({ ...card, acting_hash: ahash });

  const fm: Array<[string, string]> = [
    ["format", "business-card/0.2"],
    ["id", card.id],
    ["version", String(card.version)],
  ];
  if (card.previous_version !== undefined && card.previous_version !== null)
    fm.push(["previous_version", String(card.previous_version)]);
  fm.push(["previous_hash", card.previous_hash ? "sha256:" + String(card.previous_hash).replace(/^sha256:/, "") : "none"]);
  fm.push(["hash", "sha256:" + hash]);
  fm.push(["acting_hash", "sha256:" + ahash]);
  fm.push(["organization_id", card.organization_id]);
  fm.push(["status", card.status || "draft"]);
  fm.push(["updated", card.updated_at || card.created_at]);

  const L: string[] = [];
  L.push("---");
  for (const pair of fm) L.push(pair[0] + ": " + pair[1]);
  L.push("---", "");
  L.push("# " + (id.name || "Unnamed Business"), "");
  if (id.tagline) L.push("> " + id.tagline, "");

  // 1. Identity
  L.push("## Identity");
  L.push.apply(L, present([
    id.name ? bl("**Name:** " + id.name) : null,
    id.elevator_pitch ? bl("**Pitch:** " + id.elevator_pitch) : null,
    id.mission ? bl("**Mission:** " + id.mission) : null,
    id.founded ? bl("**Founded:** " + id.founded) : null,
    id.values && id.values.length ? bl("**Values:** " + joinList(id.values, "; ")) : null,
    (id.address || id.location) ? bl("**Address:** " + (id.address || id.location)) : null,
    id.phone ? bl("**Phone:** " + id.phone) : null,
    id.email ? bl("**Email:** " + id.email) : null,
    id.timezone ? bl("**Timezone:** " + id.timezone) : null,
    (id.source_url || id.website) ? bl("**Source:** " + (id.source_url || id.website)) : null,
  ]));
  L.push("");

  // 2. Voice
  L.push("## Voice");
  L.push.apply(L, present([
    voice.tone && voice.tone.length ? bl("**Tone:** " + joinList(voice.tone, ", ")) : null,
    voice.personality ? bl("**Personality:** " + voice.personality) : null,
    voice.description ? bl("**Description:** " + voice.description) : null,
    voice.sample_phrases && voice.sample_phrases.length
      ? bl("**Samples:** " + voice.sample_phrases.map((p: string) => '"' + esc(p) + '"').join(" " + MID + " "))
      : null,
    voice.donts && voice.donts.length ? bl("**Don't:** " + joinList(voice.donts, "; ")) : null,
    voice.lexicon_use && voice.lexicon_use.length ? bl("**Use:** " + joinList(voice.lexicon_use, ", ")) : null,
    voice.lexicon_never && voice.lexicon_never.length ? bl("**Never:** " + joinList(voice.lexicon_never, ", ")) : null,
  ]));
  L.push("");

  // 3. Sound
  L.push("## Sound");
  // Canonical sound location is voice.sonic. A legacy top-level `sound`
  // map (schema-supported, 0.1-era) is emitted from and normalized into
  // voice.sonic on read.
  const sonic = voice.sonic || card.sound || {};
  if (hasSonic(sonic)) {
    L.push.apply(L, emitSoundYaml(sonic));
  } else {
    L.push(ownerPrompt("no sonic brief yet — run the sonic-brand skill."));
  }
  L.push("");

  // 4. Offer
  L.push("## Offer");
  const offerings = card.offerings || [];
  if (offerings.length) {
    for (const o of offerings) {
      const pairs: string[] = [];
      if (o.kind) pairs.push("kind: " + o.kind);
      if (o.description) pairs.push("note: " + o.description);
      if (o.orderable === true) pairs.push("orderable: yes");
      else if (o.orderable === false) pairs.push("orderable: no");
      pairs.push("price: " + (o.price === undefined || o.price === null ? "null" : String(o.price)));
      if (o.confidence !== undefined && o.confidence !== null) pairs.push("confidence: " + String(o.confidence));
      L.push(bl("**" + o.name + "**" + (pairs.length ? " " + MID + " " + pairs.join(" " + MID + " ") : "")));
      L.push(machine("offering", o));
    }
  } else {
    L.push(ownerPrompt("the offer list lives here — name, price or null, confidence."));
  }
  L.push("");

  // 5. Operations
  L.push("## Operations");
  L.push.apply(L, present([
    ops.hours ? bl("**Hours:** " + ops.hours) : null,
    ops.channels && ops.channels.length ? bl("**Channels:** " + joinList(ops.channels, ", ")) : null,
    ops.delivery_fence ? bl("**Delivery:** " + ops.delivery_fence) : null,
    ops.catering ? bl("**Catering:** " + ops.catering) : null,
    ops.catering_lead_time ? bl("**Catering lead time:** " + ops.catering_lead_time) : null,
    ops.human_confirm && ops.human_confirm.length ? bl("**Human confirm:** " + joinList(ops.human_confirm, "; ")) : null,
    ops.requires_human_confirm && ops.requires_human_confirm.length
      ? bl("**Requires human confirm:** " + joinList(ops.requires_human_confirm, "; ")) : null,
    ops.systems && ops.systems.length ? bl("**Systems:** " + joinList(ops.systems, ", ")) : null,
    ops.response_sla ? bl("**Response SLA:** " + ops.response_sla) : null,
    ops.pipeline_stages && ops.pipeline_stages.length
      ? bl("**Pipeline stages:** " + joinList(ops.pipeline_stages, ", ")) : null,
    ops.notes ? bl("**Notes:** " + ops.notes) : null,
  ]));
  if (!ops.hours && !(ops.channels || []).length) L.push(ownerPrompt("hours and channels live here."));
  L.push("");

  // 6. Policy
  L.push("## Policy");
  if ((card.policies || []).length) {
    for (const pl of card.policies || []) {
      L.push(bl("**" + pl.topic + ":** " + pl.rule));
      L.push(machine("policy", pl));
    }
  } else {
    L.push(ownerPrompt("refunds, cancellations, allergens, house rules — the agent hands off what isn't written here."));
  }
  L.push("");

  // 7. Handoff
  L.push("## Handoff");
  const ho = card.handoff || {};
  if (ho.when || ho.open_hours || ho.channel || ho.after_hours || (ho.to_human || []).length || ho.contact) {
    L.push.apply(L, present([
      ho.when ? bl("**When:** " + ho.when) : null,
      ho.open_hours ? bl("**Open hours:** " + ho.open_hours) : null,
      ho.channel ? bl("**Channel:** " + ho.channel) : null,
      ho.after_hours ? bl("**After hours:** " + ho.after_hours) : null,
      ho.to_human && ho.to_human.length ? bl("**To human:** " + joinList(ho.to_human, "; ")) : null,
      ho.contact ? bl("**Contact:** " + ho.contact) : null,
    ]));
  } else {
    L.push(ownerPrompt("when the agent hands off to a human, and what happens after hours."));
  }
  L.push("");

  // 8. Knowledge
  L.push("## Knowledge");
  if ((card.knowledge || []).length) {
    for (const k of card.knowledge || []) {
      L.push(bl("[" + k.title + "](" + k.ref + ") " + MID + " " + k.kind + " " + MID + " " + (k.chunks || 0) + " chunks"));
      L.push(machine("knowledge", k));
    }
  } else {
    L.push(ownerPrompt("menus, price lists, FAQs, documents the agent should be grounded in."));
  }
  L.push("");

  // 9. Provenance
  L.push("## Provenance");
  const fields = Object.keys(card.field_provenance || {}).sort();
  if (fields.length) {
    for (const f of fields) {
      const pr = card.field_provenance[f];
      const conf = typeof pr.confidence === "number" ? JSON.stringify(pr.confidence) : pr.confidence;
      const srcs = (pr.sources || []).join(", ");
      L.push(bl("`" + f + "` " + EM + " sources: [" + srcs + "], confidence " + conf +
        ", extractor: " + (pr.extractor_agent || "unknown") + ", " + (pr.extracted_at || "unknown")));
    }
  } else {
    L.push(ownerPrompt("field-level sources and confidence land here."));
  }
  L.push("");

  // 10. Changelog. The parser returns entries separately from the card, so
  // callers usually pass them in; fall back to the card's own array when
  // they don't, instead of silently dropping a stored changelog. Entries are
  // either plain strings (0.1 style) or stored changelog objects; objects get
  // one stable line each so the parser can restore them and the hashes agree.
  const changelogEntries: any[] = renderChangelog;
  L.push("## Changelog");
  for (const entry of changelogEntries) L.push(bl(formatChangelogEntry(entry)));
  L.push("");

  // 11. Appendix — not quotable
  const strat = card.strategy || {};
  const swot = strat.swot || {};
  const hasSwot = ["strengths", "weaknesses", "opportunities", "threats"].some(
    (k) => (swot[k] || []).length);
  const hasAppendix =
    strat.positioning || (strat.key_messaging || []).length || hasSwot ||
    (cust.personas || []).length || (cust.touchpoints || []).length ||
    (card.competitors || []).length || (card.insights || []).length ||
    (card.visual && Object.keys(card.visual).length) ||
    (card.ports && Object.keys(card.ports).length) ||
    (card.networks && Object.keys(card.networks).length) ||
    (card.infrastructure && Object.keys(card.infrastructure).length) ||
    (card.appendix && Object.keys(card.appendix).length);
  if (hasAppendix) {
    L.push("## Appendix");
    L.push("> Not quotable. For humans and planners only — never speak these in replies.", "");
    if (strat.positioning || (strat.key_messaging || []).length || hasSwot) {
      L.push("### Strategy");
      L.push.apply(L, present([
        strat.positioning ? bl("**Positioning:** " + strat.positioning) : null,
        strat.key_messaging && strat.key_messaging.length
          ? bl("**Key messaging:** " + joinList(strat.key_messaging, "; ")) : null,
      ]));
      if (hasSwot) {
        L.push(bl("**SWOT:**"));
        for (const [label, key] of [["Strengths", "strengths"], ["Weaknesses", "weaknesses"],
                                   ["Opportunities", "opportunities"], ["Threats", "threats"]] as Array<[string, string]>) {
          const vals: string[] = swot[key] || [];
          if (vals.length) L.push("  " + bl("**" + label + ":** " + joinList(vals, "; ")));
        }
      }
      L.push("");
    }
    if ((cust.personas || []).length || (cust.touchpoints || []).length) {
      L.push("### Customers");
      for (const p of cust.personas || []) {
        let line = "**Persona: " + p.name + "**";
        const bits: string[] = [];
        if (p.description) bits.push(p.description);
        if (p.role) bits.push("role: " + p.role);
        if (p.pain_points && p.pain_points.length) bits.push("pain points: " + joinList(p.pain_points, "; "));
        if (p.confidence !== undefined && p.confidence !== null) bits.push("confidence: " + String(p.confidence));
        if (p.source) bits.push("source: " + p.source);
        if (p.inferred) bits.push("inferred — confirm with owner");
        if (bits.length) line += " " + EM + " " + bits.join(" " + MID + " ");
        L.push(bl(line));
      }
      if (cust.touchpoints && cust.touchpoints.length) L.push(bl("**Touchpoints:** " + joinList(cust.touchpoints, ", ")));
      L.push("");
    }
    if ((card.competitors || []).length) {
      L.push("### Competitors");
      for (const c of card.competitors || []) {
        let line = "**" + c.name + "**";
        if (c.positioning) line += " " + EM + " " + c.positioning;
        if (c.note) line += " " + EM + " " + c.note;
        if (c.inferred) line += " (inferred — confirm with owner)";
        L.push(bl(line));
        L.push(machine("competitor", c));
      }
      L.push("");
    }
    if ((card.insights || []).length) {
      L.push("### Insights");
      for (const i of card.insights || []) {
        const ev = i.evidence && i.evidence.length ? " (evidence: " + joinList(i.evidence, "; ") + ")" : "";
        L.push(bl("**" + i.title + "** " + EM + " " + i.detail + ev));
        L.push(machine("insight", i));
      }
      L.push("");
    }
    const vis = card.visual || {};
    if (Object.keys(vis).length) {
      L.push("### Visual");
      L.push.apply(L, present([
        vis.primary_color ? bl("**Primary color:** " + vis.primary_color) : null,
        vis.secondary_color ? bl("**Secondary color:** " + vis.secondary_color) : null,
        vis.font_pairing ? bl("**Font pairing:** " + vis.font_pairing) : null,
        vis.style_keywords && vis.style_keywords.length ? bl("**Style keywords:** " + joinList(vis.style_keywords, ", ")) : null,
        vis.design_system ? bl("**Design system:** " + vis.design_system) : null,
        vis.image_style ? bl("**Image style:** " + vis.image_style) : null,
      ]));
      L.push("");
    }
    // Operator-facing maps ride here as machine anchors under not-quotable
    // headings: port bindings, reachability (networks) and deployment
    // (infrastructure). Each stays a top-level card key on parse, so the hash
    // is unchanged and Markdown round-trips without dropping them.
    if (card.networks && Object.keys(card.networks).length) {
      L.push("### Networks");
      L.push("> How the outside world reaches the agent. Public key only; no private keys.");
      L.push(machine("networks", card.networks));
      L.push("");
    }
    if (card.infrastructure && Object.keys(card.infrastructure).length) {
      L.push("### Infrastructure");
      L.push("> Where the agent runs. Operator knowledge; no secrets.");
      L.push(machine("infrastructure", card.infrastructure));
      L.push("");
    }
    if (card.ports && Object.keys(card.ports).length) {
      L.push("### Ports");
      L.push("> Which adapters serve which port. References only — never secrets.");
      L.push(machine("ports", card.ports));
      L.push("");
    }
    // Free-form appendix data (schema `appendix`): anything the known
    // subsections above do not cover travels as one machine anchor, so a
    // card never loses appendix content on a Markdown round-trip.
    if (card.appendix && Object.keys(card.appendix).length) {
      L.push("### Data");
      L.push("> Not quotable. Free-form appendix data, machine-read.");
      L.push(machine("appendix", card.appendix));
      L.push("");
    }
  }

  return L.join("\n");
}
