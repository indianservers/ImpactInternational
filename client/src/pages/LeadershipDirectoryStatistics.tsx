import { Activity, Building2, Heart, Network, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorBox, Skeleton, useWorkspace } from "../App";
import { api } from "../api";
import "./PlatformAdminDashboard.css";
import "./IciWorkspace.css";

export function FinancialYearSelect({ current, value, onChange }: { current: number; value: string; onChange: (value: string) => void }) {
  return <label>Financial year
    <select aria-label="Financial year" value={value || String(current)} onChange={e => onChange(e.target.value)}>
      {Array.from({ length: Math.min(10, current - 1899) }, (_, index) => current - index).map(year => (
        <option key={year} value={year}>{year}–{year + 1}</option>
      ))}
    </select>
  </label>;
}

type Count = { name: string; count: number };
type Statistics = { currentYear: number; financialYear: number; units: Count[]; members: number | null;
  fund: { yes: number; no: number; unrecorded: number } | null; activities: number; categories: Count[] };

function CountBars({ items }: { items: Count[] }) {
  const max = Math.max(1, ...items.map(item => item.count));
  return <div className="pi-distribution leadership-distribution">{items.map(item => (
    <div key={item.name}><span>{item.name}</span><i aria-hidden="true"><b style={{ width: `${100 * item.count / max}%` }} /></i><strong>{item.count.toLocaleString()}</strong></div>
  ))}</div>;
}

export default function LeadershipDirectoryStatistics({ orgId }: { orgId: string }) {
  const { w } = useWorkspace();
  const [year, setYear] = useState("");
  const params = new URLSearchParams({ ...(orgId ? { orgId } : {}), ...(year ? { financialYear: year } : {}) });
  const query = useQuery<Statistics>({
    queryKey: ["leadership-directory-statistics", w?.id, orgId, year],
    queryFn: () => api("/leadership/directory-statistics?" + params),
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === w?.id && previousQuery?.queryKey[2] === orgId ? previous : undefined,
  });
  if (query.isPending) return <Skeleton />;
  if (query.error) return <ErrorBox error={query.error} />;
  const data = query.data;
  const metrics = [
    { label: "Clubs", value: data.units.find(item => item.name === "Club")?.count ?? 0, icon: Building2 },
    { label: "Regions", value: data.units.find(item => item.name === "Region")?.count ?? 0, icon: Network },
    { label: "Active members", value: data.members, icon: Users },
    { label: "Activities", value: data.activities, icon: Activity },
  ];
  return <section className="platform-dashboard leadership-dashboard" aria-label="Directory statistics" aria-busy={query.isFetching}>
    <div className="pi-toolbar"><h2>Directory statistics</h2><FinancialYearSelect current={data.currentYear} value={year} onChange={setYear} /></div>
    <div className="pi-kpis leadership-kpis">
      {metrics.filter(metric => metric.value !== null).map(({ label, value, icon: Icon }) => (
        <article className="pi-kpi" key={label}><span className="pi-icon"><Icon size={23} /></span><div><h3>{label}</h3><strong>{label === "Activities" && query.isPlaceholderData ? "—" : value?.toLocaleString()}</strong></div></article>
      ))}
    </div>
    <div className={data.fund ? "pi-primary-grid" : undefined}>
      {data.fund && <section className="pi-panel"><header><Heart /><div><h2>Benevolent Fund</h2><p>Responses on active membership records</p></div></header>
        <CountBars items={[{ name: "Yes", count: data.fund.yes }, { name: "No", count: data.fund.no }, { name: "Unrecorded", count: data.fund.unrecorded }]} />
      </section>}
      <section className="pi-panel"><header><Activity /><div><h2>Activities by category</h2><p>Financial year {year || data.financialYear}–{Number(year || data.financialYear) + 1}</p></div></header>
        {query.isPlaceholderData ? <p className="pi-empty">Loading activities…</p> : data.categories.length ? <CountBars items={data.categories.map(item => ({ ...item, name: item.name || "Uncategorized" }))} /> : <p className="pi-empty">No activities in this financial year.</p>}
      </section>
    </div>
  </section>;
}
