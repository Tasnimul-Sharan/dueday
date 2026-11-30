export const categories = ["Housing", "Utilities", "Subscriptions", "Insurance", "Other"] as const;
export type Category = typeof categories[number];

export const frequencies = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
  once: "One time",
} as const;

export type BillInput = {
  name: string;
  category: Category;
  amount: string;
  frequency: keyof typeof frequencies;
  due_date: string;
  notes: string;
};

export type Bill = BillInput & {
  id: number;
  is_paid: boolean;
  last_paid_on: string | null;
  created_at: string;
};

export type Payment = {
  id: number;
  bill_id: number | null;
  name: string;
  category: Category;
  amount: string;
  due_date: string;
  paid_on: string;
};

export const categoryColors: Record<Category, string> = {
  Housing: "#1e5b47",
  Utilities: "#86b454",
  Subscriptions: "#d6ed8b",
  Insurance: "#a2bfb0",
  Other: "#e2e6dc",
};

const workspaceDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
});

export function todayInWorkspace() {
  return workspaceDate.format(new Date());
}

export function dateLabel(date: string, options: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", timeZone: "UTC", ...options,
  }).format(new Date(`${date}T00:00:00Z`));
}

export function daysUntil(date: string, today: string) {
  const day = 86400000;
  return Math.round((Date.parse(date) - Date.parse(today)) / day);
}

export function billStatus(bill: Bill, today: string) {
  if (bill.is_paid) return "Paid";
  const days = daysUntil(bill.due_date, today);
  if (days < 0) return "Overdue";
  if (days === 0) return "Due today";
  if (days <= 7) return "Due soon";
  return "Upcoming";
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(amount: number | string) {
  return usd.format(Number(amount));
}

export function totalAmount(items: { amount: string }[]) {
  return items.reduce((total, item) => total + Math.round(Number(item.amount) * 100), 0) / 100;
}

export class ApiError extends Error {
  constructor(message: string, readonly fields: Record<string, string> = {}, readonly status = 0) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...init,
    cache: "no-store",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (response.status === 204) return undefined as T;

  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new ApiError(data?.error || "Couldn’t reach Django. Check that the backend is running.",
      data?.fields, response.status);
  }
  return data as T;
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}
