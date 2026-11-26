import IciWorkspace, {iciRoleNames} from "./IciWorkspace";
import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Layers, Wallet } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { ErrorBox, Skeleton, useWorkspace } from "../App";
import ImpactSetupGuide from "../ImpactSetupGuide";
import { presidentAnnouncementPermission } from "../navigation";
import DashboardBanner from "./DashboardBanner";
const Platform = lazy(() => import("./PlatformAdminDashboard"));
const Overview = lazy(() => import("./Dashboard"));
const Member = lazy(() => import("./MemberPortal"));
const Governance = lazy(() => import("./GovernanceClubs").then(m => ({ default: m.GovernanceDashboard })));
export default function RoleHome() {
  const { w } = useWorkspace();
  const q = useQuery<any>({queryKey:["dashboard-route",w?.id],queryFn:()=>api("/dashboard?view=route"),enabled:!!w});
  if(q.isPending)return <Skeleton/>;
  if(q.error)return <ErrorBox error={q.error}/>;
  const d=q.data;
  if(!d || !w)return null;
  if(d.kind==="platform")return <Suspense fallback={<Skeleton/>}><ImpactSetupGuide/><Platform/></Suspense>;
  if(iciRoleNames.includes(w.role))return <IciWorkspace/>;
  if(d.kind==="member")return <Suspense fallback={<Skeleton/>}><Member/></Suspense>;
  const scope = d.scope.name;
  const finance = d.kind === "finance";
  const committee = d.kind === "committee";
  return <Suspense fallback={<Skeleton/>}><div className="platform-dashboard leadership-dashboard">
    <DashboardBanner title={d.role} role={d.role} description={scope} />
    <div className="pi-toolbar"><span><i /> Authorized organization: <b>{scope}</b></span>
    {w.permissions.includes(presidentAnnouncementPermission) && <div className="header-actions">
      <Link className="button secondary" to="/app/announcements">Announcements</Link>
      <Link className="button secondary" to="/app/community/review">Review public posts</Link>
      <Link className="button" to="/app/community?compose=activity">Publish activity</Link>
    </div>}
    </div>
    {finance ? <section className="pi-panel pi-governance">
      <header><Wallet /><div><h2>Finance workspace</h2></div></header>
      <div><Link to="/app/finance"><span className="pi-icon"><Wallet size={23} /></span><h3>Open club finance</h3><ArrowRight size={16} /></Link></div>
    </section> : committee ? <section className="pi-panel pi-governance">
      <header><Layers /><div><h2>Committee workspaces</h2></div></header>
      <div>{d.committees.map((c: {id: string; name: string; canManage: boolean}) => <Link key={c.id} to={"/app/committees/"+c.id}><span className="pi-icon"><Layers size={23} /></span><div><h3>{c.name}</h3><p>{c.canManage?"Committee leadership":"Committee membership"}</p></div><ArrowRight size={16} /></Link>)}</div>
      <div><Link to="/app/my-membership">My membership <ArrowRight size={16} /></Link></div>
    </section> : w.permissions.includes("governance.reports") ? <Governance /> : <Overview embedded />}
  </div></Suspense>;
}
