import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { ErrorBox, PageHeader, Skeleton, useWorkspace } from "../App";

const base = "/ici/delegated-positions";
type Unit = { id: string; name: string; code: string; level: string; parentId: string | null };
type Holder = { id: string; name: string; role: string; portfolio: string; slot: string };
type Candidate = { id: string; name: string; number: string; club: string; accountLinked: boolean };

export default function DelegatedPositions() {
  const { w, me } = useWorkspace();
  const administrator = !!me?.platformAdmin || ["Association Super Admin", "Main Admin"].includes(w?.role ?? "");
  return <PositionWorkspace key={w?.id} administrator={administrator} preferredLevel={administrator ? "National" : w?.role === "National President" ? "Region" : "Club"} />;
}

function PositionWorkspace({ preferredLevel, administrator }: { preferredLevel: string; administrator: boolean }) {
  const { w } = useWorkspace();
  const units = useQuery<Unit[]>({
    queryKey: ["delegated-position-units", w?.id],
    queryFn: () => api(base + "/units"),
    enabled: !!w,
  });
  const [level, setLevel] = useState(preferredLevel);
  const [unitId, setUnitId] = useState("");
  const [unitSearch, setUnitSearch] = useState("");
  const options = units.data?.filter(unit => unit.level === level &&
    (unit.name + " " + unit.code).toLowerCase().includes(unitSearch.trim().toLowerCase())) ?? [];

  return <>
    <PageHeader title="Manage positions" description="Choose a unit, select a post, and assign an active member.">
      {administrator && <Link className="button secondary" to="/app/ici?tab=team">All ICI roles and coverage</Link>}
    </PageHeader>
    <ErrorBox error={units.error} />
    {units.isPending && <Skeleton />}
    {units.data && <section className="panel form-stack">
      {new Set(units.data.map(unit => unit.level)).size > 1 && <label>Unit type
        <select value={level} onChange={e => { setLevel(e.target.value); setUnitId(""); setUnitSearch(""); }}>
          {["National", "Region", "Club"].filter(type => units.data.some(unit => unit.level === type))
            .map(type => <option key={type}>{type}</option>)}
        </select>
      </label>}
      <label>Find {level.toLowerCase()}<input value={unitSearch} onChange={e => setUnitSearch(e.target.value)} placeholder="Name or code" /></label>
      <label>{level}<select value={unitId} onChange={e => setUnitId(e.target.value)}>
        <option value="">Select a {level.toLowerCase()}</option>
        {options.map(unit => <option key={unit.id} value={unit.id}>{unit.name} · {unit.code}</option>)}
        {unitId && !options.some(unit => unit.id === unitId) && <option value={unitId}>{units.data.find(unit => unit.id === unitId)?.name}</option>}
      </select></label>
    </section>}
    {unitId && <PositionEditor key={(w?.id ?? "") + unitId} orgId={unitId} showClub={level !== "Club"} regions={level === "National" ? units.data?.filter(unit => unit.level === "Region" && unit.parentId === unitId) : undefined} />}
  </>;
}

function PositionEditor({ orgId, showClub, regions, fixedRole }: { orgId: string; showClub: boolean; regions?: Unit[]; fixedRole?: string }) {
  const { w } = useWorkspace();
  const client = useQueryClient();
  const [position, setPosition] = useState(fixedRole ? fixedRole + "||" : "");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [candidate, setCandidate] = useState("");
  const [notice, setNotice] = useState("");
  const positions = useQuery<{ roles: string[]; rolePortfolios: Record<string, string[]>; multipleRoles: string[]; vicePresidentSlots: string[]; holders: Holder[] }>({
    queryKey: ["delegated-positions", w?.id, orgId],
    queryFn: () => api(base + "/" + orgId),
  });
  const members = useQuery<{items: Candidate[]; total: number; size: number}>({
    queryKey: ["delegated-position-members", w?.id, orgId, search.trim(), page],
    queryFn: () => api(base + "/" + orgId + "/members?" + new URLSearchParams({ search: search.trim(), page: String(page) })),
    enabled: !!position && !position.startsWith("region:"),
  });
  const slots = positions.data?.roles.filter(role => !fixedRole || role === fixedRole).flatMap(role => {
    const portfolios = positions.data?.rolePortfolios[role] ?? [];
    const numbers = role === "National Vice President" ? ["", ...(positions.data?.vicePresidentSlots ?? [])] : [""];
    return (portfolios.length ? portfolios : [""]).flatMap(portfolio => numbers.map(number => ({
      role, portfolio, number, key: [role, portfolio, number].join("|"),
      label: number ? role + " " + number.slice(4) : portfolio === "National pro" && role === "National Director"
        ? "National Director - PR" : portfolio ? role + " · " + portfolio : role,
    })));
  }) ?? [];
  const slot = slots.find(item => item.key === position);
  const region = regions?.find(unit => position === "region:" + unit.id);
  const holderFor = (item: (typeof slots)[number]) => positions.data?.holders.filter(holder =>
    holder.role === item.role && holder.portfolio === item.portfolio && holder.slot === item.number) ?? [];
  const holders = slot ? holderFor(slot) : [];
  const multiple = !!slot && !!positions.data?.multipleRoles.includes(slot.role)
    && !(slot.role === "National Director" && slot.portfolio === "National pro");
  const holder = multiple ? undefined : holders[0];
  const editable = multiple || holders.length < 2;
  const update = useMutation({
    mutationFn: ({ membershipId, currentAssignmentId }: { membershipId: string | null; currentAssignmentId: string | null }) => api(base + "/" + orgId, "PUT", {
      role: slot?.role, portfolio: slot?.portfolio, slot: slot?.number, membershipId, currentAssignmentId,
    }),
    onSuccess: async (_, { membershipId }) => {
      setNotice(membershipId ? "Officer assigned." : "Officer removed.");
      setCandidate("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["delegated-positions", w?.id, orgId] }),
        client.invalidateQueries({ queryKey: ["ici"] }),
        client.invalidateQueries({ queryKey: ["workspaces"] }),
        client.invalidateQueries({ queryKey: ["leadership-center"] }),
        client.invalidateQueries({ queryKey: ["gov", w?.id, "/administration/dashboard"] }),
        client.invalidateQueries({ queryKey: ["platform-intelligence"] }),
      ]);
    },
  });

  return <section className="panel form-stack">
    {!fixedRole && <h2>Positions</h2>}
    <ErrorBox error={positions.error || members.error || update.error} />
    {positions.isPending && <Skeleton />}
    {notice && <p role="status">{notice}</p>}
    {slots.length > 0 && <form className="form-stack" onSubmit={e => { e.preventDefault(); if (candidate && slot && editable) update.mutate({ membershipId: candidate, currentAssignmentId: holder?.id ?? null }); }}>
      {!fixedRole && <label>Position<select required value={position} onChange={e => { setPosition(e.target.value); setCandidate(""); setSearch(""); setPage(1); setNotice(""); update.reset(); }}>
        <option value="">Choose a position</option>
        {slots.map(item => {
          const holders = holderFor(item);
          return <option key={item.key} value={item.key}>{item.label} — {holders.map(person => person.name).join(", ") || "Vacant"}</option>;
        })}
        {!!regions?.length && <optgroup label="Regional presidents">
          {regions.map((unit, index) => <option key={unit.id} value={"region:" + unit.id}>Regional President {index + 1} · {unit.name}</option>)}
        </optgroup>}
      </select></label>}
      {slot && !editable && <p>Multiple holders are assigned. Resolve the duplicate assignments in administration.</p>}
      {slot && multiple && holders.length > 0 && <div>
        <h3>Assigned officers</h3>
        <ul>{holders.map(officer => <li key={officer.id}>
          {officer.name}{" "}
          <button type="button" className="secondary" disabled={update.isPending} onClick={() => {
            if (window.confirm(`Remove ${officer.name} from ${slot.label}?`))
              update.mutate({ membershipId: null, currentAssignmentId: officer.id });
          }}>Remove</button>
        </li>)}</ul>
      </div>}
      {slot && editable && <>
        <label>Find member<input maxLength={100} value={search} onChange={e => { setSearch(e.target.value); setCandidate(""); setPage(1); }} placeholder="Name or membership ID" /></label>
        <label>Member<select required value={candidate} onChange={e => setCandidate(e.target.value)}>
          <option value="">{members.isPending ? "Loading members…" : "Choose a member"}</option>
          {members.data?.items.map(member => <option key={member.id} value={member.id} >{member.name} · {member.number}{showClub ? " · " + member.club : ""}{member.accountLinked ? "" : " · Account required"}</option>)}
        </select></label>
        {members.data?.total === 0 && <p>No matching active members.</p>}
        {members.data?.items.some(member => !member.accountLinked) && <p>A sign-in account is set up automatically when the member has a unique email.</p>}
        {members.data && <div className="header-actions">
          <span>{members.data.total} matching members · Page {page}</span>
          <button type="button" className="secondary" disabled={page === 1} onClick={() => { setPage(page - 1); setCandidate(""); }}>Previous</button>
          <button type="button" className="secondary" disabled={page * members.data.size >= members.data.total} onClick={() => { setPage(page + 1); setCandidate(""); }}>Next</button>
        </div>}
        <div className="header-actions">
          <button type="submit" disabled={!candidate || update.isPending}>{holder ? "Replace officer" : "Assign officer"}</button>
          {holder && <button type="button" className="secondary" disabled={update.isPending} onClick={() => {
            if (window.confirm("Vacate " + slot.label + " and remove " + holder.name + "’s role access?")) update.mutate({ membershipId: null, currentAssignmentId: holder.id });
          }}>Vacate position</button>}
        </div>
      </>}
    </form>}
    {region && <PositionEditor key={region.id} orgId={region.id} showClub fixedRole="Regional President" />}
  </section>;
}
