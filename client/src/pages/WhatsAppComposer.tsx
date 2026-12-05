import { useMemo, useRef, useState } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Link } from "react-router-dom";

import { BarChart3, CheckCircle2, ChevronRight, CircleAlert, Eye, Inbox, MessageCircle, Search, Send, Users } from "lucide-react";

import { ErrorBox, useWorkspace } from "../App";

import { api } from "../api";

import { useDebounce, useGov } from "../GovernanceUI";

import "./WhatsAppComposer.css";



const root = "/app/communications";

const endpoint = "/communications";

type Rule = { orgId?: string; unitIds?: string[]; personIds?: string[]; exceptPersonIds?: string[]; status?: string; search?: string; designation?: string; any?: Rule[] };

type Draft = { title: string; accountId: string; templateId: string; units: string[]; people: string[]; excluded: string[]; matches: Rule[]; sendAt: string; purpose: "Transactional" | "Promotional"; campaign?: {id:string;version:number} };

import { TemplateSetup } from "./CommunicationUX";

type Sender = { id: string; orgId: string; name: string; channel: string; sender: string; provider?: string; businessId?: string; verified: boolean; enabled: boolean };

type Template = { id: string; name: string; body: string; subject: string; language: string; accountId: string; providerStatus: string; category?: string; active: boolean };

type Unit = { id: string; name: string; parentId: string | null; level: "Region" | "Club"; members: number; ready: number; clubs: number };

type Member = { id: string; membershipId: string; name: string; number: string; region: string; regionId?: string; club: string; clubId: string; designation: string; status: string; phone: string; hasPhoto: boolean; reason: string; selected: boolean };

type Stats = { regions: number; clubs: number; members: number; reachable: number; excluded: number; reasons: { reason: string; count: number }[] };

type Audience = { items: Member[]; sample: Member[]; stats: Stats; total: number; size: number };

const emptyDraft: Draft = { title: "", accountId: "", templateId: "", units: [], people: [], excluded: [], matches: [], sendAt: "", purpose: "Transactional" };

const toggle = (values: string[], id: string, on: boolean) => on ? [...new Set([...values, id])] : values.filter(value => value !== id);

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const nav = [["Compose", "Compose"], ["Inbox", "WhatsApp"], ["Campaigns", "Campaigns"], ["Templates", "Templates"], ["Reports", "Analytics"]];



function MemberPhoto({member}: {member: Member}) {

  const [failed, setFailed] = useState(false);

  return member.hasPhoto && !failed

    ? <img className="wa-avatar" src={"/api/v1/members/" + member.membershipId + "/photo"} alt="" loading="lazy" onError={() => setFailed(true)} />

    : <span className="wa-avatar" aria-hidden="true">{member.name.split(/\s+/).slice(0, 2).map(word => word[0]).join("")}</span>;

}



export default function WhatsAppComposer() {

  const { w, me } = useWorkspace();

  const cache = useQueryClient();

  const draftKey = "impact-whatsapp-compose:" + me?.id + ":" + w?.id;

  const [draft, setDraft] = useState<Draft>(() => {

    try { return { ...emptyDraft, ...JSON.parse(localStorage.getItem(draftKey) || "{}") }; }

    catch { return emptyDraft; }

  });

  const [mode, setMode] = useState<"Regions" | "Clubs" | "Members">("Regions");

  const [search, setSearch] = useState("");

  const [regionFilter, setRegionFilter] = useState("");

  const [clubRegions, setClubRegions] = useState<string[]>([]);

  const [clubFilter, setClubFilter] = useState("");

  const [role, setRole] = useState("");

  const [status, setStatus] = useState("Active");

  const [page, setPage] = useState(1);

  const [open, setOpen] = useState<string[]>([]);

  const [previewId, setPreviewId] = useState("");

  const [review, setReview] = useState(false);

  const [reason, setReason] = useState("");

  const [schedule, setSchedule] = useState(!!draft.sendAt);

  const [error, setError] = useState<unknown>();

  const [notice, setNotice] = useState("");

  const [busy, setBusy] = useState(false);

  const saving = useRef(false);

  const accounts = useGov(endpoint + "/accounts");

  const templates = useGov(endpoint + "/templates");

  const senders: Sender[] = (accounts.data ?? []).filter((a: Sender) => a.channel === "WhatsApp" && a.enabled && a.verified);

  const sender = senders.find(a => a.id === draft.accountId) ?? senders[0];

  const orgId = sender?.orgId ?? "";

  const choices: Template[] = (templates.data ?? []).filter((t: Template) => t.accountId === sender?.id && t.active && t.providerStatus === "APPROVED");

  const template = choices.find(t => t.id === draft.templateId);

  const scope = useGov(endpoint + "/whatsapp/scope?" + new URLSearchParams({ orgId, purpose: draft.purpose }), !!orgId);

  const units: Unit[] = scope.data?.units ?? [];

  const regions = units.filter(u => u.level === "Region");

  const clubs = units.filter(u => u.level === "Club" && (mode === "Clubs" ? !clubRegions.length || clubRegions.includes(u.parentId ?? "") : !regionFilter || u.parentId === regionFilter));

  const term = useDebounce(search.trim());

  const filter: Rule = useMemo(() => ({ status, search: mode === "Members" ? term : "", designation: role,

    unitIds: clubFilter || regionFilter ? [clubFilter || regionFilter] : undefined }), [status, mode, term, role, clubFilter, regionFilter]);

  const selection = useMemo<Rule | null>(() => {

    const any: Rule[] = [...draft.matches];

    if (draft.units.length) any.push({ unitIds: draft.units });

    if (draft.people.length) any.push({ personIds: draft.people, status: "All" });

    return any.length ? { orgId, status: "All", any, exceptPersonIds: draft.excluded } : null;

  }, [orgId, draft.matches, draft.units, draft.people, draft.excluded]);

  const audience = useQuery({

    queryKey: ["whatsapp-compose-audience", w?.id, orgId, selection, filter, draft.purpose, page, review, reason],

    queryFn: () => api<Audience>(endpoint + "/whatsapp/audience", "POST", { orgId, selection, filter, purpose: draft.purpose, page, review, reason }),

    enabled: !!orgId,

  });

  const stats = audience.data?.stats;

  const member = audience.data?.sample.find(p => p.id === previewId) || audience.data?.sample[0];

  const membershipTemplate = template?.body.includes("{{membership_status}}") ?? false;
  const message = member ? template?.body
    .replaceAll("{{member_name}}", () => member.name)
    .replaceAll("{{member_id}}", () => member.number || "Not recorded")
    .replaceAll("{{region_name}}", () => member.region || "Not recorded")
    .replaceAll("{{membership_status}}", () => member.status || "Not recorded") : template?.body;

  const rows = audience.data?.items ?? [];

  const showReview = (nextReason = "") => { setReason(nextReason); setPage(1); setReview(true); };

  const leaveReview = () => { setReason(""); setPage(1); setReview(false); };

  const switchMode = (next: typeof mode) => { setMode(next); setSearch(""); setPage(1); setRegionFilter(""); setClubRegions([]); setClubFilter(""); setRole(""); setStatus("Active"); };

  const changeUnit = (ids: string[], on: boolean) => setDraft(d => ({ ...d, units: on ? [...new Set([...d.units, ...ids])] : d.units.filter(id => !ids.includes(id)) }));

  function changePeople(recipients: Member[], on: boolean) {

    const ids = recipients.map(r => r.id);

    setDraft(d => {

      const explicitlySelected = new Set(d.people);

      const exclusions = new Set(d.excluded);

      for (const row of recipients) {

        if (on) { if (!row.selected) explicitlySelected.add(row.id); exclusions.delete(row.id); }

        else { explicitlySelected.delete(row.id); exclusions.add(row.id); }

      }

      if (explicitlySelected.size > 500 || exclusions.size > 500) {

        setNotice("Use a matching group to select larger audiences. Up to 500 individual selections or exclusions are supported.");

        return d;

      }

      return { ...d, people: [...explicitlySelected], excluded: [...exclusions] };

    });

    if (ids.length) setError(undefined);

  }

  const saveLocal = (value: Draft) => localStorage.setItem(draftKey, JSON.stringify(value));

  const validDate = !schedule || draft.sendAt && Number.isFinite(new Date(draft.sendAt).getTime()) && new Date(draft.sendAt).getTime() > Date.now();

  const ready = stats?.reachable ?? 0;
  const purpose = membershipTemplate ? "Transactional" : draft.purpose;
  const immediateAllowed = !!me?.platformAdmin && !!w?.permissions.includes("communications.send") && purpose === "Transactional" && template?.category === "Utility";
  const blockers = [
    !sender && "Choose a verified WhatsApp sender.",
    !template && "Choose an approved template.",
    !selection && "Select recipients.",
    audience.isFetching ? "Checking recipient eligibility…" : !!selection && !ready &&
      ("No eligible WhatsApp destinations." + (stats?.reasons.length ? " " + stats.reasons.map(reason => reason.reason + " (" + reason.count + ")").join("; ") + "." : "")),
  ].filter(Boolean);
  const hasTitle = draft.title.trim().length > 1;
  const canSubmit = !blockers.length && hasTitle && !!validDate;
  const canSendNow = !blockers.length && immediateAllowed;

  async function submit(action: "Submit" | "SendNow") {
    const immediate = action === "SendNow";
    if (!(immediate ? canSendNow : canSubmit) || !template || !sender || !selection || saving.current) return;

    saving.current = true;

    setBusy(true);

    setError(undefined);

    try {

      const current = await api<Audience>(endpoint + "/whatsapp/audience", "POST", { orgId, selection, filter, purpose, review: true });

      if (JSON.stringify(current.stats) !== JSON.stringify(stats)) {

        await audience.refetch();

        throw new Error("The audience changed. Review the updated counts before submitting.");

      }

      const payload = {

        orgId, accountId: sender.id, templateId: template.id, channel: "WhatsApp", title: immediate && !hasTitle ? template.name : draft.title.trim(),

        body: template.body, subject: template.subject, purpose: membershipTemplate ? "Transactional" : draft.purpose, rules: JSON.stringify(selection),

        sendAt: !immediate && schedule ? new Date(draft.sendAt).toISOString() : new Date().toISOString(), timeZone: zone,

        version: draft.campaign?.version ?? 1,

      };

      const existing = draft.campaign;

      const campaign = await api<{ id: string; version: number }>(

        endpoint + "/campaigns" + (existing ? "/" + existing.id : ""), existing ? "PUT" : "POST", payload,

      );

      const saved = { ...draft, accountId: sender.id, campaign };

      setDraft(saved);

      saveLocal(saved);

      await api(endpoint + "/campaigns/" + campaign.id + "/status", "POST", { action, version: campaign.version });

      localStorage.removeItem(draftKey);

      void cache.invalidateQueries({ queryKey: ["gov"] });

      setDraft(emptyDraft);

      setReview(false);

      setNotice(immediate ? "Campaign queued for immediate delivery. Track it in Campaigns." : "Campaign submitted for independent approval. Track it in Campaigns.");

    } catch (e) { setError(e); } finally { saving.current = false; setBusy(false); }

  }



  const filteredUnits = (mode === "Regions" ? regions : clubs).filter(u => u.name.toLowerCase().includes(search.trim().toLowerCase()));

  const chosenLabels = units.filter(u => draft.units.includes(u.id));

  const modeStats = [

    ["Regions represented", stats?.regions ?? 0, ""], ["Clubs represented", stats?.clubs ?? 0, ""],

    ["Members selected", stats?.members ?? 0, ""], ["Eligible destinations", ready, "Eligible"],

    ["Missing numbers", stats?.reasons.find(r => r.reason === "Missing or invalid number")?.count ?? 0, "Missing or invalid number"],

    ["Excluded", stats?.excluded ?? 0, "Excluded"],

  ] as const;



  function memberTable(items: Member[], selectable: boolean) {

    return <div className="wa-list"><table className="wa-members"><thead><tr>

      {selectable && <th><input type="checkbox" aria-label="Select this page" checked={items.length > 0 && items.every(r => r.selected)}

        onChange={e => changePeople(items, e.target.checked)} /></th>}

      <th>Member</th><th>Region / Club</th><th>Role</th><th>Eligibility</th>

    </tr></thead><tbody>{items.map(row => <tr key={row.id} className={row.selected ? "wa-selected" : ""}>

      {selectable && <td><input type="checkbox" aria-label={"Select " + row.name} checked={row.selected} onChange={e => changePeople([row], e.target.checked)} /></td>}

      <td><div className="wa-member-name"><MemberPhoto member={row}/><span><strong>{row.name}</strong><small>{row.number}{row.phone ? " · " + row.phone : ""}</small></span></div></td>

      <td>{row.region || "—"}<small>{row.club}</small></td><td><span className="wa-role">{row.designation}</span></td>

      <td>{row.reason || "Eligible"}</td>

    </tr>)}</tbody></table>{!items.length && !audience.isFetching && <p>No matching members.</p>}</div>;

  }



  function pager() {

    return <div className="wa-pager"><small>{audience.data?.total ?? 0} matching members</small><button className="secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>

      <span>{page}</span><button className="secondary" type="button" disabled={!audience.data || page * audience.data.size >= audience.data.total} onClick={() => setPage(page + 1)}>Next</button></div>;

  }



  return <div className="wa-compose">

    <header className="wa-header">
      <h1>Compose campaign</h1>
      <p>Select your audience and prepare your WhatsApp message</p>
    </header>

    <ErrorBox error={error || accounts.error || templates.error || scope.error || audience.error}/>

    {notice && <p role="status" className="wa-notice">{notice}</p>}

    <section className="wa-top-fields">

      <label>Campaign name<input maxLength={160} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} placeholder="Enter campaign name" /></label>

      <label>Sending account<select value={sender?.id || ""} onChange={e=>{setDraft({...draft,accountId:e.target.value,templateId:"",people:[],units:[],matches:[],excluded:[],campaign:undefined});switchMode(mode);leaveReview();}}>

        <option value="">Choose a verified sender</option>{senders.map(a=><option key={a.id} value={a.id}>{a.name} · {a.sender}</option>)}

      </select></label>

    </section>

    {!accounts.isPending && !sender && <p className="wa-notice">No verified WhatsApp sender is available. <Link to={root+"/Settings?tab=Providers"}>Manage sending accounts</Link></p>}

    <section className="wa-stats" aria-label="Live audience statistics"><strong><BarChart3 size={18}/> Live selection</strong>

      {modeStats.map(([label,value,reasonFilter])=><button type="button" key={label} onClick={()=>showReview(reasonFilter)} disabled={!stats?.members}><b>{value.toLocaleString()}</b><span>{label}</span></button>)}

    </section>

    {review ? <section className="wa-panel wa-review">

      <header><h2>Review recipients</h2><button type="button" className="secondary" onClick={leaveReview}>Back to compose</button></header>

      <p>{draft.title || "Untitled campaign"} · {sender?.name} · {template?.name || "Choose a template"}{template && " · " + template.language}</p>

      <p>{schedule && draft.sendAt ? "Requested schedule " + new Date(draft.sendAt).toLocaleString() + " · " + zone : immediateAllowed ? "Choose Send now or submit for approval below." : "The campaign can be scheduled after approval."}</p>

      {chosenLabels.length>0 && <p>Selected areas {chosenLabels.map(u=>u.name).join(", ")}</p>}

      <div className="wa-tabs"><button type="button" onClick={()=>showReview("")}>All selected</button><button type="button" onClick={()=>showReview("Eligible")}>Eligible</button>

        {stats?.reasons.map(item=><button type="button" key={item.reason} onClick={()=>showReview(item.reason)}>{item.reason} · {item.count}</button>)}</div>

      {memberTable(rows,true)}{pager()}

      {!!message && <div className="wa-bubble">{message}</div>}

      <p>{immediateAllowed ? "Send now queues this transactional campaign for eligible recipients. You can also submit it for independent approval." : "Send now is available to Platform Admins using an approved Utility template for a transactional campaign. Other campaigns require independent approval."}</p>

    </section> : <div className="wa-columns">

      <section className="wa-panel wa-audience"><h2><Users size={19}/> Choose recipients</h2>

        <div className="wa-tabs" aria-label="Recipient selection mode">{(["Regions","Clubs","Members"] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>switchMode(m)}>{m}</button>)}</div>

        {mode === "Clubs" && <details className="wa-region-filter"><summary>Filter regions{clubRegions.length > 0 && " · " + clubRegions.length}</summary>

          <div className="wa-unit-children">{regions.map(region=><label key={region.id}><input type="checkbox" checked={clubRegions.includes(region.id)} onChange={e=>setClubRegions(toggle(clubRegions,region.id,e.target.checked))}/>{region.name}</label>)}</div>

        </details>}

        {mode === "Members" && <div className="wa-filters"><label>Region<select value={regionFilter} onChange={e=>{setRegionFilter(e.target.value);setClubFilter("");setPage(1);}}><option value="">All regions</option>{regions.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>

          {mode==="Members" && <><label>Club<select value={clubFilter} onChange={e=>{setClubFilter(e.target.value);setPage(1);}}><option value="">All clubs</option>{clubs.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>

            <label>Role<select value={role} onChange={e=>{setRole(e.target.value);setPage(1);}}><option value="">All roles</option>{(scope.data?.designations ?? []).map((v:string)=><option key={v}>{v}</option>)}</select></label>

            <label>Membership status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>{["Active","Inactive","Suspended","Expired","Resigned","All"].map(v=><option key={v}>{v}</option>)}</select></label></>}

        </div>}

        <label className="wa-search"><Search size={16}/><input aria-label={"Search "+mode.toLowerCase()} value={search} maxLength={100} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder={mode==="Members"?"Search name, ID or phone":"Search "+mode.toLowerCase()}/></label>

        {mode === "Members" ? <>

          <div className="wa-pager"><button type="button" className="secondary" disabled={!rows.length} onClick={()=>changePeople(rows,true)}>Select this page</button>

            <button type="button" className="secondary" disabled={!rows.length || draft.matches.length>=6 || search.trim()!==term} onClick={()=>setDraft({...draft,matches:[...draft.matches,filter]})}>Select all matching results</button></div>

          {memberTable(rows,true)}{pager()}

        </> : <>

          <p>{mode==="Regions" ? "Selecting a region includes members from its clubs." : "Select clubs across the regions covered by this sender."}</p>

          <label className="wa-select-all"><input type="checkbox" checked={filteredUnits.length>0 && filteredUnits.every(u=>draft.units.includes(u.id))} onChange={e=>changeUnit(filteredUnits.map(u=>u.id),e.target.checked)}/> Select all matching {mode.toLowerCase()}</label>

          <div className="wa-list">{filteredUnits.map(u=>{

            const children = units.filter(c=>c.level==="Club" && c.parentId===u.id);

            const inherited = u.parentId!=null && draft.units.includes(u.parentId);

            const checked = inherited || draft.units.includes(u.id);

            const partial = !checked && children.some(c=>draft.units.includes(c.id));

            return <div className={"wa-unit"+(checked?" wa-selected":"")} key={u.id}><div className="wa-unit-head">

              <label><input aria-label={u.name} type="checkbox" checked={checked} disabled={inherited} ref={el=>{if(el)el.indeterminate=partial;}} onChange={e=>changeUnit([u.id],e.target.checked)}/><span className="wa-unit-copy"><strong>{u.name}</strong><small>{u.level==="Region" ? u.clubs+" clubs · " : ""}{u.members} members · {u.ready} eligible</small></span></label>

              {u.level==="Region" && <button type="button" className="secondary" aria-expanded={open.includes(u.id)} onClick={()=>setOpen(toggle(open,u.id,!open.includes(u.id)))}>{open.includes(u.id)?"Hide clubs":"Show clubs"}<ChevronRight size={15} aria-hidden="true"/></button>}

            </div>{open.includes(u.id) && <div className="wa-unit-children">{children.map(c=><label key={c.id}><input type="checkbox" checked={checked||draft.units.includes(c.id)} disabled={checked} onChange={e=>changeUnit([c.id],e.target.checked)}/>{c.name} · {c.members} members · {c.ready} eligible</label>)}</div>}</div>;

          })}{!filteredUnits.length && <p>No matching {mode.toLowerCase()}.</p>}</div>

          {!!member && <div className="wa-preview-person"><MemberPhoto member={member}/><span>{member.name}<small>{member.number} · {member.club}</small></span><button type="button" className="secondary" onClick={()=>showReview()}>Review members</button></div>}

        </>}

        <div className="wa-chips">{chosenLabels.map(u=><button key={u.id} type="button" onClick={()=>changeUnit([u.id],false)} aria-label={"Remove "+u.name}>{u.name} ×</button>)}

          {draft.matches.map((_,i)=><button key={i} type="button" onClick={()=>setDraft({...draft,matches:draft.matches.filter((_,j)=>i!==j)})}>Matching group {i+1} ×</button>)}

          {draft.people.length>0 && <span>{draft.people.length} individually selected</span>}{draft.excluded.length>0 && <span>{draft.excluded.length} individually excluded</span>}

          {!!selection && <button type="button" className="secondary" onClick={()=>setDraft({...draft,units:[],people:[],matches:[],excluded:[]})}>Clear selection</button>}</div>

      </section>

      <section className="wa-panel"><h2><Send size={19}/> Create message</h2>

        <label>Approved template<select value={template?.id || ""} onChange={e=>{
          const choice = choices.find(t => t.id === e.target.value);
          setDraft({...draft,templateId:e.target.value, purpose: choice?.body.includes("{{membership_status}}") ? "Transactional" : draft.purpose});
        }}><option value="">Choose a template</option>

          {choices.map(t=><option key={t.id} value={t.id}>{t.body.includes("{{membership_status}}") ? "General Message" : t.name} · {t.language}</option>)}</select></label>

        {template && <p className="wa-verified"><CheckCircle2 size={15}/> Approved · {template.language}</p>}

        {sender?.provider === "Meta" && sender.businessId && w?.permissions.includes("communications.configure") && <TemplateSetup accountId={sender.id} showSettingsLink={false}/>}
        {!!sender && !templates.isPending && !choices.length && <p className="wa-template-warning"><CircleAlert size={17} aria-hidden="true"/><span>No compatible approved templates.</span><Link to={root+"/Settings?tab=Providers"}>Provider settings</Link></p>}

        <label>Message from approved template<textarea value={template?.body || ""} readOnly rows={7}/></label>

        {membershipTemplate ? <small>Name, membership ID, region and status are filled from each recipient’s membership.</small>
          : template?.body.includes("{{member_name}}") && <small>Member name is filled automatically for each recipient.</small>}

        <label>Purpose<select disabled={membershipTemplate} value={membershipTemplate ? "Transactional" : draft.purpose} onChange={e=>setDraft({...draft,purpose:e.target.value as Draft["purpose"]})}><option>Transactional</option><option>Promotional</option></select></label>

        <div className="wa-tabs"><button type="button" aria-pressed={!schedule} onClick={()=>{setSchedule(false);setDraft({...draft,sendAt:""});}}>Send after approval</button><button type="button" aria-pressed={schedule} onClick={()=>setSchedule(true)}>Schedule</button></div>

        {schedule && <label>Send at ({zone})<input type="datetime-local" value={draft.sendAt} onChange={e=>setDraft({...draft,sendAt:e.target.value})}/></label>}

      </section>

      <section className="wa-panel"><h2><Eye size={19}/> Live preview</h2>

        {member && <div className="wa-preview-person"><MemberPhoto member={member}/><span><strong>{member.name}</strong><small>{member.number} · {member.club} · {member.region}</small><small>{member.designation}</small></span></div>}

        {(audience.data?.sample.length ?? 0)>1 && <label>Preview recipient<select value={member?.id || ""} onChange={e=>setPreviewId(e.target.value)}>{audience.data?.sample.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}

        <div className="wa-preview-device"><div className="wa-chat-head"><MessageCircle size={20}/><span><strong>{sender?.name || "Impact International"}</strong><small>{sender?"Verified business sender":"No sender selected"}</small></span></div>

          <div className="wa-bubble">{message || "Choose an approved template to see the message."}</div></div>

        {member?.reason && <p>{member.reason}</p>}

        {!!stats?.excluded && <button type="button" className="secondary" onClick={()=>showReview()}>Review {stats.excluded} excluded</button>}

      </section>

    </div>}

    <footer className="wa-actions"><span><MessageCircle size={19}/> {audience.isFetching ? "Updating audience…" : `${ready.toLocaleString()} eligible destinations · ${stats?.excluded ?? 0} excluded`}</span>

      <button type="button" className="secondary" onClick={()=>{try{saveLocal({...draft,accountId:sender?.id ?? ""});setNotice("Draft saved in this browser.");}catch(e){setError(e);}}}>Save draft</button>

      {review ? <button type="button" className="secondary" disabled={!canSubmit||busy} onClick={()=>submit("Submit")}>
        Submit WhatsApp campaign for approval
      </button> : <button type="button" className="secondary" disabled={!selection||audience.isFetching} onClick={()=>showReview()}>Review recipients</button>}
      {immediateAllowed && <button type="button" className="wa-send" disabled={!canSendNow||busy} onClick={()=>submit("SendNow")}>
        {busy ? "Working…" : ready ? "Send now to " + ready.toLocaleString() : "Send now"}
      </button>}
      {blockers.length > 0 && <div role="status"><small>{blockers.join(" ")}</small></div>}
      {review && !hasTitle && <small>Enter a campaign name to submit for approval. Send now can use the template name.</small>}
      {review && schedule && !validDate && <small>Choose a future date to submit a scheduled campaign.</small>}

    </footer>

    <nav className="wa-nav" aria-label="WhatsApp communications">{nav.map(([label,path],i) =>

      <Link key={path} className={i===0 ? "active" : ""} aria-current={i===0 ? "page" : undefined} to={root+"/"+path}>

        {i===1 ? <Inbox size={16}/> : i===4 ? <BarChart3 size={16}/> : null}{label}</Link>)}</nav>

  </div>;

}
