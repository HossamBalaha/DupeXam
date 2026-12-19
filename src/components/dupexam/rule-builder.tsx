"use client";

/** The visual rule builder — the Smart Organizer's composable surface: ordered rules (first match wins), each a join of conditions (extension list, name substring, name regex, size floor/ceiling, magic format), each routing its matches into a named folder, with a catch-all for the unmatched. The rule sets persist to localStorage and feed the organizer's rules technique. A live sample check names the exact verdict per rule so a rule's reach is visible before it ever moves a file. */
import * as React from "react";
import { ArrowDown, ArrowUp, FolderInput, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIde } from "@/components/dupexam/ide-state";
import { ParseSize } from "@/lib/dupexam/utils";
import { LoadRuleSets, SaveRuleSets, RuleMatches, type OrganizeRule, type OrganizeRuleSet } from "@/lib/dupexam/organizer";

/** A fresh rule id (a stable counter suffices — the ids are list keys, not security tokens). */
let ruleSeq = 0;
function NextRuleId(): string {
  ruleSeq += 1;
  return `rule-${Date.now().toString(36)}-${ruleSeq}`;
}

/** The condition kinds' labels (the picker + the rendered chips). */
const CONDITION_KINDS: { Id: OrganizeRule["Conditions"][number]["Kind"]; Label: string; Placeholder: string; Hint: string }[] = [
  { Id: "ext", Label: "Extension is", Placeholder: ".png, .jpg, .webp", Hint: "A comma- or space-separated extension list." },
  { Id: "name-contains", Label: "Name contains", Placeholder: "copy", Hint: "A case-insensitive substring of the file name." },
  { Id: "name-regex", Label: "Name matches", Placeholder: "^IMG_(\\d{4})", Hint: "A JavaScript regular expression (case-insensitive)." },
  { Id: "size-min", Label: "Size at least", Placeholder: "10 MB", Hint: "A size string — the file must be at least this big." },
  { Id: "size-max", Label: "Size at most", Placeholder: "500 KB", Hint: "A size string — the file must be at most this big." },
  { Id: "magic", Label: "True format is", Placeholder: "PDF documents", Hint: "The magic-byte label the fingerprint pass detects." },
];

/** The shared rule-builder core — the aux dialog's body AND the Smart Organizer tab's embedded panel both render it. The optional onSaved hook lets the embedded instance offer "use this set now" (the organizer tab switches its technique and rule-set pick to the just-saved set); the dialog instance passes none. */
export function RuleBuilderCore({ onSaved, embedded }: { onSaved?: (set: OrganizeRuleSet) => void; embedded?: boolean }) {
  // The IDE context.
  const ide = useIde();
  // The loaded + drafted rule sets (a local draft — the save is explicit).
  const [sets, setSets] = React.useState<OrganizeRuleSet[]>(() => LoadRuleSets());
  const [activeId, setActiveId] = React.useState<string>(() => LoadRuleSets()[0]?.Id ?? "");
  const [label, setLabel] = React.useState(() => LoadRuleSets()[0]?.Label ?? "My first rule set");
  const [rules, setRules] = React.useState<OrganizeRule[]>(() => LoadRuleSets()[0]?.Rules ?? []);
  const [catchAll, setCatchAll] = React.useState(() => LoadRuleSets()[0]?.CatchAll ?? "");
  // The sample filename (the live verdict strip).
  const [sampleName, setSampleName] = React.useState("Report 2026 - copy.pdf");

  // The active set (the draft's target).
  const activeSet = sets.find((set) => set.Id === activeId) ?? null;

  /** Load one set into the draft. */
  const loadSet = (set: OrganizeRuleSet) => {
    setActiveId(set.Id);
    setLabel(set.Label);
    setRules(set.Rules.map((rule) => ({ ...rule, Conditions: rule.Conditions.map((condition) => ({ ...condition })) })));
    setCatchAll(set.CatchAll);
  };

  /** The rule-set save (the explicit persistence — a toast names the outcome). */
  const save = () => {
    // The label gate (an empty label is a preview artifact, not a saved set).
    if (!label.trim()) {
      ide.Toast("Name the rule set before saving it.", "warning", "A label is required");
      return;
    }
    // The upsert (a new id when none is active; an overwrite of the active set otherwise).
    const next: OrganizeRuleSet = { Id: activeId || `set-${Date.now().toString(36)}`, Label: label.trim(), Rules: rules, CatchAll: catchAll.trim() };
    const others = sets.filter((set) => set.Id !== next.Id);
    const saved = SaveRuleSets([...others, next].sort((a, b) => a.Label.localeCompare(b.Label)));
    if (!saved) {
      ide.Toast("The rule set could not be saved (storage full or unavailable).", "danger", "Save failed");
      return;
    }
    setSets([...others, next].sort((a, b) => a.Label.localeCompare(b.Label)));
    setActiveId(next.Id);
    ide.Toast(`Saved "${next.Label}" (${next.Rules.length} rules) — pick it in the organizer's Rule Builder set technique.`, "success", "Rule set saved");
    onSaved?.(next);
  };

  /** The new-rule append. */
  const addRule = () => {
    setRules((prev) => [...prev, { Id: NextRuleId(), Folder: `Folder ${prev.length + 1}`, Conditions: [{ Kind: "ext", Value: "" }], Match: "all" }]);
  };

  /** The rule mutation helpers. */
  const patchRule = (id: string, patch: Partial<OrganizeRule>) => {
    setRules((prev) => prev.map((rule) => (rule.Id === id ? { ...rule, ...patch } : rule)));
  };
  const patchCondition = (ruleId: string, index: number, patch: Partial<OrganizeRule["Conditions"][number]>) => {
    setRules((prev) => prev.map((rule) => (rule.Id === ruleId ? { ...rule, Conditions: rule.Conditions.map((condition, idx) => (idx === index ? { ...condition, ...patch } : condition)) } : rule)));
  };
  const removeRule = (id: string) => {
    setRules((prev) => prev.filter((rule) => rule.Id !== id));
  };
  const moveRule = (index: number, delta: number) => {
    setRules((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) {
        return prev;
      }
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  /** The live sample verdict (the first matching rule — the exact walk the organizer runs). */
  const sampleVerdict = React.useMemo(() => {
    // The sample file (a synthetic shape the shared RuleMatches evaluator reads).
    const dot = sampleName.lastIndexOf(".");
    const sampleFile = { Idx: 0, RelPath: sampleName, Name: sampleName, Ext: dot > 0 ? sampleName.slice(dot).toLowerCase() : "", Size: 0, Mtime: 0, File: null };
    for (const rule of rules) {
      if (RuleMatches(rule, sampleFile, null, ParseSize)) {
        return { Folder: rule.Folder, Rule: rule };
      }
    }
    return catchAll ? { Folder: catchAll, Rule: null } : null;
  }, [rules, catchAll, sampleName]);

  return (
    <div className={embedded ? "space-y-3" : "space-y-4"}>
      {/* The set picker + the label. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="rule-set-load" className="text-xs font-medium text-[var(--text-muted)]">Load a saved set</label>
          <select id="rule-set-load" value={activeId} onChange={(event) => { const found = sets.find((set) => set.Id === event.target.value); if (found) { loadSet(found); } else { setActiveId(""); setLabel(""); setRules([]); setCatchAll(""); } }} className="h-9 w-full rounded-md border bg-[var(--surface)] px-2 text-sm" title="Load a saved set, or pick A new rule set… to start a fresh one">
            <option value="">A new rule set…</option>
            {sets.map((set) => <option key={set.Id} value={set.Id}>{set.Label} ({set.Rules.length} rules)</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-set-label" className="text-xs font-medium text-[var(--text-muted)]">The rule set's name</label>
          <Input id="rule-set-label" value={label} onChange={(event) => setLabel(event.target.value)} className="h-9 text-sm" placeholder="Screenshots by year" />
        </div>
      </div>

      {/* The rules list. */}
      <div className="space-y-3">
        {rules.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-md border border-dashed px-4 py-6 text-center">
            <Wand2 className="size-6 text-[var(--text-muted)]" aria-hidden="true" />
            <p className="max-w-md text-xs text-[var(--text-muted)]">No rules yet — add one, give it conditions and a destination folder, and the organizer routes every matching file into that folder (the first matching rule wins, top to bottom).</p>
            <Button onClick={addRule} variant="outline" className="h-8"><Plus className="size-3.5" /> Add the first rule</Button>
          </div>
        )}
        {rules.map((rule, index) => (
          <div key={rule.Id} className="space-y-2 rounded-md border bg-[var(--surface)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-full bg-[var(--surface-hover)] text-[10px] font-semibold text-[var(--text-muted)]">{index + 1}</span>
              <Input value={rule.Folder} onChange={(event) => patchRule(rule.Id, { Folder: event.target.value })} className="h-8 w-44 font-mono text-xs" aria-label={`Rule ${index + 1}'s destination folder`} placeholder="Screenshots/2026" />
              <div className="ml-auto flex items-center gap-1">
                <select value={rule.Match} onChange={(event) => patchRule(rule.Id, { Match: event.target.value as "all" | "any" })} className="h-8 rounded-md border bg-[var(--surface)] px-1.5 text-xs" aria-label={`Rule ${index + 1}'s condition join`}>
                  <option value="all">ALL conditions</option>
                  <option value="any">ANY condition</option>
                </select>
                <button type="button" onClick={() => moveRule(index, -1)} disabled={index === 0} className="flex size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] disabled:opacity-30" aria-label={`Move rule ${index + 1} up`}><ArrowUp className="size-3.5" /></button>
                <button type="button" onClick={() => moveRule(index, 1)} disabled={index === rules.length - 1} className="flex size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] disabled:opacity-30" aria-label={`Move rule ${index + 1} down`}><ArrowDown className="size-3.5" /></button>
                <button type="button" onClick={() => removeRule(rule.Id)} className="flex size-7 items-center justify-center rounded-md text-[var(--danger)] hover:bg-[var(--surface-hover)]" aria-label={`Remove rule ${index + 1}`}><Trash2 className="size-3.5" /></button>
              </div>
            </div>
            <div className="space-y-1.5">
              {rule.Conditions.map((condition, cIndex) => (
                <div key={`${rule.Id}-${cIndex}`} className="flex flex-wrap items-center gap-1.5">
                  <select value={condition.Kind} onChange={(event) => patchCondition(rule.Id, cIndex, { Kind: event.target.value as OrganizeRule["Conditions"][number]["Kind"], Value: "" })} className="h-8 rounded-md border bg-[var(--surface)] px-1.5 text-xs" aria-label={`Rule ${index + 1} condition ${cIndex + 1}'s kind`}>
                    {CONDITION_KINDS.map((kind) => <option key={kind.Id} value={kind.Id}>{kind.Label}</option>)}
                  </select>
                  <Input value={condition.Value} onChange={(event) => patchCondition(rule.Id, cIndex, { Value: event.target.value })} className="h-8 flex-1 font-mono text-xs" aria-label={`Rule ${index + 1} condition ${cIndex + 1}'s value`} placeholder={CONDITION_KINDS.find((kind) => kind.Id === condition.Kind)?.Placeholder} />
                  <button type="button" onClick={() => patchRule(rule.Id, { Conditions: rule.Conditions.filter((_, idx) => idx !== cIndex) })} className="flex size-7 items-center justify-center rounded-md text-[var(--danger)] hover:bg-[var(--surface-hover)]" aria-label={`Remove condition ${cIndex + 1}`}><Trash2 className="size-3.5" /></button>
                </div>
              ))}
              <button type="button" onClick={() => patchRule(rule.Id, { Conditions: [...rule.Conditions, { Kind: "ext", Value: "" }] })} className="text-[11px] text-[var(--primary)] hover:underline">+ add a condition</button>
            </div>
          </div>
        ))}
        {rules.length > 0 && (
          <Button onClick={addRule} variant="outline" className="h-8"><Plus className="size-3.5" /> Add a rule</Button>
        )}
      </div>

      {/* The catch-all. */}
      <div className="space-y-1.5">
        <label htmlFor="rule-catch-all" className="text-xs font-medium text-[var(--text-muted)]">The catch-all folder (the files no rule claims)</label>
        <Input id="rule-catch-all" value={catchAll} onChange={(event) => setCatchAll(event.target.value)} className="h-9 font-mono text-sm" placeholder="Other (empty keeps the unmatched files in place)" />
      </div>

      {/* The live sample check (the exact walk the organizer runs, over one name). */}
      <div className="space-y-1.5 rounded-md border bg-[var(--surface-hover)] p-3">
        <label htmlFor="rule-sample" className="text-xs font-medium">Try a filename (the live verdict)</label>
        <div className="flex items-center gap-2">
          <Input id="rule-sample" value={sampleName} onChange={(event) => setSampleName(event.target.value)} className="h-8 flex-1 font-mono text-xs" />
          <span className="flex items-center gap-1 rounded-md border bg-[var(--surface)] px-2 py-1 font-mono text-xs">
            <FolderInput className="size-3.5 text-[var(--text-muted)]" />
            {sampleVerdict ? sampleVerdict.Folder || "(unnamed folder)" : "stays in place"}
          </span>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          {sampleVerdict ? (sampleVerdict.Rule ? `Rule ${rules.indexOf(sampleVerdict.Rule) + 1} claims it (${sampleVerdict.Rule.Conditions.length} condition${sampleVerdict.Rule.Conditions.length === 1 ? "" : "s"}, ${sampleVerdict.Rule.Match === "all" ? "all" : "any"}).` : "The catch-all folder claims it (no rule matched).") : "No rule (and no catch-all) claims it — it stays exactly where it is."}
          {" "}The size conditions read the sample as 0 bytes — try them in the organizer's preview instead (it enumerates real files)."
        </p>
      </div>

      {/* The save row. */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--text-muted)]">{activeSet ? `Editing "${activeSet.Label}".` : "A new rule set."} The organizer's Rule Builder technique lists every saved set.</p>
        <Button onClick={save}><Save className="size-4" /> Save the rule set</Button>
      </div>
    </div>
  );
}

/** The rule-builder dialog body (rendered through the aux-dialog host — the plain core with no hook). */
export function RuleBuilderDialogBody() {
  return <RuleBuilderCore />;
}
