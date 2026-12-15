import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounce } from "../GovernanceUI";
import { api } from "../api";
import { ErrorBox, PageHeader, Skeleton, useWorkspace } from "../App";
import "./LoginAnalytics.css";

type Row = { id: string; name: string; email: string | null; day: string; count: number; last: string };
type Report = { today: string; day: string; week: string; month: string; rows: Row[] };
const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const label = (day: string) => new Date(day).toLocaleDateString("en-IN", {
  day: "numeric", month: "short", timeZone: "UTC",
});
const time = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});

function summarize(rows: Row[]) {
  const users = new Map<string, Row>();
  let total = 0;
  for (const row of rows) {
    total += row.count;
    const previous = users.get(row.id);
    if (!previous) users.set(row.id, { ...row });
    else {
      previous.count += row.count;
      if (Date.parse(row.last) > Date.parse(previous.last)) previous.last = row.last;
    }
  }
  return { total, users: [...users.values()].sort((a,b) => Date.parse(b.last) - Date.parse(a.last)) };
}

export default function LoginAnalytics() {
  const { me } = useWorkspace();
  if (!me.platformAdmin) return <ErrorBox error="Only platform admins can view login analytics." />;
  return <ReportView />;
}

type Account = Pick<Row, "id" | "name" | "email">;
type Status = {
  active: (Account & Pick<Row, "count" | "last">)[];
  total: number;
  matches?: number;
  users?: Account[];
};

function AccountStatus() {
  const [view, setView] = useState<"active" | "never" | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const term = useDebounce(search.trim());
  const suffix = view === "never" ? "?page=" + page + "&search=" + encodeURIComponent(term) : "";
  const status = useQuery<Status>({
    queryKey: ["login-status", suffix],
    queryFn: () => api("/analytics/logins/status" + suffix),
    placeholderData: keepPreviousData,
    refetchInterval: 30000,
    gcTime: 0,
  });
  const data = status.data;
  if (status.error) return <ErrorBox error={status.error} />;
  if (!data) return <Skeleton />;
  const active = data.active.filter(u => (u.name + " " + u.email).toLowerCase().includes(search.trim().toLowerCase()));
  const loading = status.isPlaceholderData || term !== search.trim();
  return <>
    <div className="login-periods login-status">
      {(["active", "never"] as const).map(key =>
        <button key={key} className={view === key ? "" : "secondary"} aria-expanded={view === key}
          onClick={() => { setView(view === key ? null : key); setSearch(""); setPage(0); }}>
          {key === "active" ? "Currently logged in" : "Never logged in"}
          <strong>{key === "active" ? data.active.length : data.total} users</strong>
        </button>)}
    </div>
    <p>Account counts refresh every 30 seconds and ignore the report date. Idle users with valid sessions are included.</p>
    {view && <section className="panel login-accounts">
      <h2>{view === "active" ? "Currently logged in" : "Never logged in"}</h2>
      {view === "never" && <p>Accounts with no recorded successful login or session.</p>}
      <input type="search" aria-label="Search accounts" placeholder="Search name or email" value={search}
        onChange={e => { setSearch(e.target.value); setPage(0); }} />
      {view === "active" ? active.length ? <table>
        <thead><tr><th>User</th><th>Active sessions</th><th>Latest session started</th></tr></thead>
        <tbody>{active.map(u => <tr key={u.id}><td>{u.name}<br/><small>{u.email}</small></td>
          <td>{u.count}</td><td>{time.format(new Date(u.last))}</td></tr>)}</tbody>
      </table> : <p>No matching users.</p> : loading ? <Skeleton /> : <>
        <div className="login-paging">
          <button className="secondary" disabled={!page} onClick={() => setPage(page-1)}>Previous</button>
          <span>Page {page+1} · {data.matches} matches</span>
          <button className="secondary" disabled={(page+1)*50 >= (data.matches ?? 0)} onClick={() => setPage(page+1)}>Next</button>
        </div>
        {data.users?.length ? <table>
          <thead><tr><th>Name</th><th>Email</th></tr></thead>
          <tbody>{data.users.map(u => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td></tr>)}</tbody>
        </table> : <p>No matching users.</p>}
      </>}
    </section>}
  </>;
}

function ReportView() {
  const client = useQueryClient();
  const [date, setDate] = useState("");
  const [period, setPeriod] = useState(2);
  const [search, setSearch] = useState("");
  const query = useQuery<Report>({
    queryKey: ["login-analytics", date],
    queryFn: () => api("/analytics/logins" + (date ? "?date=" + date : "")),
    gcTime: 0,
  });
  const data = query.data;
  if (query.error) return <><ErrorBox error={query.error}/><button onClick={() => setDate("")}>Today</button></>;
  if (!data) return <Skeleton />;
  const { day, week, month, rows } = data;
  const days = Array.from({length: 31}, (_, i) => shift(month, i))
    .filter(d => d <= data.today && d.startsWith(month.slice(0,7))).reverse();
  const daily = new Map<string, Row[]>();
  for (const row of rows) {
    if (!daily.has(row.day)) daily.set(row.day, []);
    daily.get(row.day)!.push(row);
  }
  const periods = [
    { title: label(day), ...summarize(daily.get(day) ?? []) },
    { title: label(week) + " – " + label(shift(week,6)), ...summarize(rows.filter(r => r.day >= week && r.day < shift(week,7))) },
    { title: new Date(month).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
      ...summarize(days.flatMap(d => daily.get(d) ?? [])) },
  ];
  const selected = periods[period];
  const visible = selected.users.filter(u => (u.name + " " + (u.email ?? "")).toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="login-report">
    <PageHeader title="Login analytics" description="Successful logins across the platform. Weeks start on Monday. All times are IST.">
      <input type="date" aria-label="Report date" min="2000-01-01" max={data.today} value={day}
        onChange={e => { if (e.target.validity.valid) setDate(e.target.value); }} />
      <button className="secondary" onClick={() => {
        query.refetch();
        client.invalidateQueries({ queryKey: ["login-status"] });
      }}>Refresh</button>
    </PageHeader>
    <AccountStatus />
    <div className="login-periods">{periods.map((p,i) =>
      <button key={i} className={period === i ? "" : "secondary"} aria-pressed={period === i}
        onClick={() => { setPeriod(i); setSearch(""); }}>
        {["Day","Week","Month"][i]} · {p.title}
        <strong>{p.users.length} unique users</strong>{p.total} logins
      </button>)}</div>
    <div className="login-results">
      <section className="panel">
        <h2>Daily activity</h2>
        <div className="login-day"><span>Date</span><span>Users</span><span>Logins</span></div>
        {days.map(d => <button key={d} aria-pressed={period === 0 && d === day}
          className={"login-day " + (period === 0 && d === day ? "" : "secondary")}
          onClick={() => { setDate(d); setPeriod(0); setSearch(""); }}>
          <span>{label(d)}</span><span>{daily.get(d)?.length ?? 0}</span>
          <span>{daily.get(d)?.reduce((n,r) => n+r.count,0) ?? 0}</span>
        </button>)}
      </section>
      <section className="panel">
        <h2>Logged-in users · {selected.title}</h2>
        <input type="search" placeholder="Search name or email" aria-label="Search name or email"
          value={search} onChange={e => setSearch(e.target.value)} />
        {!visible.length ? <p>{selected.total ? "No matching users." : "No logins in this period."}</p> :
          <table><thead><tr><th>User</th><th>Logins</th><th>Last login</th></tr></thead>
            <tbody>{visible.map(u => <tr key={u.id}><td>{u.name}<br/><small>{u.email}</small></td>
              <td>{u.count}</td><td>{time.format(new Date(u.last))}</td></tr>)}</tbody>
          </table>}
      </section>
    </div>
  </div>;
}
