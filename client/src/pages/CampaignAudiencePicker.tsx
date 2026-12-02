import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "../api";
import { useWorkspace } from "../App";
import { ErrorBox } from "../App";
import { useDebounce, useGov } from "../GovernanceUI";

type Unit = { id: string; name: string; parentId: string | null; status: string; level: string };
type Rule = { orgId: string; unitIds?: string[]; personIds?: string[] };
type Mode = "all" | "regions" | "clubs" | "members";

export default function CampaignAudiencePicker({ root, value, onChange }: {
  root: string;
  value: Rule;
  onChange: (value: Rule) => void;
}) {
  const units = useGov("/communications/organizations");
  const all: Unit[] = units.data ?? [];
  const byId = new Map(all.map(unit => [unit.id, unit]));
  const belongsTo = (unit: Unit, ancestor: string) => {
    const visited = new Set<string>();
    for (let current: Unit | undefined = unit; current && !visited.has(current.id); current = byId.get(current.parentId ?? "")) {
      if (current.id === ancestor) return true;
      visited.add(current.id);
    }
    return false;
  };
  const scoped = all.filter(unit => unit.status === "Active" && belongsTo(unit, root));
  const regions = scoped.filter(unit => unit.level === "Region");
  const [chosenMode, setMode] = useState<Mode>();
  const mode = chosenMode ?? (value.personIds ? "members" : value.unitIds ?
    value.unitIds.some(id => byId.get(id)?.level === "Club") ? "clubs" : "regions" : "all");
  const [region, setRegion] = useState("");
  const [club, setClub] = useState("");
  const [search, setSearch] = useState("");
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const term = useDebounce(search.trim());
  const clubs = scoped.filter(unit => unit.level === "Club" && (!region || belongsTo(unit, region)));
  const people = useGov("/communications/recipient-search?" + new URLSearchParams({ orgId: club || region || root, search: term }),
    mode === "members" && !!(club || region || root));
  const ids = mode === "members" ? value.personIds ?? [] : value.unitIds ?? [];
  const sendMode = (next: Mode) => {
    setMode(next);
    setRegion("");
    setClub("");
    setSearch("");
    onChange({ ...value, orgId: root, unitIds: next === "regions" || next === "clubs" ? [] : undefined,
      personIds: next === "members" ? [] : undefined });
  };
  const visible = mode === "regions" ? regions : mode === "clubs" ? clubs :
    (people.data ?? []).map((person: { id: string; displayName: string }) => ({ id: person.id, name: person.displayName }));
  const visibleNames = new Map<string, string>(visible.map((item: { id: string; name: string }) => [item.id, item.name]));
  const setSelection = (next: string[]) => {
    if (mode === "members") setMemberNames(previous => ({
      ...previous, ...Object.fromEntries(visibleNames),
    }));
    onChange({ ...value, orgId: root, [mode === "members" ? "personIds" : "unitIds"]: next });
  };
  const toggle = (id: string, checked: boolean) => {
    if (checked && ids.length >= (mode === "members" ? 500 : 200)) return;
    setSelection(checked ? [...new Set([...ids, id])] : ids.filter(item => item !== id));
  };
  const { w } = useWorkspace();
  const missing = mode === "members" ? ids.filter(id => !memberNames[id] && !visibleNames.has(id)) : [];
  const batches = Array.from({ length: Math.ceil(missing.length / 40) }, (_, i) => missing.slice(i * 40, (i + 1) * 40));
  const lookups = useQueries({ queries: batches.map(batch => {
    const path = "/communications/recipient-names?" + new URLSearchParams({ orgId: root, ids: batch.join(",") });
    return { queryKey: ["gov", w?.id, path], queryFn: () => api<{ id: string; displayName: string }[]>(path), enabled: !!root };
  }) });
  const restored = new Map(lookups.flatMap(query => query.data ?? []).map(p => [p.id, p.displayName]));
  const limit = mode === "members" ? 500 : 200;
  return <fieldset className="form-stack">
    <legend>Who should receive this?</legend>
    <ErrorBox error={units.error || (mode === "members" ? people.error : null)} />
    <label>Audience<select aria-label="Audience" value={mode} onChange={event => sendMode(event.target.value as Mode)}>
      <option value="all">All regions and clubs in this organization</option>
      <option value="regions">Selected regions</option>
      <option value="clubs">Selected clubs</option>
      <option value="members">Selected members</option>
    </select></label>
    {(mode === "clubs" || mode === "members") && <label>Region
      <select aria-label="Region" value={region} onChange={event => { setRegion(event.target.value); setClub(""); }}>
        <option value="">All regions</option>
        {regions.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </select>
    </label>}
    {mode === "members" && <>
      <label>Club<select aria-label="Club" value={club} onChange={event => setClub(event.target.value)}>
        <option value="">All clubs in this area</option>
        {clubs.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </select></label>
      <label>Find a member<input aria-label="Find a member" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} /></label>
      <small>Up to 50 matches per search. Picks are kept when you change filters.</small>
    </>}
    {mode !== "all" && <>
      <strong>{ids.length} selected · up to {limit}</strong>
      {!!ids.length && <ul className="comm-selection" aria-label="Selected audience">
        {ids.map(id => {
          const name = byId.get(id)?.name ?? memberNames[id] ?? visibleNames.get(id) ?? restored.get(id) ?? "Selected member";
          return <li key={id}><button type="button" className="secondary" onClick={() => toggle(id, false)}
            aria-label={`Remove ${name}`}>{name} ×</button></li>;
        })}
      </ul>}
      {visible.length > 0 && <button type="button" className="secondary"
        disabled={visible.every((item: { id: string }) => ids.includes(item.id)) || new Set([...ids, ...visibleNames.keys()]).size > limit}
        onClick={() => setSelection([...new Set([...ids, ...visibleNames.keys()])])}>Select all shown</button>}
      <div className="comm-member-picks">
        {visible.map((item: { id: string; name: string }) => <label className="check-row" key={item.id}>
          <input type="checkbox" checked={ids.includes(item.id)} disabled={!ids.includes(item.id) && ids.length >= limit} onChange={event => toggle(item.id, event.target.checked)} />{item.name}
        </label>)}
        {!visible.length && <p>{(mode === "members" ? people.isPending : units.isPending) ? "Loading…" : "No matches in this area."}</p>}
      </div>
      {ids.length > 0 && <button type="button" className="secondary" onClick={() => setSelection([])}>Clear selection</button>}
    </>}
  </fieldset>;
}
