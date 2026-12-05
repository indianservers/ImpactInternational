import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Download} from "lucide-react";
import {api} from "../api";
import {ErrorBox} from "../App";
import {saveFile} from "./analytics/utils";

type Unit = {id: string; name: string};
type Assignment = {
  id: string; name: string; title: string; portfolio: string; organization: string; level: string;
  national?: string; membershipId?: string; membershipStatus?: string; membershipClub?: string;
};
type AssignmentPage = {
  total: number; page: number; canExport: boolean; items: Assignment[];
  nationals: Unit[]; clubs: Unit[]; levels: string[]; roles: Unit[];
};

export default function LeadershipRoleAssignments({filters}: {filters: string}) {
  const [nationalId, setNational] = useState("");
  const [clubId, setClub] = useState("");
  const [level, setLevel] = useState("");
  const [roleId, setRole] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<unknown>();
  const params = new URLSearchParams(filters);
  if (nationalId) params.set("nationalId", nationalId);
  if (clubId) params.set("clubId", clubId);
  if (level) params.set("level", level);
  if (roleId) params.set("roleId", roleId);
  const path = "/leadership/role-assignments?";
  const query = useQuery<AssignmentPage>({
    queryKey: ["leadership-role-assignments", params.toString(), page],
    queryFn: () => api(path + params + "&page=" + page),
  });
  const data = query.data;

  async function exportExcel() {
    setExporting(true);
    setError(undefined);
    try {
      const response = await fetch("/api/v1" + path + params + "&format=xlsx", {credentials: "same-origin"});
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        throw new Error(problem.detail || "The Excel export failed.");
      }
      saveFile(await response.blob(), "impact-ici-role-assignments.xlsx");
    } catch (error) { setError(error); }
    finally { setExporting(false); }
  }

  return <section className="lp-panel" aria-label="Current ICI role assignments">
    <header><h2>Current ICI role assignments</h2></header>
    <div className="lp-actions">
      <label>National unit<select value={nationalId} onChange={event => {
        setNational(event.target.value); setClub(""); setLevel(""); setRole(""); setPage(1);
      }}><option value="">All authorized national units</option>
        {(data?.nationals ?? (nationalId ? [{id: nationalId, name: "Selected national unit"}] : [])).map(unit =>
          <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </select></label>
      <label>Club<select value={clubId} onChange={event => {
        setClub(event.target.value); setLevel(""); setRole(""); setPage(1);
      }}><option value="">All authorized clubs</option>
        {(data?.clubs ?? (clubId ? [{id: clubId, name: "Selected club"}] : [])).map(unit =>
          <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </select></label>
      <label>Level<select value={level} onChange={event => {
        setLevel(event.target.value); setRole(""); setPage(1);
      }}><option value="">All levels</option>
        {(data?.levels ?? (level ? [level] : [])).map(name =>
          <option key={name} value={name}>{name}</option>)}
      </select></label>
      <label>Role<select value={roleId} onChange={event => {
        setRole(event.target.value); setPage(1);
      }}><option value="">All roles</option>
        {(data?.roles ?? (roleId ? [{id: roleId, name: "Selected role"}] : [])).map(role =>
          <option key={role.id} value={role.id}>{role.name}</option>)}
      </select></label>
      {data?.canExport && <button type="button" className="secondary" onClick={exportExcel} disabled={exporting || !data.total}>
        <Download size={15}/>{exporting ? "Exporting…" : "Export to Excel"}
      </button>}
    </div>
    <ErrorBox error={query.error || error}/>
    {query.isPending && <p role="status">Loading role assignments…</p>}
    {data && (data.items.length ? <div className="table-wrap"><table>
      <thead><tr><th>Name</th><th>Membership ID</th><th>Membership status</th><th>Membership club</th><th>Role / portfolio</th><th>Organization</th><th>Level</th><th>National unit</th></tr></thead>
      <tbody>{data.items.map(row => <tr key={row.id}>
        <td>{row.name}</td><td>{row.membershipId || "—"}</td><td>{row.membershipStatus || "—"}</td><td>{row.membershipClub || "—"}</td>
        <td>{row.title}{row.portfolio && <><br/><small>{row.portfolio}</small></>}</td><td>{row.organization}</td>
        <td>{row.level}</td><td>{row.national || "—"}</td>
      </tr>)}</tbody>
    </table></div> : <p>No role assignments match these filters.</p>)}
    {!!data?.total && <div className="lp-pager">
      <span>{data.total.toLocaleString()} assignments · Page {data.page}</span>
      <button className="secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous assignments</button>
      <button className="secondary" disabled={data.page * 20 >= data.total} onClick={() => setPage(data.page + 1)}>Next assignments</button>
    </div>}
  </section>;
}
