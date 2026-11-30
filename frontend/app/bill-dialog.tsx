import { CalendarDays, Check, Pencil, ReceiptText, Trash2, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  ApiError, type Bill, type BillInput, categories, dateLabel, errorMessage,
  frequencies, money, todayInWorkspace,
} from "./bills";
import { CategoryIcon } from "./dashboard-parts";

export type DialogState =
  | { mode: "new" }
  | { mode: "details" | "edit" | "pay" | "delete"; bill: Bill };

type Props = {
  state: DialogState;
  onClose: () => void;
  onChange: (state: DialogState) => void;
  onSave: (input: BillInput, bill?: Bill) => Promise<void>;
  onPay: (bill: Bill, paidOn: string) => Promise<void>;
  onDelete: (bill: Bill) => Promise<void>;
};

const titles = {
  new: "Add a bill", details: "Bill details", edit: "Edit bill",
  pay: "Record a payment", delete: "Delete this bill?",
};

export function BillDialog({ state, onClose, onChange, onSave, onPay, onDelete }: Props) {
  const element = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  useEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-initial-focus]")?.focus({ preventScroll: true });
    return () => dialog?.close();
  }, []);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError("");
    setFields({});
    try {
      await action();
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
      if (failure instanceof ApiError) setFields(failure.fields);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const bill = state.mode === "new" ? undefined : state.bill;
  const today = todayInWorkspace();
  const field = (name: string, label: string, input: ReactNode) => (
    <label className="form-field">
      <span>{label}</span>{input}{fields[name] && <small className="field-error">{fields[name]}</small>}
    </label>
  );
  const errorNotice = error && <div className="form-error" role="alert">{error}</div>;

  function submitBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input: BillInput = {
      name: String(data.get("name")).trim(),
      category: data.get("category") as BillInput["category"],
      amount: String(data.get("amount")),
      frequency: data.get("frequency") as BillInput["frequency"],
      due_date: String(data.get("due_date")),
      notes: String(data.get("notes")).trim(),
    };
    void run(() => onSave(input, bill));
  }

  function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (bill) void run(() => onPay(bill, String(data.get("paid_on"))));
  }

  return <dialog ref={element} className="bill-dialog" aria-labelledby="dialog-title" onCancel={(event) => {
    event.preventDefault();
    if (!saving) onClose();
  }}>
    <div className="dialog-header">
      <h2 id="dialog-title">{titles[state.mode]}</h2>
      <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose} disabled={saving}>
        <X size={21} aria-hidden />
      </button>
    </div>

    {(state.mode === "new" || state.mode === "edit") && <form onSubmit={submitBill}>
      <div className="dialog-body form-grid">
        {errorNotice}
        <div className="full-field">{field("name", "Bill name",
          <input data-initial-focus name="name" required maxLength={80} placeholder="e.g. Electricity" defaultValue={bill?.name} />)}</div>
        {field("amount", "Amount (USD)",
          <input name="amount" required type="number" min="0.01" max="9999999.99" step="0.01"
            inputMode="decimal" placeholder="0.00" defaultValue={bill?.amount} />)}
        {field("category", "Category", <select name="category" defaultValue={bill?.category || "Other"}>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </select>)}
        {field("due_date", "Due date",
          <input name="due_date" required type="date" defaultValue={bill?.due_date || today} />)}
        {field("frequency", "Frequency", <select name="frequency" defaultValue={bill?.frequency || "monthly"}>
          {Object.entries(frequencies).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>)}
        <div className="full-field">{field("notes", "Notes (optional)",
          <textarea name="notes" maxLength={1000} rows={3} placeholder="Account or renewal details" defaultValue={bill?.notes} />)}</div>
      </div>
      <div className="dialog-footer">
        <button className="button button-secondary" type="button" onClick={onClose} disabled={saving}>Cancel</button>
        <button className="button button-primary" type="submit" disabled={saving}>
          {saving ? "Saving…" : state.mode === "new" ? "Add bill" : "Save changes"}
        </button>
      </div>
    </form>}

    {state.mode === "details" && bill && <>
      <div className="dialog-body">
        <div className="detail-title"><CategoryIcon category={bill.category} /><div><h3>{bill.name}</h3>
          <p>{bill.category} · {frequencies[bill.frequency]}</p></div></div>
        <dl className="detail-grid">
          <div><dt><ReceiptText size={15} aria-hidden /> Amount</dt><dd>{money(bill.amount)}</dd></div>
          <div><dt><CalendarDays size={15} aria-hidden /> Due date</dt><dd>{dateLabel(bill.due_date, { year: "numeric" })}</dd></div>
          {bill.last_paid_on && <div><dt><Check size={15} aria-hidden /> Last paid</dt><dd>{dateLabel(bill.last_paid_on, { year: "numeric" })}</dd></div>}
        </dl>
        {bill.notes && <p className="detail-notes">{bill.notes}</p>}
      </div>
      <div className="dialog-footer dialog-actions">
        <button type="button" className="button button-text-danger" onClick={() => onChange({ mode: "delete", bill })}>
          <Trash2 size={16} aria-hidden /> Delete
        </button>
        <button type="button" className="button button-secondary" onClick={() => onChange({ mode: "edit", bill })}>
          <Pencil size={15} aria-hidden /> Edit
        </button>
        {!bill.is_paid && <button type="button" className="button button-primary" onClick={() => onChange({ mode: "pay", bill })}>
          <Check size={17} aria-hidden /> Mark paid
        </button>}
      </div>
    </>}

    {state.mode === "pay" && bill && <form onSubmit={submitPayment}>
      <div className="dialog-body form-grid">
        {errorNotice}
        <p className="dialog-description full-field">
          Record {money(bill.amount)} for <strong>{bill.name}</strong>.
          {bill.frequency !== "once" && " Its due date will move to the next billing cycle."}
        </p>
        <div className="full-field">{field("paid_on", "Payment date",
          <input data-initial-focus name="paid_on" required type="date" max={today} defaultValue={today} />)}</div>
      </div>
      <div className="dialog-footer">
        <button className="button button-secondary" type="button" disabled={saving} onClick={() => onChange({ mode: "details", bill })}>Back</button>
        <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Recording…" : "Record payment"}</button>
      </div>
    </form>}

    {state.mode === "delete" && bill && <>
      <div className="dialog-body">
        {errorNotice}
        <p className="dialog-description">Remove <strong>{bill.name}</strong> from your schedule? Any payments recorded for this bill will stay in your history.</p>
      </div>
      <div className="dialog-footer">
        <button type="button" className="button button-secondary" disabled={saving} onClick={() => onChange({ mode: "details", bill })}>Keep bill</button>
        <button type="button" className="button button-danger" disabled={saving} onClick={() => void run(() => onDelete(bill))}>
          {saving ? "Deleting…" : "Delete bill"}
        </button>
      </div>
    </>}
  </dialog>;
}
