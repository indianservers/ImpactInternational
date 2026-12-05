import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspace } from "../App";
import { useAction } from "../GovernanceUI";

export const communicationRoot = "/app/communications";

export function useCommunicationSession<T>(name: string, initial: T, persist = false) {
  const { me, w } = useWorkspace();
  const key = `impact:cc:${me?.id}:${w?.id}:${name}`;
  const [stored, setStored] = useState<{ key: string; value: T }>();
  const storage = persist ? () => localStorage : () => sessionStorage;
  function load(): T {
    try {
      const raw = storage().getItem(key);
      return raw ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  }
  const value = stored?.key === key ? stored.value : load();
  function save(next: T) {
    setStored({ key, value: next });
    try {
      if (next == null) storage().removeItem(key);
      else storage().setItem(key, JSON.stringify(next));
    } catch {
      // The current view remains usable when browser storage is disabled.
    }
  }
  return [value, save] as const;
}

export function deliveryLabel(status: string) {
  const labels: Record<string, string> = {
    Pending: "Queued", Accepted: "Accepted by provider", Dispatching: "Sending",
    Uncertain: "Delivery unknown", DeadLetter: "Failed", Suppressed: "Suppressed",
  };
  return labels[status] || status;
}

export function deliveryHelp(status: string) {
  if (status === "Uncertain") return "Check the provider’s logs before attempting another send.";
  if (status === "Suppressed") return "Review the recipient’s opt-in and contact preferences.";
  if (status === "Failed" || status === "DeadLetter") return "Check the sender configuration and recipient details before retrying.";
  if (status === "Accepted") return "Waiting for a delivery receipt if the provider supports one.";
  return "";
}

export function TemplateSetup({ accountId, showSettingsLink = true }: { accountId?: string; showSettingsLink?: boolean }) {
  const { w } = useWorkspace();
  const action = useAction();
  const [result, setResult] = useCommunicationSession<{ at: string; count?: number; approved?: number; unsupported?: number; error?: string } | null>(
    `template-sync:${accountId}`, null, true,
  );
  const canConfigure = w?.permissions.includes("communications.configure");
  return <div className="comm-setup">
    {canConfigure ? <>
      {showSettingsLink && <Link to={communicationRoot + "/Settings?tab=Providers"}>Open provider settings</Link>}
      {accountId && <button type="button" className="secondary" disabled={action.busy} onClick={async () => {
        try {
          const response = await action.run(`/communications/accounts/${accountId}/sync-templates`);
          setResult({ at: new Date().toISOString(), count: response.synchronized, approved: response.approved, unsupported: response.unsupported });
        } catch (error) {
          setResult({ at: new Date().toISOString(), error: error instanceof Error ? error.message : "Sync failed" });
        }
      }}>{action.busy ? "Syncing…" : "Sync WhatsApp templates"}</button>}
    </> : <p>Ask a Platform Admin to verify the sender or sync approved templates.</p>}
    {result && <small role="status">{new Date(result.at).toLocaleString()} · {result.error || `${result.count} templates synced${result.approved === undefined ? "" : ` · ${result.approved} approved and compatible`}${result.unsupported ? ` · ${result.unsupported} unsupported` : ""}`}</small>}
  </div>;
}

export function TemplateSearch({ choices, value, onChange, required = false }: {
  choices: { id: string; name: string; language?: string; body: string }[];
  value: string;
  onChange: (id: string) => void;
  required?: boolean;
}) {
  const [search, setSearch] = useState("");
  const selected = choices.find(template => template.id === value);
  const matches = choices.filter(template => template.id === value ||
    `${template.name} ${template.language || ""} ${template.body}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    {choices.length > 0 && <label>Search templates<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>}
    <label>Message template<select aria-label="Message template" value={value} required={required} onChange={e => onChange(e.target.value)}>
      <option value="">{required ? "Choose an approved template" : "Custom content"}</option>
      {matches.map(template => <option value={template.id} key={template.id}>{template.name}{template.language && ` · ${template.language}`}</option>)}
    </select></label>
    {search && !matches.length && <small>No templates match this search.</small>}
    {selected && <div className="comm-message-preview"><strong>{selected.name}</strong><p>{selected.body}</p></div>}
  </>;
}

export function useDraftAutosave(
  save: (draft: any) => void, form: any, rules: any, step: number, enabled: boolean,
) {
  useEffect(() => {
    if (enabled) save({ form, rules, step });
  }, [form, rules, step, enabled]);
}
