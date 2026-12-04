import { Fragment, useId, useState } from "react";
import { Building2, CheckCircle2, ChevronDown, ChevronRight, Coins, Download, History, Info, Layers, MapPin, Pencil, Search, Settings2, TriangleAlert, Users, Zap } from "lucide-react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { ErrorBox, Skeleton, useWorkspace } from "../App";
import "./FinanceDuesHome.css";

const base = "/finance/annual-dues";
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const shortMoney = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
const printDate = (value: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value));

type Settings = {
  expiryMonth: number;
  expiryDay: number;
  firstHalfFee: number;
  secondHalfFee: number;
  version: number;
  expiryDate: string;
  today: string;
  firstReportYear: number;
  secondHalfStarts: string;
  currentFee: number;
  canConfigure: boolean;
  canConfigureQuickAmounts: boolean;
  canWrite: boolean;
  canActivate: boolean;
  quickAmounts: { first: number; second: number };
  organizations: {id: string; name: string; type: string; parentId: string | null}[];
};

type Member = {
  id: string;
  number: string;
  name: string;
  club: string;
  regionId: string | null;
  paid: boolean;
  amount: number;
  outstanding: number;
  paidOn: string | null;
  membershipStatus: string;
  endsAt: string | null;
  version: number;
};

type ReportView = "club" | "region" | "member";
type Group = { id: string | null; name: string; members: number; paid: number; unpaid: number; collected: number; outstanding: number };

type Report = {
  cycleYear: number;
  cycleStart: string;
  cycleEnd: string;
  secondHalfStarts: string;
  historical: boolean;
  pendingFee: number;
  groups?: Group[];
  total: number;
  totals: {paid: number; unpaid: number; collected: number; outstanding: number} | null;
  items: Member[];
};

const bulkLimit = 500;
const pageSize = 50;
const canSelectMember = (member: Member) =>
  !member.paid && ["Active", "Inactive", "Suspended", "Expired"].includes(member.membershipStatus);
const paymentMethods = ["Cash", "UPI", "Bank transfer", "Cheque", "Other"];
const duesQueryKeys = ["annual-dues-report", "members", "member-profile", "member-metrics", "my-membership"];

export default function AnnualDuesPage({ initialSettings = false, initialView = "member" }: { initialSettings?: boolean; initialView?: ReportView }) {
  const { w } = useWorkspace();
  const [showSettings, setShowSettings] = useState(initialSettings);
  const [view, setView] = useState<ReportView>(initialView);
  const [history, setHistory] = useState(false);
  const [treeSearch, setTreeSearch] = useState("");
  const [openRegions, setOpenRegions] = useState<string[]>([]);
  const [region, setRegion] = useState("");
  const [club, setClub] = useState("");
  const [year, setYear] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const settings = useQuery<Settings>({
    queryKey: ["annual-dues-settings", w?.id],
    queryFn: () => api(base + "/settings"),
    enabled: !!w,
  });
  const query = new URLSearchParams({ page: String(page), view });
  if (region) query.set("regionId", region);
  if (club) query.set("clubId", club);
  if (status) query.set("status", status);
  if (year) query.set("cycleYear", year);
  if (search.trim()) query.set("search", search.trim());
  const report = useQuery<Report>({
    queryKey: ["annual-dues-report", w?.id, query.toString()],
    queryFn: () => api(base + "/members?" + query),
    enabled: !!settings.data,
    placeholderData: keepPreviousData,
  });
  const config = settings.data;
  const countParams = new URLSearchParams();
  if (year) countParams.set("cycleYear", year);
  const scopeCounts = useQuery({
    queryKey: ["annual-dues-report", w?.id, year, "scope-counts"],
    enabled: !!config,
    queryFn: async () => {
      const loadGroups = async (view: "region" | "club") => {
        const groups: Group[] = [];
        for (let page = 1; ; page++) {
          const params = new URLSearchParams(countParams);
          params.set("page", String(page));
          params.set("view", view);
          const result = await api<Report>(base + "/members?" + params);
          groups.push(...(result.groups ?? []));
          if (page * pageSize >= result.total) return groups;
        }
      };
      const [regions, clubs] = await Promise.all([loadGroups("region"), loadGroups("club")]);
      return { regions, clubs };
    },
  });
  const currentYear = Number(config?.expiryDate.slice(0, 4));
  const exportParams = new URLSearchParams(query);
  exportParams.delete("page");
  exportParams.set("format", "csv");
  const exportUrl = "/api/v1" + base + "/members?" + exportParams;
  const regions = config?.organizations.filter(o => o.type === "Region") ?? [];
  const clubs = config?.organizations.filter(o => o.type === "Club") ?? [];
  const activeRegion = regions.find(o => o.id === region);
  const activeClub = clubs.find(o => o.id === club);
  const scope = scopeCounts.data;
  const groups = club ? scope?.clubs.filter(group => group.id === club) : region ? scope?.regions.filter(group => group.id === region) : scope?.regions;
  const totals = groups?.reduce((sum, group) => ({
    paid: sum.paid + group.paid, unpaid: sum.unpaid + group.unpaid,
    collected: sum.collected + group.collected, outstanding: sum.outstanding + group.outstanding,
  }), { paid: 0, unpaid: 0, collected: 0, outstanding: 0 }) ?? report.data?.totals;
  const paid = totals?.paid ?? 0;
  const unpaid = totals?.unpaid ?? 0;
  const coverage = paid + unpaid ? Math.round(paid * 100 / (paid + unpaid)) : 0;
  const number = (n: number) => n.toLocaleString("en-IN");
  const matches = (name: string) => name.toLowerCase().includes(treeSearch.trim().toLowerCase());
  const formatYear = (value: number) => (value - 1) + "–" + String(value).slice(-2);
  function switchView(next: ReportView, paymentHistory = false) {
    setView(next);
    setHistory(paymentHistory);
    setSearch("");
    setStatus(paymentHistory ? "paid" : "");
    setPage(1);
  }
  function selectScope(regionId: string, clubId = "") {
    setRegion(regionId);
    setClub(clubId);
    if (regionId) setOpenRegions(previous => previous.includes(regionId) ? previous : [...previous, regionId]);
    switchView("member");
  }
  const tabs = [
    { view: "member", name: "Members", icon: Users },
    { view: "region", name: "Region overview", icon: MapPin },
    { view: "club", name: "Club overview", icon: Layers },
    { view: "member", name: "Payment history", icon: History, history: true },
  ] as const;
  const metrics = [
    { label: "Total members", value: number(paid + unpaid), icon: Users, tone: "gold" },
    { label: "Paid members", value: number(paid), icon: CheckCircle2, tone: "green" },
    { label: "Collected", value: shortMoney(totals?.collected ?? 0), icon: Coins, tone: "blue" },
    { label: "Outstanding", value: shortMoney(totals?.outstanding ?? 0), icon: TriangleAlert, tone: "red" },
  ];

  return <div className="simple-finance annual-dues-report dues-reference">
    <header className="dues-titlebar">
      <div><h1>Dues & Membership</h1><p>Track collections across regions, clubs and members</p></div>
      {config && <label className="dues-year">Financial Year
        <select aria-label="Financial Year" value={year} onChange={e => { setYear(e.target.value); setPage(1); }}>
          <option value="">{formatYear(currentYear)}</option>
          {Array.from({length: Math.max(0, currentYear - config.firstReportYear)}, (_, i) => currentYear - i - 1)
            .map(value => <option key={value} value={value}>{formatYear(value)}</option>)}
        </select>
      </label>}
      <div className="dues-header-actions">
        {(config?.canConfigure || config?.canConfigureQuickAmounts) && <button className="secondary" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}><Settings2 size={17}/> Dues settings</button>}
        {config && <a className="button dues-export" download href={exportUrl}><Download size={17}/> Export report</a>}
      </div>
    </header>
    <ErrorBox error={settings.error || scopeCounts.error}/>
    {settings.isPending && <Skeleton/>}
    {config && <>
      <section className="annual-dues-kpis" aria-label="Dues totals for selected scope">
        {metrics.map(({ label, value, icon: Icon, tone }) => <div key={label}>
          <span className={`dues-metric-icon dues-${tone}`}><Icon size={26}/></span>
          <span>{label}<strong>{scopeCounts.isPending && !totals ? "—" : value}</strong></span>
        </div>)}
      </section>
      <nav className="dues-tabs" aria-label="Dues report view">
        {tabs.map(tab => <button key={tab.name} type="button" aria-pressed={view === tab.view && history === ("history" in tab)}
          onClick={() => switchView(tab.view, "history" in tab)}><tab.icon size={19}/>{tab.name}</button>)}
      </nav>
      <QuickAmounts settings={config} editing={showSettings && config.canConfigureQuickAmounts} onEdit={() => setShowSettings(!showSettings)}/>
      {showSettings && config.canConfigure && <DuesSettings key={config.version} settings={config}/>}
      <div className="dues-columns">
        <aside className="dues-tree" aria-label="Regions and clubs">
          <h2>Regions & Clubs</h2>
          <label className="dues-search"><Search size={16}/><input aria-label="Search region or club" placeholder="Search region or club" value={treeSearch} onChange={e => setTreeSearch(e.target.value)}/></label>
          <button className="dues-tree-node" aria-current={!region && !club ? "true" : undefined} onClick={() => selectScope("")}>
            <Layers size={17}/> All regions <small>{scope ? number(scope.regions.reduce((sum, group) => sum + group.members, 0)) : "—"}</small>
          </button>
          {regions.map(item => {
            const regionClubs = clubs.filter(o => o.parentId === item.id && (matches(item.name) || matches(o.name)));
            if (!matches(item.name) && !regionClubs.length) return null;
            const open = openRegions.includes(item.id) || !!treeSearch.trim();
            return <div className="dues-tree-branch" key={item.id}>
              <div className="dues-tree-region">
                <button aria-label={(open ? "Collapse " : "Expand ") + item.name} aria-expanded={open} onClick={() => setOpenRegions(previous => previous.includes(item.id) ? previous.filter(id => id !== item.id) : [...previous, item.id])}>
                  {open ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
                </button>
                <button className="dues-tree-node" aria-current={region === item.id && !club ? "true" : undefined} onClick={() => selectScope(item.id)}>
                  <MapPin size={17}/>{item.name}<small>{scope ? number(scope.regions.find(group => group.id === item.id)?.members ?? 0) : "—"}</small>
                </button>
              </div>
              {open && regionClubs.map(item => <button className="dues-tree-node dues-tree-club" key={item.id} aria-current={club === item.id ? "true" : undefined} onClick={() => selectScope(region === item.parentId ? region : item.parentId ?? "", item.id)}>
                <Building2 size={16}/>{item.name}<small>{scope ? number(scope.clubs.find(group => group.id === item.id)?.members ?? 0) : "—"}</small>
              </button>)}
            </div>;
          })}
          {clubs.filter(item => !regions.some(o => o.id === item.parentId) && matches(item.name)).map(item =>
            <button className="dues-tree-node" key={item.id} aria-current={club === item.id ? "true" : undefined} onClick={() => selectScope("", item.id)}>
              <Building2 size={16}/>{item.name}<small>{scope ? number(scope.clubs.find(group => group.id === item.id)?.members ?? 0) : "—"}</small>
            </button>)}
        </aside>
        <section className="sf-results dues-member-panel">
          <header className="dues-panel-head">
            <div><small>{activeRegion?.name ?? "Dues & Membership"}{activeClub && " / " + activeClub.name}</small>
              <h2>{history ? "Payment history" : view !== "member" ? view === "region" ? "Region overview" : "Club overview" : activeClub?.name ?? activeRegion?.name ?? "All regions"}</h2>
              <p>{number(paid + unpaid)} members · {number(paid)} paid · {number(unpaid)} unpaid</p>
            </div>
            <div className="dues-progress">{coverage}% paid <progress max={100} value={coverage} aria-label="Share of memberships paid"/></div>
          </header>
          <div className="dues-filters">
            <label className="dues-search"><Search size={16}/><input aria-label="Search dues" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
              placeholder={view === "member" ? "Search name or member ID" : view === "club" ? "Search club" : "Search region"}/></label>
            {!history && <select aria-label="Dues status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
              <option value="">Dues: All</option><option value="unpaid">Dues: Unpaid</option><option value="paid">Dues: Paid</option>
            </select>}
            <a className="button dues-export" download href={exportUrl}><Download size={15}/> Export</a>
          </div>
          <ErrorBox error={report.error}/>
          {report.isPending && <Skeleton/>}
          {report.data && <DuesGrid key={JSON.stringify([w?.id, view, history, year, region, club, report.data.cycleYear])}
            report={report.data} view={view} config={config} params={query}
            page={page} onPage={setPage} loading={report.isPlaceholderData}/>}
        </section>
      </div>
    </>}
  </div>;
}

type GridProps = {
  report: Report;
  view: ReportView;
  config: Settings;
  params: URLSearchParams;
  page: number;
  onPage: (page: number) => void;
  loading: boolean;
};

function DuesGrid({ report, view, config, params, page, onPage, loading }: GridProps) {
  const { w } = useWorkspace();
  const client = useQueryClient();
  const gridId = useId();
  const [expanded, setExpanded] = useState<Record<string, "all" | "unpaid">>({});
  const [payment, setPayment] = useState<{memberId: string; date: string; amount: number}>();
  const [selected, setSelected] = useState<Member[]>([]);
  const [bulkPayment, setBulkPayment] = useState<{amount: number; date: string}>();
  const [bulkNotice, setBulkNotice] = useState("");
  const clubId = params.get("clubId");
  const canBulkPay = view === "member" && config.canWrite && !!config.quickAmounts;
  const selectClub = useMutation({
    mutationFn: async () => {
      if (!clubId) throw new Error("Select a club first.");
      const query = new URLSearchParams(params);
      query.delete("search");
      query.set("view", "member");
      query.set("clubId", clubId);
      query.set("status", "unpaid");
      query.set("cycleYear", String(report.cycleYear));
      const members = new Map(selected.map(member => [member.id, member]));
      for (let nextPage = 1; ; nextPage++) {
        query.set("page", String(nextPage));
        const result = await api<Report>(base + "/members?" + query);
        for (const member of result.items.filter(canSelectMember)) members.set(member.id, member);
        if (members.size > bulkLimit) throw new Error("A bulk payment can include up to 500 members. Select a smaller group using the checkboxes.");
        if (nextPage * pageSize >= result.total) break;
      }
      return Array.from(members.values());
    },
    onSuccess: members => {
      setSelected(members);
      setBulkNotice(members.length ? "" : "This club has no eligible unpaid members.");
    },
  });
  const recordBulkPayment = useMutation({
    mutationFn: ({ amount, date, method, reference }: {amount: number; date: string; method: string; reference: string}) =>
      api(base + "/bulk-payment", "POST", {
        members: selected.map(member => ({ id: member.id, expectedCollected: member.amount })),
        presetAmount: amount, paidOn: date, cycleYear: report.cycleYear, method, reference,
      }),
    onSuccess: async () => {
      setBulkNotice(`Payment recorded for ${selected.length} members.`);
      setSelected([]);
      setBulkPayment(undefined);
      onPage(1);
      await Promise.all(duesQueryKeys.map(key => client.invalidateQueries({ queryKey: [key] })));
    },
  });
  const pendingFee = report.pendingFee ?? config.currentFee;
  const update = useMutation({
    mutationFn: ({ member, action, paidOn, amount, method, reference }: { member: Member; action: "paid" | "unpaid" | "activate"; paidOn?: string; amount?: number; method?: string; reference?: string }) =>
      action === "activate"
        ? api(base + "/members/" + member.id + "/activate", "POST", { version: member.version })
        : api(base + "/members/" + member.id + "/payment", "PUT", { paid: action === "paid", paidOn, cycleYear: report.cycleYear, presetAmount: amount, expectedCollected: member.amount, method, reference }),
    onSuccess: async (_, { action }) => {
      setPayment(undefined);
      const status = params.get("status");
      if (report.items.length === 1 && status === "paid" && action === "unpaid") {
        onPage(Math.max(1, page - 1));
      }
      await Promise.all(duesQueryKeys
        .map(key => client.invalidateQueries({ queryKey: [key] })));
    },
  });

  function toggle(id: string, mode: "all" | "unpaid") {
    if (payment?.memberId === id) {
      if (update.isPending) return;
      setPayment(undefined);
    }
    setExpanded(previous => {
      const next = { ...previous };
      if (next[id] === mode) delete next[id];
      else next[id] = mode;
      return next;
    });
  }

  const memberView = view === "member";
  const label = view === "region" ? "Region" : "Club";
  const bulkBusy = selectClub.isPending || recordBulkPayment.isPending || update.isPending;
  const selectionLocked = bulkBusy || !!bulkPayment;
  const bulkOverpayment = bulkPayment?.date ? selected.filter(member => bulkPayment.amount >
    (member.paidOn ? member.outstanding : bulkPayment.date < report.secondHalfStarts ? config.firstHalfFee : config.secondHalfFee)) : [];
  return <>
    <ErrorBox error={update.error}/>
    {canBulkPay && <section className="dues-bulk" aria-label="Bulk dues payments">
      <div className="sf-actions">
        {clubId && <button type="button" className="secondary" disabled={loading || selectionLocked}
          onClick={() => selectClub.mutate()}>{selectClub.isPending ? "Selecting club members…" : "Select all unpaid in this club"}</button>}
        <span role="status">{selected.length} of {bulkLimit} members selected</span>
        {!!selected.length && <button type="button" className="secondary" disabled={selectionLocked}
          onClick={() => { setSelected([]); setBulkNotice(""); }}>Clear selection</button>}
        {[config.quickAmounts.first, config.quickAmounts.second].map((amount, index) =>
          <button type="button" key={index} className={index === 0 ? "dues-preset dues-preset-first" : "dues-preset dues-preset-second"}
            disabled={loading || selectionLocked || !selected.length} onClick={() => {
              recordBulkPayment.reset();
              setBulkNotice("");
              setPayment(undefined);
              setBulkPayment({ amount, date: report.historical ? "" : config.today });
            }}>Bulk paid {shortMoney(amount)}</button>)}
      </div>
      {bulkNotice && <p role="status">{bulkNotice}</p>}
      <ErrorBox error={selectClub.error}/>
      <ErrorBox error={recordBulkPayment.error}/>
      {!!selected.length && <details open={bulkPayment ? true : undefined}>
        <summary>Review selected members ({selected.length})</summary>
        <ul className="annual-dues-selection">{selected.map(member => <li key={member.id}>
          <label><input type="checkbox" checked disabled={selectionLocked}
            onChange={() => setSelected(previous => previous.filter(entry => entry.id !== member.id))}/>
            {member.name} · {member.number} · {member.club}</label>
        </li>)}</ul>
      </details>}
      {bulkPayment && <form className="annual-dues-payment" onSubmit={e => {
        e.preventDefault();
        if (loading || bulkBusy || bulkOverpayment.length || !selected.length) return;
        const form = new FormData(e.currentTarget);
        recordBulkPayment.mutate({ ...bulkPayment, method: String(form.get("method")), reference: String(form.get("reference")) });
      }}>
        <p>Record {money(bulkPayment.amount)} per member for {selected.length} members, totaling {money(bulkPayment.amount * selected.length)}, for the membership year ending {report.cycleYear}.</p>
        {!!bulkOverpayment.length && <p role="alert">This amount exceeds the balance for {bulkOverpayment.length} selected members. Cancel to change the selection or amount.</p>}
        <label>Actual payment date<input type="date" required value={bulkPayment.date} disabled={bulkBusy}
          min={report.cycleStart} max={config.today < report.cycleEnd ? config.today : report.cycleEnd}
          onChange={e => setBulkPayment({ ...bulkPayment, date: e.target.value })}/></label>
        <label>Payment method<select name="method" required disabled={bulkBusy}>
          <option value="">Choose payment method</option>
          {paymentMethods.map(method => <option key={method}>{method}</option>)}
        </select></label>
        <label>Reference (optional)<input name="reference" maxLength={160} disabled={bulkBusy}/></label>
        <div className="sf-actions">
          <button disabled={loading || bulkBusy || !!bulkOverpayment.length}>Confirm bulk payment</button>
          <button type="button" className="secondary" disabled={bulkBusy} onClick={() => {
            recordBulkPayment.reset();
            setBulkPayment(undefined);
          }}>Cancel</button>
        </div>
      </form>}
    </section>}
    {loading && <Skeleton/>}
    <div hidden={loading}>
    <div className="sf-table annual-dues-grid">
      {memberView ? <table role="table" aria-label="Member dues">
        <thead><tr><th scope="col">Member</th><th scope="col">Region / Club</th><th scope="col">Membership</th><th scope="col">Dues / Balance</th><th scope="col">Quick actions</th></tr></thead>
        <tbody role="rowgroup">{report.items.map(member => {
          const open = !!expanded[member.id];
          const panel = gridId + member.id;
          const closed = !["Active", "Inactive", "Suspended", "Expired"].includes(member.membershipStatus);
          const current = member.membershipStatus === "Active" && member.endsAt && new Date(member.endsAt) > new Date();
          const remaining = member.paidOn ? member.outstanding : payment?.date && payment.date < report.secondHalfStarts ? config.firstHalfFee : config.secondHalfFee;
          const overpayment = !!payment?.date && payment.amount > remaining;
          return <Fragment key={member.id}>
            <tr role="row" className={open ? "annual-dues-open" : undefined}>
              <td role="cell"><div className="dues-identity">{canBulkPay && canSelectMember(member) && <input className="annual-dues-select" type="checkbox"
                aria-label={`Select ${member.name} (${member.number})`}
                checked={selected.some(entry => entry.id === member.id)}
                disabled={selectionLocked || selected.length >= bulkLimit && !selected.some(entry => entry.id === member.id)}
                onChange={e => {
                  const checked = e.target.checked;
                  setBulkNotice("");
                  setSelected(previous => checked ? [...previous, member] : previous.filter(entry => entry.id !== member.id));
                }}/>}<span className="dues-avatar" aria-hidden="true">{member.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("")}</span>
                <div><RowToggle name={member.name} open={open} panel={panel} onClick={() => toggle(member.id, "all")}/>
                  <small>{member.number}{member.endsAt && "  |  Expires: " + printDate(member.endsAt)}</small></div>
              </div></td>
              <td role="cell"><span className="annual-phone-label">Region / Club</span>{config.organizations.find(o => o.id === member.regionId)?.name}<small>{member.club}</small></td>
              <td role="cell"><span className="annual-phone-label">Membership</span><span className="dues-status" data-active={member.membershipStatus === "Active"}>{member.membershipStatus}</span></td>
              <td role="cell"><span className="annual-phone-label">Dues / Balance</span><strong className="dues-balance" data-paid={member.paid}>{member.paid ? "Paid" : member.amount > 0 ? "Partially paid" : "Unpaid"}</strong>
                <small>{shortMoney(member.paid ? 0 : member.outstanding ?? pendingFee)} due</small></td>
              <td role="cell"><div className="sf-actions dues-row-actions">{config.canWrite && !closed && !member.paid && config.quickAmounts && <>
                {[config.quickAmounts.first, config.quickAmounts.second].map((amount, i) => <button type="button" className={i === 0 ? "dues-preset dues-preset-first" : "dues-preset dues-preset-second"}
                  key={amount} disabled={selectionLocked || selected.some(entry => entry.id === member.id)} onClick={() => {
                    setExpanded(previous => ({ ...previous, [member.id]: "all" }));
                    setPayment({ memberId: member.id, date: report.historical ? "" : config.today, amount });
                  }}><CheckCircle2 size={15}/> Paid {shortMoney(amount)}</button>)}
              </>}
              {config.canActivate && !closed && !current && !report.historical && <button className="dues-activate" disabled={selectionLocked} onClick={() => update.mutate({ member, action: "activate" })}><Zap size={15}/> Activate</button>}
              {member.paidOn && <button className="secondary dues-payment-history" aria-expanded={open} onClick={() => toggle(member.id, "all")}><History size={15}/> {member.paid ? "Paid on " : "Last payment "}{printDate(member.paidOn)}</button>}
              </div></td>
            </tr>
            {open && <tr role="row" className="annual-dues-detail"><td role="cell" colSpan={5}><div id={panel}>
              <dl className="annual-dues-member-details">
                <div><dt>Membership ID</dt><dd>{member.number}</dd></div>
                <div><dt>Membership expires</dt><dd>{member.endsAt ? printDate(member.endsAt) : "—"}</dd></div>
                <div><dt>Payment date</dt><dd>{member.paidOn ? printDate(member.paidOn) : "—"}</dd></div>
              </dl>
              {config.canActivate && (!closed || member.paid) && <div className="sf-actions">
                {!payment && member.paidOn && <button className="secondary" disabled={selectionLocked || selected.some(entry => entry.id === member.id)} onClick={() =>
                  update.mutate({ member, action: "unpaid" })}>Mark unpaid</button>}

              </div>}
              {payment?.memberId === member.id && <form className="annual-dues-payment" onSubmit={e => {
                e.preventDefault();
                if (selectionLocked || selected.some(entry => entry.id === member.id)) return;
                const form = new FormData(e.currentTarget);
                update.mutate({ member, action: "paid", paidOn: payment.date, amount: payment.amount,
                  method: String(form.get("method")), reference: String(form.get("reference")) });
              }}>
                <p>Record {money(payment.amount)} received for {member.name}, membership year ending {report.cycleYear}.</p>
                {payment.date && <p>{overpayment ? `This amount exceeds the balance of ${money(remaining)}.` : `Balance after payment: ${money(remaining - payment.amount)}.`}</p>}
                <label>Actual payment date<input type="date" required value={payment.date}
                  min={report.cycleStart} max={config.today < report.cycleEnd ? config.today : report.cycleEnd}
                  onChange={e => setPayment({ ...payment, date: e.target.value })}/></label>
                <label>Payment method<select name="method" required>
                  <option value="">Choose payment method</option>
                  {paymentMethods.map(method => <option key={method}>{method}</option>)}
                </select></label>
                <label>Reference (optional)<input name="reference" maxLength={160} /></label>
                <div className="sf-actions">
                  <button disabled={selectionLocked || overpayment || selected.some(entry => entry.id === member.id)}>Save payment</button>
                  <button type="button" className="secondary" disabled={update.isPending} onClick={() => setPayment(undefined)}>Cancel</button>
                </div>
              </form>}
            </div></td></tr>}
          </Fragment>;
        })}</tbody>
      </table> : <table role="table" aria-label={label + " dues"}>
        <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{label}</th><th role="columnheader" scope="col">Members</th><th role="columnheader" scope="col">Paid</th><th role="columnheader" scope="col">Unpaid</th><th role="columnheader" scope="col">Collected</th><th role="columnheader" scope="col">Estimated pending</th><th role="columnheader" scope="col">Paid %</th></tr></thead>
        <tbody role="rowgroup">{report.groups?.map(group => {
          const id = group.id;
          const panel = gridId + id;
          const mode = id ? expanded[id] : undefined;
          const coverage = group.members ? Math.round(group.paid * 100 / group.members) : 0;
          return <Fragment key={id ?? "unassigned"}>
            <tr role="row" className={mode ? "annual-dues-open" : undefined}>
              <td role="cell">{id ? <RowToggle name={group.name} open={!!mode} panel={panel} onClick={() => toggle(id, mode ?? "all")}/> : <strong>{group.name}</strong>}</td>
              <td role="cell"><span className="annual-phone-label">Members</span>{group.members}</td><td role="cell"><span className="annual-phone-label">Paid</span>{group.paid}</td>
              <td role="cell"><span className="annual-phone-label">Unpaid</span>{id && group.unpaid > 0 ? <button type="button" className="annual-dues-count" aria-label={`View ${group.unpaid} unpaid members in ${group.name}`}
                aria-expanded={mode === "unpaid"} aria-controls={mode === "unpaid" ? panel : undefined} onClick={() => toggle(id, "unpaid")}>{group.unpaid}</button> : group.unpaid}</td>
              <td role="cell"><span className="annual-phone-label">Collected</span>{money(group.collected)}</td><td role="cell"><span className="annual-phone-label">Outstanding</span>{money(group.outstanding ?? group.unpaid * pendingFee)}</td>
              <td role="cell"><span className="annual-phone-label">Paid %</span><div className="annual-dues-row-progress"><progress aria-label={group.name + " paid"} value={coverage} max={100}/><span>{coverage}%</span></div></td>
            </tr>
            {id && mode && <tr role="row" className="annual-dues-detail"><td role="cell" colSpan={7}><div id={panel}>
              <NestedDuesGrid key={mode} id={id} name={group.name} parentView={view} mode={mode} config={config} params={params} workspaceId={w?.id}/>
            </div></td></tr>}
          </Fragment>;
        })}</tbody>
      </table>}
    </div>
    {report.total === 0 && <p className="sf-empty">No results match these filters.</p>}
    <footer className="sf-pager">
      {memberView && <span className="dues-footnote"><Info size={14}/> Payment shortcuts record the selected amount. Membership activation is managed separately.</span>}
      <span>{report.total ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, report.total)} of {report.total}</span>
      <button className="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="secondary" disabled={page * pageSize >= report.total} onClick={() => onPage(page + 1)}>Next</button>
    </footer>
    </div>
  </>;
}

function RowToggle({ name, open, panel, onClick }: { name: string; open: boolean; panel: string; onClick: () => void }) {
  return <button type="button" className="annual-dues-row-toggle" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onClick}>
    {open ? <ChevronDown aria-hidden="true" size={16}/> : <ChevronRight aria-hidden="true" size={16}/>}
    {name}
  </button>;
}

function NestedDuesGrid({ id, name, parentView, mode, config, params, workspaceId }: {
  id: string; name: string; parentView: "region" | "club"; mode: "all" | "unpaid"; config: Settings; params: URLSearchParams; workspaceId?: string;
}) {
  const [page, setPage] = useState(1);
  const view = parentView === "region" && mode === "all" ? "club" : "member";
  const query = new URLSearchParams(params);
  query.delete("search");
  query.set(parentView === "region" ? "regionId" : "clubId", id);
  query.set("view", view);
  query.set("page", String(page));
  if (mode === "unpaid") query.set("status", "unpaid");
  const report = useQuery<Report>({
    queryKey: ["annual-dues-report", workspaceId, query.toString()],
    queryFn: () => api(base + "/members?" + query),
    placeholderData: keepPreviousData,
  });
  return <section aria-label={name + " details"} className="annual-dues-nested">
    <h3>{mode === "unpaid" ? "Unpaid members" : view === "club" ? "Clubs" : "Members"} · {name}</h3>
    <ErrorBox error={report.error}/>
    {report.isPending && <Skeleton/>}
    {report.data && <DuesGrid key={report.data.cycleYear} report={report.data} view={view} config={config} params={query} page={page} onPage={setPage}
      loading={report.isPlaceholderData}/>}
  </section>;
}

function QuickAmounts({ settings, editing, onEdit }: { settings: Settings; editing: boolean; onEdit: () => void }) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (amounts: Settings["quickAmounts"]) => api(base + "/quick-amounts", "PUT", amounts),
    onSuccess: () => client.invalidateQueries({ queryKey: ["annual-dues-settings"] }),
  });
  if (!settings.quickAmounts) return null;
  const { first, second } = settings.quickAmounts;
  return <section className="dues-quick">
    <div className="dues-quick-strip">
      <Settings2 size={19}/><h2>Quick payment amounts</h2>
      <strong className="dues-amount-first">{shortMoney(first)}</strong>
      <strong className="dues-amount-second">{shortMoney(second)}</strong>
      <span className="dues-managed"><Users size={16}/> Managed by Platform Admin &amp; NP</span>
      {settings.canConfigureQuickAmounts && <button className="dues-edit" aria-expanded={editing} onClick={onEdit}><Pencil size={15}/> {editing ? "Done" : "Edit"}</button>}
    </div>
    <ErrorBox error={save.error} />
    {editing && <form key={first + ":" + second} className="sf-actions" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      save.mutate({ first: Number(form.get("first")), second: Number(form.get("second")) });
    }}>
      <label>First shortcut (₹)<input name="first" type="number" min="0.01" max="10000000" step="0.01" required defaultValue={first} /></label>
      <label>Second shortcut (₹)<input name="second" type="number" min="0.01" max="10000000" step="0.01" required defaultValue={second} /></label>
      <button disabled={save.isPending}>Save shortcut amounts</button>
    </form>}
  </section>;
}

function DuesSettings({ settings }: { settings: Settings }) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (values: Record<string, number>) => api(base + "/settings", "PUT", values),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["annual-dues-settings"] }),
        client.invalidateQueries({ queryKey: ["annual-dues-report"] }),
        client.invalidateQueries({ queryKey: ["members"] }),
        client.invalidateQueries({ queryKey: ["member-profile"] }),
        client.invalidateQueries({ queryKey: ["my-membership"] }),
      ]);
    },
  });

  return <section className="sf-results panel">
    <h2>Dues settings</h2>
    <p>Current membership year ends {printDate(settings.expiryDate)}. The second-half fee applies from {printDate(settings.secondHalfStarts)}.</p>
    <ErrorBox error={save.error} />
    <form className="form-stack" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      save.mutate({
        expiryMonth: Number(form.get("expiryMonth")), expiryDay: Number(form.get("expiryDay")),
        firstHalfFee: Number(form.get("firstHalfFee")), secondHalfFee: Number(form.get("secondHalfFee")),
        version: settings.version,
      });
    }}>
      <div className="sf-extra-fields">
        <label>Expiry month<select name="expiryMonth" defaultValue={settings.expiryMonth} disabled={!settings.canConfigure}>
          {Array.from({ length: 12 }, (_, i) => <option value={i + 1} key={i}>{new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, i, 1)))}</option>)}
        </select></label>
        <label>Expiry day<input name="expiryDay" type="number" min={1} max={31} required defaultValue={settings.expiryDay} disabled={!settings.canConfigure} /></label>
        <label>First six months (₹)<input name="firstHalfFee" type="number" min={0} step="0.01" required defaultValue={settings.firstHalfFee} disabled={!settings.canConfigure} /></label>
        <label>Last six months (₹)<input name="secondHalfFee" type="number" min={0} step="0.01" required defaultValue={settings.secondHalfFee} disabled={!settings.canConfigure} /></label>
      </div>
      {settings.canConfigure && <button disabled={save.isPending}>Save settings</button>}
    </form>
  </section>;
}
