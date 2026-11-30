"use client";

import {
  CalendarCheck, CalendarDays, ChevronDown, CircleAlert, Database, History,
  LayoutGrid, ListChecks, Plus, Search, X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  api, ApiError, type Bill, type BillInput, type Category, type Payment, categories,
  dateLabel, daysUntil, todayInWorkspace,
} from "./bills";
import { BillDialog, type DialogState } from "./bill-dialog";
import {
  BillTable, EmptyState, PaymentTable, type Period, periodLabels, Spending, SummaryCards,
} from "./dashboard-parts";

const views = {
  overview: { label: "Overview", icon: LayoutGrid },
  bills: { label: "All bills", icon: ListChecks },
  payments: { label: "Payment history", icon: History },
};
type View = keyof typeof views;

const statuses = ["All", "Upcoming", "Overdue", "Paid"] as const;
type Status = typeof statuses[number];

function currentView(): View {
  const hash = window.location.hash.slice(1);
  return hash === "bills" || hash === "payments" ? hash : "overview";
}

export default function Dashboard() {
  const [view, setView] = useState<View>("overview");
  const [today, setToday] = useState("");
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [status, setStatus] = useState<Status>("All");
  const [period, setPeriod] = useState<Period>("all");
  const [dialog, setDialog] = useState<DialogState>();
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [billData, paymentData] = await Promise.all([
        api<{ bills: Bill[] }>("bills/", { signal }),
        api<{ payments: Payment[] }>("payments/", { signal }),
      ]);
      if (signal?.aborted) return;
      setBills(billData.bills);
      setPayments(paymentData.payments);
      setLoadError("");
    } catch (error) {
      if (!signal?.aborted) {
        setLoadError(error instanceof ApiError ? error.message : "Couldn’t connect to the dashboard API.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const syncView = () => setView(currentView());
    const setDate = () => setToday(todayInWorkspace());
    syncView();
    setDate();
    window.addEventListener("hashchange", syncView);
    window.addEventListener("popstate", syncView);
    const ticker = window.setInterval(setDate, 30000);
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => {
      controller.abort();
      window.removeEventListener("hashchange", syncView);
      window.removeEventListener("popstate", syncView);
      window.clearInterval(ticker);
    };
  }, [refresh]);

  useEffect(() => {
    if (!notice) return;
    const close = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(close);
  }, [notice]);

  function clearFilters() {
    setQuery("");
    setCategory("all");
    setStatus("All");
    setPeriod("all");
  }

  function showBills(selected: Period) {
    clearFilters();
    setPeriod(selected);
    setView("bills");
    if (currentView() !== "bills") window.history.pushState(null, "", "#bills");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function addBill() {
    setDialog({ mode: "new" });
  }

  async function saveBill(input: BillInput, existing?: Bill) {
    const { bill } = await api<{ bill: Bill }>(existing ? `bills/${existing.id}/` : "bills/", {
      method: existing ? "PATCH" : "POST",
      body: JSON.stringify(input),
    });
    setBills((previous) => existing ? previous.map((item) => item.id === bill.id ? bill : item) : [...previous, bill]);
    setNotice(existing ? "Bill updated." : "Bill added to your schedule.");
  }

  async function payBill(bill: Bill, paidOn: string) {
    try {
      const { bill: updated } = await api<{ bill: Bill }>(`bills/${bill.id}/paid/`, {
        method: "POST",
        body: JSON.stringify({ paid_on: paidOn, expected_due_date: bill.due_date }),
      });
      setBills((previous) => previous.map((item) => item.id === updated.id ? updated : item));
      setNotice("Payment recorded.");
      const result = await api<{ payments: Payment[] }>("payments/").catch(() => null);
      if (result) setPayments(result.payments);
      else void refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await refresh();
        throw new ApiError("This bill changed. Close this dialog and open the bill again.");
      }
      throw error;
    }
  }

  async function deleteBill(bill: Bill) {
    await api(`bills/${bill.id}/`, { method: "DELETE" });
    setBills((previous) => previous.filter((item) => item.id !== bill.id));
    setPayments((previous) => previous.map((payment) => payment.bill_id === bill.id ? { ...payment, bill_id: null } : payment));
    setNotice("Bill deleted.");
  }

  const active = bills.filter((bill) => !bill.is_paid);
  const inDays = (limit: number) => active.filter((bill) => {
    const days = daysUntil(bill.due_date, today);
    return days >= 0 && days <= limit;
  });
  const month = inDays(30);
  const week = inDays(7);
  const overdue = active.filter((bill) => bill.due_date < today);
  const periodBills = { all: bills, month, week, overdue, active };
  const normalizedSearch = query.trim().toLowerCase();
  const filteredBills = periodBills[period].filter((bill) => {
    if (category !== "all" && bill.category !== category) return false;
    if (normalizedSearch && !`${bill.name} ${bill.category} ${bill.notes}`.toLowerCase().includes(normalizedSearch)) return false;
    if (status === "Paid") return bill.is_paid;
    if (status === "Upcoming") return !bill.is_paid && bill.due_date >= today;
    if (status === "Overdue") return !bill.is_paid && bill.due_date < today;
    return true;
  }).sort((a, b) => Number(a.is_paid) - Number(b.is_paid)
    || a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));

  const filtersActive = normalizedSearch || category !== "all" || status !== "All" || period !== "all";
  const ViewIcon = views[view].icon;

  return <div className="app-shell">
    <a href="#main-content" className="skip-link" onClick={(event) => {
      event.preventDefault();
      document.getElementById("main-content")?.focus();
    }}>Skip to content</a>
    <aside className="sidebar">
      <a className="brand" href="#overview" onClick={clearFilters}>
        <span className="brand-mark"><CalendarCheck size={24} strokeWidth={2.15} aria-hidden /></span>
        <span><strong>DueDay</strong><small>Bills & renewals</small></span>
      </a>
      <div className="sidebar-nav">
        <p className="nav-caption">WORKSPACE</p>
        <nav aria-label="Workspace">
          {(Object.keys(views) as View[]).map((key) => {
            const { label, icon: Icon } = views[key];
            return <a key={key} href={`#${key}`} aria-current={view === key ? "page" : undefined}
              className={`nav-link ${view === key ? "nav-active" : ""}`}
              onClick={() => { clearFilters(); setView(key); window.scrollTo(0, 0); }}>
              <Icon size={19} strokeWidth={1.85} aria-hidden /><span>{label}</span>
            </a>;
          })}
        </nav>
      </div>
      <div className="sidebar-footer">
        <span className="workspace-mark"><Database size={17} strokeWidth={1.85} aria-hidden /></span>
        <div><strong>Personal workspace</strong><small>Local storage</small></div>
      </div>
    </aside>

    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumb"><ViewIcon size={17} strokeWidth={1.9} aria-hidden />
          <span className="crumb-parent">Workspace</span><span className="crumb-divider">/</span><strong>{views[view].label}</strong>
        </div>
        <div className="top-date"><CalendarDays size={16} strokeWidth={1.8} aria-hidden />
          {today && <time dateTime={today}>{dateLabel(today, { weekday: "short" })}</time>}
        </div>
      </header>
      <main className="main-content" id="main-content" tabIndex={-1}>
        <div className="page-heading">
          <div>
            <h1>{views[view].label}</h1>
            <p>{{
              overview: "Keep tabs on what’s due and what you’ve paid.",
              bills: "Manage due dates, recurring charges, and renewals.",
              payments: "See the bills you’ve paid and when you paid them.",
            }[view]}</p>
          </div>
          <button className="button button-primary add-button" type="button" onClick={addBill}>
            <Plus size={19} strokeWidth={2.1} aria-hidden /> Add bill
          </button>
        </div>

        {loadError && <div className="load-error" role="alert"><CircleAlert size={19} aria-hidden />
          <span>{loadError}</span>
          <button className="button button-secondary" type="button" onClick={() => { setLoading(true); void refresh(); }}>Retry</button>
        </div>}

        {view === "overview" && <>
          <section className="hero" aria-labelledby="hero-title">
            <div className="hero-art" aria-hidden="true" />
            <div className="hero-content">
              <p className="hero-kicker"><CalendarDays size={15} strokeWidth={1.9} aria-hidden /> YOUR BILL SCHEDULE</p>
              <h2 id="hero-title">Stay ahead of<br />your bills.</h2>
              <p className="hero-summary">{loading || loadError
                ? "See what’s coming up this week."
                : week.length === 0 ? "You have no bills due in the next 7 days."
                  : `You have ${week.length} ${week.length === 1 ? "bill" : "bills"} due in the next 7 days.`}</p>
              <button className="button button-lime" type="button" onClick={() => showBills("week")}>View schedule</button>
            </div>
          </section>
          <SummaryCards month={month} week={week} overdue={overdue} active={active}
            pending={loading || !!loadError} onSelect={showBills} />
        </>}

        {view === "payments" ? <section className="surface payment-panel">
          <div className="panel-heading">
            <div><h2>Recorded payments</h2><p>{payments.length} {payments.length === 1 ? "payment" : "payments"}</p></div>
          </div>
          {loading ? <p className="table-loading" role="status">Loading payments…</p>
            : payments.length ? <PaymentTable payments={payments} />
              : !loadError && <EmptyState heading="No payments recorded" detail="Payments you record will appear here." />}
        </section> : <div className={view === "overview" ? "dashboard-grid" : undefined}>
          <section className="surface bills-panel">
            <div className="panel-heading">
              <div><h2>{view === "overview" ? "Bill schedule" : "Your bills"}</h2>
                <p>{loading ? "Loading your schedule…" : `${filteredBills.length} ${filteredBills.length === 1 ? "bill" : "bills"}`}</p>
              </div>
              <label className="search-field">
                <Search size={16} strokeWidth={1.9} aria-hidden />
                <input type="search" aria-label="Search bills" placeholder="Search bills" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            </div>
            <div className="table-controls">
              <div className="segmented" role="group" aria-label="Bill status">
                {statuses.map((item) => <button key={item} type="button" aria-pressed={status === item}
                  className={status === item ? "segment-active" : undefined} onClick={() => setStatus(item)}>
                  {item}
                </button>)}
              </div>
              <div className="filters">
                {view === "bills" && <label className="filter-select">
                  <span className="sr-only">Due date</span>
                  <select value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
                    {Object.entries(periodLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select><ChevronDown size={14} aria-hidden />
                </label>}
                <label className="filter-select">
                  <span className="sr-only">Bill category</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value as Category | "all")}>
                    <option value="all">All categories</option>
                    {categories.map((item) => <option key={item}>{item}</option>)}
                  </select><ChevronDown size={14} aria-hidden />
                </label>
              </div>
            </div>
            {loading ? <p className="table-loading" role="status">Loading bills…</p>
              : filteredBills.length ? <BillTable bills={filteredBills} today={today} onOpen={(bill) => setDialog({ mode: "details", bill })} />
                : !loadError && (filtersActive
                  ? <EmptyState heading="No matching bills" detail="Try a different search or filter." action={{ label: "Clear filters", onClick: clearFilters }} />
                  : <EmptyState heading="Your schedule is empty" detail="Add a bill to start tracking its due date." action={{ label: "Add bill", onClick: addBill }} />)}
          </section>
          {view === "overview" && <Spending bills={month} pending={loading || !!loadError} />}
        </div>}
      </main>
    </div>

    {dialog && <BillDialog key={dialog.mode} state={dialog} onClose={() => setDialog(undefined)}
      onChange={setDialog} onSave={saveBill} onPay={payBill} onDelete={deleteBill} />}
    {notice && <div className="toast" role="status"><CalendarCheck size={19} aria-hidden /> {notice}
      <button type="button" className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={16} aria-hidden /></button>
    </div>}
  </div>;
}
