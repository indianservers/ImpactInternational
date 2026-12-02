import { useState } from "react";
import { api } from "../api";
import { ErrorBox } from "../App";
import { ModalForm, useGov } from "../GovernanceUI";
import { deliveryHelp, TemplateSearch, TemplateSetup } from "./CommunicationUX";

export function DirectForm({ close, queued, switchRecipient, account = "", selectedTemplate = "", test = false }: {
  close: () => void;
  queued: (result: { id: string; deliveryStatus: string }) => void;
  switchRecipient?: () => void;
  account?: string;
  selectedTemplate?: string;
  test?: boolean;
}) {
  const accounts = useGov("/communications/accounts");
  const organizations = useGov("/communications/organizations");
  const templates = useGov("/communications/templates");
  const [accountId, setAccount] = useState(account);
  const [templateId, setTemplate] = useState(selectedTemplate);
  const [number, setNumber] = useState("");
  const [sampleName, setSampleName] = useState("");
  const [consent, setConsent] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState<unknown>();
  const senders = (accounts.data ?? []).filter((item: any) => item.channel === "WhatsApp" && item.provider === "Meta" && item.verified && item.enabled);
  const sender = senders.find((item: any) => item.id === accountId);
  const choices = (templates.data ?? []).filter((item: any) => item.accountId === accountId && item.channel === "WhatsApp"
    && item.active && item.providerStatus === "APPROVED" && (test ? !item.body.replaceAll("{{member_name}}", "").includes("{{") : !item.body.includes("{{")));
  const template = choices.find((item: any) => item.id === templateId);
  const needsSample = test && template?.body.includes("{{member_name}}");
  const preview = needsSample ? template.body.replaceAll("{{member_name}}", sampleName.trim() || "Sample recipient") : template?.body;
  const phone = number.trim().replace(/[ ()-]/g, "");
  const ready = !!sender && !!template && consent && (!needsSample || !!sampleName.trim()) && /^\+[1-9][0-9]{6,14}$/.test(phone);
  return <ModalForm title={test ? "Review a WhatsApp test" : "Send a message"} onClose={() => { if (!busy) close(); }} busy={busy}
    action={review ? "Queue one WhatsApp message" : "Review recipient"}
    feedback={<><ErrorBox error={error || accounts.error || templates.error || organizations.error} />{error != null && <p>Check the international number, opt-in, sender, and approved template. For an existing member, use the member workflow.</p>}</>}
    onSubmit={async (event: React.FormEvent) => {
      event.preventDefault();
      if (busy) return;
      if (!ready) {
        setError(new Error("Choose a verified sender and approved template, enter an international number beginning with +, and confirm opt-in."));
        return;
      }
      setError(null);
      if (!review) { setReview(true); return; }
      setBusy(true);
      try {
        queued(await api("/communications/whatsapp/direct", "POST", { accountId, templateId, number: phone, consent, requestId, sampleName: needsSample ? sampleName.trim() : "" }));
      } catch (failure) {
        setError(failure);
      } finally {
        setBusy(false);
      }
    }}>
    {review ? <div className="comm-review">
      <strong>One recipient · {phone}</strong>
      <span>From {sender?.name} · {sender?.sender}</span>
      <div className="comm-message-preview"><strong>{template?.name}</strong><p>{preview}</p></div>
      <button type="button" className="secondary" disabled={busy} onClick={() => setReview(false)}>{test ? "Edit test details" : "Edit recipient or template"}</button>
    </div> : <>
      {switchRecipient && <label>Recipient type<select aria-label="Recipient type" value="external" onChange={switchRecipient}><option value="member">Portal member</option><option value="external">Non-member WhatsApp number</option></select></label>}
      <label>Verified sender<select aria-label="Verified sender" required disabled={test} value={accountId} onChange={event => {
        setAccount(event.target.value); setTemplate(""); setRequestId(crypto.randomUUID());
      }}><option value="">Choose a sender</option>{senders.map((item: any) => <option key={item.id} value={item.id}>{organizations.data?.find((org: any) => org.id === item.orgId)?.name || item.name} · {item.name} · {item.sender}</option>)}</select></label>
      {!accounts.isPending && !senders.length && <TemplateSetup />}
      <label>Recipient number<input required type="tel" value={number} placeholder="+91…" onChange={event => {
        setNumber(event.target.value); setConsent(false); setRequestId(crypto.randomUUID());
      }} /></label>
      {test && <small>Use an opted-in non-member number. {deliveryHelp("Accepted")}</small>}
      {test ? <>
        {needsSample && <label>Sample member name<input required maxLength={120} value={sampleName} onChange={event => {
          setSampleName(event.target.value); setRequestId(crypto.randomUUID());
        }}/></label>}
        {template && <div className="comm-message-preview"><strong>{template.name}</strong><p>{preview}</p></div>}
      </> : <TemplateSearch choices={choices} required value={templateId} onChange={id => { setTemplate(id); setRequestId(crypto.randomUUID()); }} />}
      {accountId && !templates.isPending && !choices.length && <><p>{test ? "The selected template is unavailable." : "Choose a sender with an approved text template without placeholders."}</p><TemplateSetup accountId={accountId} /></>}
      <label className="check-row"><input type="checkbox" required checked={consent} onChange={event => setConsent(event.target.checked)} />The recipient opted in to WhatsApp messages from us.</label>
    </>}
  </ModalForm>;
}
