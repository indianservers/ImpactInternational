import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ErrorBox, PageHeader, Skeleton, useWorkspace } from "../App";
import { api } from "../api";

type Alert = {
  kind: "Email" | "Phone";
  value: string;
  count: number;
  people: { personId: string; membershipId: string; name: string; loginLinked: boolean }[];
};

export default function MembershipAlerts() {
  const { w } = useWorkspace();
  return <Alerts key={w?.id} workspaceId={w?.id} />;
}

function Alerts({ workspaceId }: { workspaceId?: string }) {
  const [page, setPage] = useState(1);
  const query = useQuery<{ items: Alert[]; total: number; pageSize: number }>({
    queryKey: ["membership-alerts", workspaceId, page],
    queryFn: () => api("/membership/alerts?page=" + page),
    enabled: !!workspaceId,
  });
  return <>
    <PageHeader title="Membership Alerts" description="Review email addresses and phone numbers shared by multiple member records in your workspace." />
    <ErrorBox error={query.error} />
    {query.isPending && <Skeleton />}
    {query.data && <section className="panel">
      <h2>{query.data.total} duplicate contact groups</h2>
      {query.data.items.length === 0 && <p>No duplicate contacts found in your scope.</p>}
      {query.data.items.map(alert => <section key={alert.kind + alert.value} className="panel">
        <h3>Duplicate {alert.kind === "Email" ? "email" : "phone number"} · {alert.value}</h3>
        <p>{alert.count} member records share this contact.</p>
        <ul>{alert.people.map(person => <li key={person.personId}>
          <Link to={"/app/members/" + person.membershipId}>{person.name}</Link>
          {!person.loginLinked && " · No linked login"}
        </li>)}</ul>
        {alert.count > alert.people.length && <p>Showing the first {alert.people.length} records.</p>}
      </section>)}
      <div className="pager">
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button className="secondary" disabled={page * query.data.pageSize >= query.data.total} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>}
  </>;
}
