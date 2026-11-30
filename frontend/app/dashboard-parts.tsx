import {
  Archive, CalendarDays, CalendarRange, Clock3, CreditCard, Ellipsis,
  House, Layers3, ReceiptText, ShieldCheck, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  type Bill, type Category, type Payment, billStatus, categories, categoryColors,
  dateLabel, frequencies, money, totalAmount,
} from "./bills";

const categoryIcons: Record<Category, LucideIcon> = {
  Housing: House,
  Utilities: Zap,
  Subscriptions: CreditCard,
  Insurance: ShieldCheck,
  Other: Archive,
};

export function CategoryIcon({ category }: { category: Category }) {
  const Icon = categoryIcons[category];
  return <span className={`category-icon category-${category.toLowerCase()}`}>
    <Icon size={17} strokeWidth={1.9} aria-hidden />
  </span>;
}

export type Period = "all" | "month" | "week" | "overdue" | "active";

export const periodLabels: Record<Period, string> = {
  all: "All dates", month: "Next 30 days", week: "Next 7 days", overdue: "Overdue", active: "Active bills",
};

export function SummaryCards({
  month, week, overdue, active, pending, onSelect,
}: {
  month: Bill[]; week: Bill[]; overdue: Bill[]; active: Bill[]; pending: boolean;
  onSelect: (period: Period) => void;
}) {
  const cards = [
    { period: "month", color: "green", icon: CalendarRange, value: money(totalAmount(month)),
      label: `${month.length} scheduled ${month.length === 1 ? "bill" : "bills"}` },
    { period: "week", color: "lime", icon: CalendarDays, value: money(totalAmount(week)),
      label: `${week.length} ${week.length === 1 ? "bill" : "bills"} coming up` },
    { period: "overdue", color: "orange", icon: Clock3, value: money(totalAmount(overdue)),
      label: overdue.length ? `${overdue.length} ${overdue.length === 1 ? "bill needs" : "bills need"} attention` : "All caught up" },
    { period: "active", color: "blue", icon: Layers3, value: String(active.length),
      label: `${active.filter((bill) => bill.frequency !== "once").length} recurring` },
  ] as const;
  return <section className="summary-grid" aria-label="Bill summary">
    {cards.map(({ period, icon: Icon, color, value, label }) => <button
      className="summary-card" key={period} type="button" onClick={() => onSelect(period)}
    >
      <span className={`stat-icon stat-${color}`}><Icon size={18} strokeWidth={1.9} aria-hidden /></span>
      <span className="stat-name">{periodLabels[period]}</span>
      <strong className="stat-value">{pending ? "—" : value}</strong>
      <span className="stat-footnote">{pending ? "\u00a0" : label}</span>
    </button>)}
  </section>;
}

export function Spending({ bills, pending }: { bills: Bill[]; pending: boolean }) {
  const total = totalAmount(bills);
  const groups = categories.map((category) => ({
    category,
    amount: totalAmount(bills.filter((bill) => bill.category === category)),
  })).filter((group) => group.amount > 0);

  let cursor = 0;
  const segments = groups.map(({ category, amount }) => {
    const start = cursor;
    cursor += amount / total * 100;
    return `${categoryColors[category]} ${start}% ${cursor}%`;
  });
  const background = segments.length ? `conic-gradient(${segments.join(", ")})` : "#e9eee6";

  return <aside className="surface spending" aria-label="Spending by category">
    <div className="spending-heading flex items-start justify-between gap-2">
      <div>
        <h2>Spending by category</h2>
        <p>Scheduled in the next 30 days</p>
      </div>
      <span className="chart-icon"><ReceiptText size={17} strokeWidth={1.8} aria-hidden /></span>
    </div>
    <div className="donut" style={{ background }}>
      <div className="donut-center">
        <span>Total due</span>
        <strong>{pending ? "—" : money(total)}</strong>
      </div>
    </div>
    {groups.length ? <ul className="chart-list">
      {groups.map(({ category, amount }) => <li key={category}>
        <span className="chart-dot" style={{ background: categoryColors[category] }} aria-hidden />
        <span>{category}</span><strong>{money(amount)}</strong>
      </li>)}
    </ul> : !pending && <p className="chart-empty">No bills due in this period.</p>}
  </aside>;
}

export function EmptyState({
  heading, detail, action,
}: { heading: string; detail: string; action?: { label: string; onClick: () => void } }) {
  return <div className="empty-state">
    <span className="empty-icon"><ReceiptText size={23} strokeWidth={1.7} aria-hidden /></span>
    <strong>{heading}</strong><p>{detail}</p>
    {action && <button className="button button-secondary" type="button" onClick={action.onClick}>{action.label}</button>}
  </div>;
}

export function BillTable({ bills, today, onOpen }: { bills: Bill[]; today: string; onOpen: (bill: Bill) => void }) {
  return <table className="data-table bill-table">
    <thead><tr>
      <th scope="col">Bill name</th><th scope="col" className="due-col">Due date</th>
      <th scope="col" className="amount-col">Amount</th><th scope="col" className="status-col">Status</th>
      <th scope="col"><span className="sr-only">Actions</span></th>
    </tr></thead>
    <tbody>
      {bills.map((bill) => {
        const status = billStatus(bill, today);
        return <tr key={bill.id}>
          <td>
            <div className="table-identity">
              <CategoryIcon category={bill.category} />
              <div className="identity-text">
                <button type="button" className="bill-name" onClick={() => onOpen(bill)}>{bill.name}</button>
                <span>{bill.category} · {frequencies[bill.frequency]}</span>
              </div>
            </div>
          </td>
          <td className="due-col"><span className="table-date">{dateLabel(bill.due_date, { year: "numeric" })}</span></td>
          <td className="amount-col"><strong>{money(bill.amount)}</strong></td>
          <td className="status-col"><span className={`status status-${status.toLowerCase().replaceAll(" ", "-")}`}>{status}</span></td>
          <td className="table-action">
            <button className="icon-button" aria-label={`Options for ${bill.name}`} type="button" onClick={() => onOpen(bill)}>
              <Ellipsis size={19} aria-hidden />
            </button>
          </td>
        </tr>;
      })}
    </tbody>
  </table>;
}

export function PaymentTable({ payments }: { payments: Payment[] }) {
  return <table className="data-table payment-table">
    <thead><tr><th scope="col">Bill name</th><th scope="col" className="original-due-col">Due date</th>
      <th scope="col">Paid on</th><th scope="col" className="amount-col">Amount</th></tr></thead>
    <tbody>
      {payments.map((payment) => <tr key={payment.id}>
        <td><div className="table-identity"><CategoryIcon category={payment.category} />
          <div className="identity-text"><strong>{payment.name}</strong><span>{payment.category}</span></div></div>
        </td>
        <td className="original-due-col table-date">{dateLabel(payment.due_date, { year: "numeric" })}</td>
        <td className="table-date">{dateLabel(payment.paid_on, { year: "numeric" })}</td>
        <td className="amount-col"><strong>{money(payment.amount)}</strong></td>
      </tr>)}
    </tbody>
  </table>;
}
