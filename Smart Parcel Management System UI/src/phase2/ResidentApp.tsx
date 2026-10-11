import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api, type BoxAvailability, type CollectionSessionSummary, type DeviceState, type Parcel, type ParcelDetail, type ParcelStatus, type Resident, type WebsiteNotification } from "./api";

type Page = "dashboard" | "parcels" | "register" | "detail" | "notifications" | "profile";
type AuthMode = "login" | "register";

const statusLabels: Record<ParcelStatus, string> = {
  PENDING: "Pending",
  VERIFIED: "Verified",
  READY_FOR_COLLECTION: "Ready for Collection",
  COLLECTED: "Collected",
};

const statusStyles: Record<ParcelStatus, string> = {
  PENDING: "bg-slate-100 text-slate-700 border-slate-200",
  VERIFIED: "bg-blue-50 text-blue-700 border-blue-200",
  READY_FOR_COLLECTION: "bg-amber-50 text-amber-800 border-amber-200",
  COLLECTED: "bg-green-50 text-green-700 border-green-200",
};

function formatDate(value: string | null, includeTime = false): string {
  if (!value) return "Not provided";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not provided";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" as const } : {}),
  }).format(date);
}

function StatusBadge({ status }: { status: ParcelStatus }) {
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${statusStyles[status]}`}>{statusLabels[status]}</span>;
}

function Button({
  children,
  onClick,
  type = "button",
  variant = "primary",
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
}) {
  const styles = {
    primary: "bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300",
    secondary: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
    ghost: "text-slate-600 hover:bg-slate-100 disabled:text-slate-300",
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${styles[variant]}`}>
      {children}
    </button>
  );
}

function AuthScreen({
  onSubmit,
  busy,
  error,
}: {
  onSubmit: (mode: AuthMode, values: { fullName?: string; email: string; password: string }) => Promise<void>;
  busy: boolean;
  error: string;
}) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [formError, setFormError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    if (mode === "register" && password !== confirmation) {
      setFormError("The passwords do not match.");
      return;
    }
    await onSubmit(mode, { fullName, email, password });
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 lg:flex lg:items-center lg:justify-center">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl lg:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden bg-gradient-to-br from-blue-700 via-blue-600 to-sky-500 p-10 text-white lg:flex lg:flex-col lg:justify-between">
          <div>
            <div className="mb-10 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-2xl">📦</div>
              <div><p className="font-bold">Parcel Guardian</p><p className="text-xs text-blue-100">Resident portal</p></div>
            </div>
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-blue-100">Smart delivery, clearly tracked</p>
            <h1 className="max-w-md text-4xl font-extrabold leading-tight">Your parcels, in one secure place.</h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-blue-50">Register expected parcels and follow their recorded status from your resident account.</p>
          </div>
          <div className="rounded-2xl border border-white/20 bg-white/10 p-5 text-sm text-blue-50">
            <p className="font-semibold text-white">Resident access</p>
            <p className="mt-1">Your account only shows parcels registered to you.</p>
          </div>
        </section>

        <section className="p-6 sm:p-10 lg:p-12">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-xl">📦</div>
            <div><p className="font-bold text-slate-900">Parcel Guardian</p><p className="text-xs text-slate-500">Resident portal</p></div>
          </div>
          <p className="text-sm font-semibold text-blue-700">Welcome</p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">{mode === "login" ? "Sign in to your account" : "Create your resident account"}</h2>
          <p className="mt-2 text-sm text-slate-500">{mode === "login" ? "Enter your account details to continue." : "Use your email address to set up access."}</p>

          <form className="mt-7 space-y-4" onSubmit={submit}>
            {mode === "register" && <Field label="Full name"><input required minLength={2} maxLength={100} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} /></Field>}
            <Field label="Email address"><input required type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></Field>
            <Field label="Password"><input required type="password" minLength={8} maxLength={128} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} /></Field>
            {mode === "register" && <Field label="Confirm password"><input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className={inputClass} /></Field>}
            {(formError || error) && <InlineError>{formError || error}</InlineError>}
            <Button type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            {mode === "login" ? "New resident?" : "Already have an account?"}{" "}
            <button className="font-semibold text-blue-700 hover:text-blue-800" onClick={() => { setMode(mode === "login" ? "register" : "login"); setFormError(""); }}>
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
          <p className="mt-5 text-center text-xs text-slate-400"><a href="/courier" className="font-semibold text-blue-700 hover:text-blue-900">Open temporary Courier delivery</a></p>
        </section>
      </div>
    </div>
  );
}

const inputClass = "w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100";

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}</label>;
}

function InlineError({ children }: { children: ReactNode }) {
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{children}</div>;
}

function EmptyState({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center"><div className="mb-3 text-3xl">📭</div><h3 className="font-semibold text-slate-800">{title}</h3><p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{message}</p>{action && <div className="mt-5">{action}</div>}</div>;
}

function DeviceStatusCard({ state, lastKnownDeviceState, availability, unavailable }: {
  state: DeviceState | null;
  lastKnownDeviceState: DeviceState | null;
  availability: BoxAvailability | null;
  unavailable: boolean;
}) {
  const knownNow = state?.freshness === "CURRENT";
  const unknownLabel = "Unknown / unavailable";
  const values = [
    { label: "Connection", value: knownNow ? state.connectionStatus : unknownLabel },
    { label: "Parcel presence", value: knownNow && state.parcelPresent !== null ? state.parcelPresent ? "Present" : "Not detected" : unknownLabel },
    { label: "Door", value: knownNow ? state.doorState : unknownLabel },
    { label: "Electronic lock", value: knownNow ? state.lockState : unknownLabel },
  ];
  const freshnessLabel = unavailable || !state || state.freshness === "UNKNOWN"
    ? "Unknown / unavailable"
    : state.freshness === "STALE" ? "Stale last-known state" : "Current report";
  const lastKnownText = lastKnownDeviceState
    ? `${lastKnownDeviceState.parcelPresent === null ? "Presence unknown" : lastKnownDeviceState.parcelPresent ? "Parcel present" : "No parcel detected"}; door ${lastKnownDeviceState.doorState.toLowerCase()}; lock ${lastKnownDeviceState.lockState.toLowerCase()}.`
    : "No persisted confirmed device report is available.";
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-sm font-bold text-slate-900">Guardian Box status</p><p className="mt-1 text-xs text-slate-500">Only current confirmed reports are used for access decisions.</p></div>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">{freshnessLabel}</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {values.map((item) => <div key={item.label} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{item.label}</p><p className="mt-1 text-sm font-semibold text-slate-800">{item.value}</p></div>)}
      </div>
      <div className="mt-3 rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Delivery availability</p><p className="mt-1 text-sm font-semibold text-slate-800">{availability?.state ?? "UNKNOWN"}</p><p className="mt-1 text-xs text-slate-500">{availability?.reason ?? "The server could not confirm box availability."}</p></div>
      <p className="mt-4 text-xs leading-5 text-slate-500">
        {unavailable ? "The device state could not be read; physical state is unknown." : !state || state.freshness === "UNKNOWN" ? state?.source === "NOT_CONFIGURED" ? "Real device integration is not configured; no physical state is assumed." : "No current physical state has been confirmed." : state.freshness === "STALE" ? "This report is stale and cannot grant access." : state.source === "MOCK" ? "Current mock state only; physical device state has not been verified." : "Current logical state report received within the configured freshness window."}
      </p>
      {state?.freshness === "CURRENT" && <p className="mt-1 text-xs text-slate-400">Current report received: {formatDate(state.receivedAt, true)}</p>}
      {state?.freshness !== "CURRENT" && <div className="mt-3 rounded-xl border border-amber-100 bg-amber-50/70 p-3"><p className="text-xs font-semibold text-amber-900">Stale last-known snapshot · not used to grant access</p><p className="mt-1 text-xs text-amber-800">{lastKnownText}</p>{lastKnownDeviceState?.receivedAt && <p className="mt-1 text-xs text-amber-700">Last reported: {formatDate(lastKnownDeviceState.receivedAt, true)}</p>}</div>}
    </section>
  );
}

function ParcelTable({ parcels, onOpen }: { parcels: Parcel[]; onOpen: (parcel: Parcel) => void }) {
  if (!parcels.length) return <EmptyState title="No parcels yet" message="Register an expected parcel to see its status and history here." />;
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{["Tracking number", "Sender", "Courier", "Expected arrival", "Status", ""].map((heading) => <th key={heading} className="px-5 py-3.5 font-semibold">{heading}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {parcels.map((parcel) => <tr key={parcel.id} className="hover:bg-slate-50/80">
              <td className="px-5 py-4 font-mono text-xs font-semibold text-blue-700">{parcel.trackingNumber}</td>
              <td className="px-5 py-4 font-medium text-slate-800">{parcel.senderName}</td>
              <td className="px-5 py-4 text-slate-600">{parcel.courierService}</td>
              <td className="px-5 py-4 text-slate-600">{formatDate(parcel.expectedDeliveryAt)}</td>
              <td className="px-5 py-4"><StatusBadge status={parcel.status} /></td>
              <td className="px-5 py-4 text-right"><button onClick={() => onOpen(parcel)} className="font-semibold text-blue-700 hover:text-blue-900">View</button></td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResidentApp() {
  const [resident, setResident] = useState<Resident | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [page, setPage] = useState<Page>("dashboard");
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [notifications, setNotifications] = useState<WebsiteNotification[]>([]);
  const [deviceState, setDeviceState] = useState<DeviceState | null>(null);
  const [lastKnownDeviceState, setLastKnownDeviceState] = useState<DeviceState | null>(null);
  const [boxAvailability, setBoxAvailability] = useState<BoxAvailability | null>(null);
  const [mockControlsEnabled, setMockControlsEnabled] = useState(false);
  const [deviceUnavailable, setDeviceUnavailable] = useState(false);
  const [selectedParcel, setSelectedParcel] = useState<ParcelDetail | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const refreshData = useCallback(async () => {
    if (!resident) return;
    setLoadingData(true);
    const [parcelResult, notificationResult, deviceResult] = await Promise.allSettled([
      api.parcels(), api.notifications(), api.deviceState(),
    ]);
    if (parcelResult.status === "fulfilled") setParcels(parcelResult.value.parcels);
    else setError(parcelResult.reason instanceof Error ? parcelResult.reason.message : "Could not load parcels.");
    if (notificationResult.status === "fulfilled") setNotifications(notificationResult.value.notifications);
    else setError(notificationResult.reason instanceof Error ? notificationResult.reason.message : "Could not load notifications.");
    if (deviceResult.status === "fulfilled") {
      setDeviceState(deviceResult.value.deviceState);
      setLastKnownDeviceState(deviceResult.value.lastKnownDeviceState);
      setBoxAvailability(deviceResult.value.boxAvailability);
      setMockControlsEnabled(deviceResult.value.mockControlsEnabled);
      setDeviceUnavailable(false);
    } else {
      setDeviceState(null);
      setLastKnownDeviceState(null);
      setBoxAvailability(null);
      setMockControlsEnabled(false);
      setDeviceUnavailable(true);
    }
    setLoadingData(false);
  }, [resident]);

  useEffect(() => {
    let active = true;
    api.session().then(({ resident: currentResident }) => {
      if (active) setResident(currentResident);
    }).catch(() => {
      if (active) setResident(null);
    }).finally(() => {
      if (active) setCheckingSession(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (resident) void refreshData();
  }, [resident?.id, refreshData]);

  useEffect(() => {
    if (!resident) return;
    const interval = window.setInterval(() => {
      void api.notifications().then((result) => setNotifications(result.notifications)).catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [resident?.id]);

  const unreadCount = useMemo(() => notifications.filter((notification) => !notification.readAt).length, [notifications]);

  async function handleAuth(mode: AuthMode, values: { fullName?: string; email: string; password: string }) {
    setAuthBusy(true);
    setError("");
    try {
      const result = mode === "register"
        ? await api.register({ fullName: values.fullName ?? "", email: values.email, password: values.password })
        : await api.login({ email: values.email, password: values.password });
      setResident(result.resident);
      setPage("dashboard");
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Could not sign in.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function openParcel(parcel: Parcel) {
    setError("");
    try {
      const result = await api.parcel(parcel.id);
      setSelectedParcel(result.parcel);
      setPage("detail");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not open parcel details.");
    }
  }

  async function handleLogout() {
    setError("");
    try {
      await api.logout();
      setResident(null);
      setParcels([]);
      setNotifications([]);
      setPage("dashboard");
      setSuccess("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not sign out.");
    }
  }

  async function createParcel(input: {
    trackingNumber: string;
    senderName: string;
    courierService: string;
    category: string | null;
    expectedDeliveryAt: string | null;
    comments: string | null;
  }) {
    setError("");
    setSuccess("");
    try {
      const result = await api.createParcel(input);
      setSelectedParcel({ ...result.parcel, statusHistory: [], collectionSession: null });
      setPage("detail");
      setSuccess("Expected parcel registered.");
      try {
        const detail = await api.parcel(result.parcel.id);
        setSelectedParcel(detail.parcel);
      } catch {
        // The created parcel remains visible even if the follow-up detail request is interrupted.
      }
      await refreshData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not register parcel.");
    }
  }

  async function markNotification(id: string, read: boolean) {
    try {
      await api.markNotificationRead(id, read);
      setNotifications((current) => current.map((notification) => notification.id === id ? { ...notification, readAt: read ? new Date().toISOString() : null } : notification));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update notification.");
    }
  }

  async function markAllNotifications() {
    try {
      await api.markAllNotificationsRead();
      setNotifications((current) => current.map((notification) => ({ ...notification, readAt: notification.readAt ?? new Date().toISOString() })));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update notifications.");
    }
  }

  async function reloadParcel(parcelId: string): Promise<ParcelDetail> {
    const result = await api.parcel(parcelId);
    setSelectedParcel(result.parcel);
    setParcels((current) => current.map((parcel) => parcel.id === result.parcel.id ? { ...parcel, ...result.parcel } : parcel));
    return result.parcel;
  }

  async function startCollection(parcelId: string) {
    setError("");
    setSuccess("");
    try {
      await api.startCollection(parcelId);
      await reloadParcel(parcelId);
      await refreshData();
      setSuccess("Collection session started. Complete the simulated door and parcel-presence steps.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not start collection.");
    }
  }

  async function collectionEvent(sessionId: string, event: "DOOR_OPEN" | "PARCEL_REMOVED" | "DOOR_CLOSED") {
    if (!selectedParcel) return;
    setError("");
    setSuccess("");
    try {
      await api.collectionEvent(sessionId, event);
      await reloadParcel(selectedParcel.id);
      await refreshData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update the mock collection flow.");
    }
  }

  async function confirmCollection(parcelId: string, sessionId: string) {
    setError("");
    setSuccess("");
    try {
      await api.confirmCollection(parcelId, sessionId);
      await reloadParcel(parcelId);
      await refreshData();
      setSuccess("Collection confirmed. The parcel status is now COLLECTED.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not confirm collection.");
    }
  }

  async function initializeMockBox() {
    setError("");
    setSuccess("");
    try {
      const result = await api.initializeMockBox();
      setDeviceState(result.deviceState);
      setBoxAvailability(result.boxAvailability);
      setMockControlsEnabled(result.simulated);
      setDeviceUnavailable(false);
      await refreshData();
      setSuccess("Mock box state established as connected, empty, closed, and locked. This is simulated state only.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not initialize the mock box.");
    }
  }

  if (checkingSession) return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">Checking your session…</div>;
  if (!resident) return <AuthScreen onSubmit={handleAuth} busy={authBusy} error={error} />;

  const navigation: Array<{ id: Page; label: string; icon: string; badge?: number }> = [
    { id: "dashboard", label: "Overview", icon: "⌂" },
    { id: "parcels", label: "My parcels", icon: "▣" },
    { id: "notifications", label: "Notifications", icon: "♢", badge: unreadCount },
    { id: "profile", label: "Account", icon: "◉" },
  ];
  const pageTitle: Record<Page, string> = {
    dashboard: "Overview", parcels: "My parcels", register: "Register parcel", detail: "Parcel details", notifications: "Notifications", profile: "Account profile",
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex h-20 items-center gap-3 border-b border-slate-100 px-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-xl">📦</div>
          <div><p className="font-bold">Parcel Guardian</p><p className="text-xs text-slate-400">Resident portal</p></div>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-5">
          <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
          {navigation.map((item) => <NavButton key={item.id} item={item} selected={page === item.id} onClick={() => { setError(""); setSuccess(""); setPage(item.id); }} />)}
          <button onClick={() => { setPage("register"); setError(""); setSuccess(""); }} className={`mt-4 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${page === "register" ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-lg leading-none text-white">+</span>Register parcel</button>
        </nav>
        <div className="border-t border-slate-100 p-4">
          <div className="mb-3 flex items-center gap-3 rounded-xl bg-slate-50 p-3"><Avatar name={resident.fullName} /><div className="min-w-0"><p className="truncate text-sm font-semibold">{resident.fullName}</p><p className="truncate text-xs text-slate-500">{resident.email}</p></div></div>
          <Button variant="ghost" onClick={handleLogout}>Sign out</Button>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="flex min-h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-lg md:hidden">📦</div>
              <div><h1 className="font-bold text-slate-900">{pageTitle[page]}</h1><p className="hidden text-xs text-slate-500 sm:block">Resident parcel management</p></div>
            </div>
            <div className="flex items-center gap-3"><span className="hidden text-xs text-slate-500 sm:inline">Signed in as {resident.fullName}</span><button onClick={handleLogout} className="text-sm font-semibold text-slate-500 hover:text-slate-900 md:hidden">Sign out</button></div>
          </div>
          <nav className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3 py-2 md:hidden">
            {navigation.map((item) => <button key={item.id} onClick={() => { setError(""); setSuccess(""); setPage(item.id); }} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${page === item.id ? "bg-blue-50 text-blue-700" : "text-slate-500"}`}>{item.label}{item.badge ? ` (${item.badge})` : ""}</button>)}
            <button onClick={() => { setPage("register"); setError(""); setSuccess(""); }} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${page === "register" ? "bg-blue-50 text-blue-700" : "text-slate-500"}`}>Register</button>
          </nav>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {error && <div className="mb-5"><InlineError>{error}</InlineError></div>}
          {success && <div role="status" className="mb-5 rounded-lg border border-green-200 bg-green-50 px-3.5 py-3 text-sm text-green-800">{success}</div>}
          {loadingData && <div className="mb-4 text-xs text-slate-400">Refreshing your records…</div>}
          {page === "dashboard" && <Dashboard resident={resident} parcels={parcels} notifications={notifications} deviceState={deviceState} lastKnownDeviceState={lastKnownDeviceState} boxAvailability={boxAvailability} deviceUnavailable={deviceUnavailable} mockControlsEnabled={mockControlsEnabled} onInitializeMock={initializeMockBox} onRegister={() => setPage("register")} onOpen={openParcel} onSeeParcels={() => setPage("parcels")} />}
          {page === "parcels" && <ParcelsPage parcels={parcels} onOpen={openParcel} onRegister={() => { setError(""); setSuccess(""); setPage("register"); }} />}
          {page === "register" && <RegisterParcelPage onSubmit={createParcel} onCancel={() => setPage("parcels")} />}
          {page === "detail" && selectedParcel && <ParcelDetailPage parcel={selectedParcel} deviceState={deviceState} lastKnownDeviceState={lastKnownDeviceState} boxAvailability={boxAvailability} deviceUnavailable={deviceUnavailable} onBack={() => setPage("parcels")} onStartCollection={startCollection} onCollectionEvent={collectionEvent} onConfirmCollection={confirmCollection} />}
          {page === "detail" && !selectedParcel && <EmptyState title="Parcel details unavailable" message="Return to your parcel list and select a record." action={<Button variant="secondary" onClick={() => setPage("parcels")}>Back to parcels</Button>} />}
          {page === "notifications" && <NotificationsPage notifications={notifications} onMark={markNotification} onMarkAll={markAllNotifications} />}
          {page === "profile" && <ProfilePage resident={resident} onSave={async (input) => {
            const result = await api.updateProfile(input);
            setResident(result.resident);
            setSuccess("Your profile has been updated.");
          }} />}
        </main>
      </div>
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "R";
  return <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">{initials}</div>;
}

function NavButton({ item, selected, onClick }: { item: { id: Page; label: string; icon: string; badge?: number }; selected: boolean; onClick: () => void }) {
  return <button onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${selected ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-lg text-current">{item.icon}</span><span className="flex-1">{item.label}</span>{item.badge ? <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">{item.badge}</span> : null}</button>;
}

function Dashboard({
  resident, parcels, notifications, deviceState, lastKnownDeviceState, boxAvailability, deviceUnavailable, mockControlsEnabled, onInitializeMock, onRegister, onOpen, onSeeParcels,
}: {
  resident: Resident;
  parcels: Parcel[];
  notifications: WebsiteNotification[];
  deviceState: DeviceState | null;
  lastKnownDeviceState: DeviceState | null;
  boxAvailability: BoxAvailability | null;
  deviceUnavailable: boolean;
  mockControlsEnabled: boolean;
  onInitializeMock: () => void;
  onRegister: () => void;
  onOpen: (parcel: Parcel) => void;
  onSeeParcels: () => void;
}) {
  const pending = parcels.filter((parcel) => parcel.status === "PENDING").length;
  const verified = parcels.filter((parcel) => parcel.status === "VERIFIED").length;
  const ready = parcels.filter((parcel) => parcel.status === "READY_FOR_COLLECTION").length;
  const collected = parcels.filter((parcel) => parcel.status === "COLLECTED").length;
  const recent = parcels.slice(0, 4);
  const latestNotification = notifications[0];
  const stats = [
    { label: "Pending", count: pending, icon: "◷", accent: "text-slate-700 bg-slate-100" },
    { label: "Verified", count: verified, icon: "✓", accent: "text-blue-700 bg-blue-50" },
    { label: "Ready for Collection", count: ready, icon: "⌂", accent: "text-amber-800 bg-amber-50" },
    { label: "Collected", count: collected, icon: "▣", accent: "text-green-700 bg-green-50" },
  ];
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-medium text-blue-700">Resident dashboard</p><h2 className="mt-1 text-2xl font-bold">Hello, {resident.fullName.split(" ")[0]}</h2><p className="mt-1 text-sm text-slate-500">A clear view of your registered parcels and box status.</p></div><Button onClick={onRegister}>＋ Register expected parcel</Button></div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">{stats.map((stat) => <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-500 sm:text-sm">{stat.label}</p><span className={`flex h-8 w-8 items-center justify-center rounded-xl font-bold ${stat.accent}`}>{stat.icon}</span></div><p className="mt-3 text-2xl font-bold">{stat.count}</p><p className="mt-1 text-xs text-slate-400">{stat.count === 1 ? "parcel" : "parcels"}</p></div>)}</div>
      <div className="grid gap-5 xl:grid-cols-[1.45fr_0.85fr]">
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h3 className="font-bold">Latest parcel activity</h3><p className="mt-1 text-xs text-slate-500">Most recently registered parcels</p></div><button onClick={onSeeParcels} className="text-sm font-semibold text-blue-700 hover:text-blue-900">All parcels →</button></div>
          {recent.length ? <div className="divide-y divide-slate-100">{recent.map((parcel) => <button key={parcel.id} onClick={() => onOpen(parcel)} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50"><div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-lg">📦</span><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{parcel.senderName}</p><p className="mt-0.5 truncate font-mono text-xs text-slate-500">{parcel.trackingNumber} · {formatDate(parcel.createdAt)}</p></div></div><StatusBadge status={parcel.status} /></button>)}</div> : <div className="p-5"><EmptyState title="No parcel activity" message="Your parcel records will appear here after registration." action={<Button variant="secondary" onClick={onRegister}>Register a parcel</Button>} /></div>}
        </section>
        <div className="space-y-5"><DeviceStatusCard state={deviceState} lastKnownDeviceState={lastKnownDeviceState} availability={boxAvailability} unavailable={deviceUnavailable} />
          {mockControlsEnabled && <section className="rounded-2xl border border-dashed border-blue-200 bg-blue-50/60 p-4"><p className="text-sm font-bold text-blue-900">Mock device setup</p><p className="mt-1 text-xs leading-5 text-blue-800">Development simulation only. Establishes a confirmed mock state of connected, empty, door closed, and locked. It does not change any parcel status.</p><button onClick={onInitializeMock} className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100">Initialize empty mock box</button></section>}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><div><h3 className="font-bold">Latest notification</h3><p className="mt-1 text-xs text-slate-500">Website notification history</p></div><span className="text-lg">♢</span></div>{latestNotification ? <div className="mt-4 rounded-xl bg-slate-50 p-4"><p className="text-sm font-semibold">{latestNotification.title}</p><p className="mt-1 text-sm leading-5 text-slate-600">{latestNotification.message}</p><p className="mt-2 text-xs text-slate-400">{formatDate(latestNotification.createdAt, true)}</p></div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No website notifications yet.</p>}</section>
        </div>
      </div>
    </div>
  );
}

function ParcelsPage({ parcels, onOpen, onRegister }: { parcels: Parcel[]; onOpen: (parcel: Parcel) => void; onRegister: () => void }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | ParcelStatus>("ALL");
  const filters: Array<"ALL" | ParcelStatus> = ["ALL", "PENDING", "VERIFIED", "READY_FOR_COLLECTION", "COLLECTED"];
  const visible = parcels.filter((parcel) => {
    const query = search.toLowerCase();
    const matchesQuery = !query || [parcel.trackingNumber, parcel.senderName, parcel.courierService].some((value) => value.toLowerCase().includes(query));
    return matchesQuery && (filter === "ALL" || parcel.status === filter);
  });
  return <div className="mx-auto max-w-7xl space-y-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-sm font-medium text-blue-700">Parcel records</p><h2 className="mt-1 text-2xl font-bold">My parcels</h2><p className="mt-1 text-sm text-slate-500">Track the parcels registered to your account.</p></div><Button onClick={onRegister}>＋ Register parcel</Button></div>
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center"><input aria-label="Search parcels" placeholder="Search tracking number, sender, or courier…" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} sm:max-w-sm`} /><div className="flex gap-1 overflow-x-auto">{filters.map((value) => <button key={value} onClick={() => setFilter(value)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${filter === value ? "bg-blue-600 text-white" : "text-slate-500 hover:bg-slate-100"}`}>{value === "ALL" ? "All" : statusLabels[value]}</button>)}</div></div>
    {visible.length ? <ParcelTable parcels={visible} onOpen={onOpen} /> : <EmptyState title={parcels.length ? "No matching parcels" : "No parcels yet"} message={parcels.length ? "Change your search or status filter." : "Register an expected parcel to start tracking it."} action={!parcels.length ? <Button onClick={onRegister}>Register a parcel</Button> : undefined} />}
  </div>;
}

function RegisterParcelPage({ onSubmit, onCancel }: { onSubmit: (input: { trackingNumber: string; senderName: string; courierService: string; category: string | null; expectedDeliveryAt: string | null; comments: string | null }) => Promise<void>; onCancel: () => void }) {
  const [trackingNumber, setTrackingNumber] = useState("");
  const [senderName, setSenderName] = useState("");
  const [courierService, setCourierService] = useState("");
  const [category, setCategory] = useState("");
  const [expectedDeliveryAt, setExpectedDeliveryAt] = useState("");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit({ trackingNumber, senderName, courierService, category: category.trim() || null, expectedDeliveryAt: expectedDeliveryAt || null, comments: comments.trim() || null });
    } finally {
      setSubmitting(false);
    }
  }
  return <div className="mx-auto max-w-3xl space-y-5"><div><p className="text-sm font-medium text-blue-700">Parcel records</p><h2 className="mt-1 text-2xl font-bold">Register expected parcel</h2><p className="mt-1 text-sm text-slate-500">Save the details you have received from the sender or courier.</p></div>
    <form onSubmit={submit} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><div className="grid gap-4 sm:grid-cols-2"><Field label="Tracking number"><input required maxLength={128} value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} className={inputClass} placeholder="Enter the parcel identifier" /></Field><Field label="Sender name"><input required maxLength={120} value={senderName} onChange={(event) => setSenderName(event.target.value)} className={inputClass} placeholder="Company or sender" /></Field><Field label="Courier service"><input required maxLength={120} value={courierService} onChange={(event) => setCourierService(event.target.value)} className={inputClass} placeholder="Courier company" /></Field><Field label="Parcel category" hint="Optional; use a short description if known."><input maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} className={inputClass} placeholder="For example, documents" /></Field><Field label="Expected delivery date" hint="Optional"><input type="date" value={expectedDeliveryAt} onChange={(event) => setExpectedDeliveryAt(event.target.value)} className={inputClass} /></Field></div><Field label="Comments" hint="Optional"><textarea rows={4} maxLength={1000} value={comments} onChange={(event) => setComments(event.target.value)} className={`${inputClass} resize-y`} placeholder="Any delivery notes you would like to keep" /></Field>
      <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-sm leading-5 text-blue-900"><p className="font-semibold">Tracking numbers remain unique</p><p className="mt-1 text-blue-800">A registered parcel identifier cannot be reused, including after a parcel reaches Collected.</p></div>
      <div className="flex flex-col-reverse justify-end gap-2 border-t border-slate-100 pt-5 sm:flex-row"><Button variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" disabled={submitting}>{submitting ? "Saving…" : "Register parcel"}</Button></div>
    </form>
  </div>;
}

function ParcelDetailPage({ parcel, deviceState, lastKnownDeviceState, boxAvailability, deviceUnavailable, onBack, onStartCollection, onCollectionEvent, onConfirmCollection }: {
  parcel: ParcelDetail;
  deviceState: DeviceState | null;
  lastKnownDeviceState: DeviceState | null;
  boxAvailability: BoxAvailability | null;
  deviceUnavailable: boolean;
  onBack: () => void;
  onStartCollection: (parcelId: string) => void;
  onCollectionEvent: (sessionId: string, event: "DOOR_OPEN" | "PARCEL_REMOVED" | "DOOR_CLOSED") => void;
  onConfirmCollection: (parcelId: string, sessionId: string) => void;
}) {
  const session: CollectionSessionSummary | null = parcel.collectionSession;
  const sessionIsActive = session?.status === "ACTIVE" && new Date(session.expiresAt).getTime() > Date.now();
  const collectionCanStart = deviceState?.freshness === "CURRENT" && deviceState.connectionStatus === "CONNECTED" && deviceState.parcelPresent === true && deviceState.doorState === "CLOSED" && deviceState.lockState === "LOCKED";
  return <div className="mx-auto max-w-6xl space-y-5"><button onClick={onBack} className="text-sm font-semibold text-blue-700 hover:text-blue-900">← Back to parcels</button>
    <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Tracking number</p><h2 className="mt-1 break-all font-mono text-xl font-bold text-blue-800">{parcel.trackingNumber}</h2><p className="mt-2 text-sm text-slate-500">Registered {formatDate(parcel.createdAt, true)}</p></div><StatusBadge status={parcel.status} /></section>
    <div className="grid gap-5 lg:grid-cols-[1fr_0.8fr]"><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="font-bold">Parcel information</h3><div className="mt-4 grid gap-4 sm:grid-cols-2">{[
      ["Sender", parcel.senderName], ["Courier service", parcel.courierService], ["Category", parcel.category || "Not provided"], ["Expected delivery", formatDate(parcel.expectedDeliveryAt)],
    ].map(([label, value]) => <div key={label}><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-sm font-semibold text-slate-800">{value}</p></div>)}</div>{parcel.comments && <div className="mt-5 border-t border-slate-100 pt-4"><p className="text-xs text-slate-400">Comments</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{parcel.comments}</p></div>}</section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="font-bold">Status history</h3><div className="mt-5 space-y-0">{parcel.statusHistory.map((item, index) => <div key={item.id} className="flex gap-3"><div className="flex flex-col items-center"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">✓</span>{index < parcel.statusHistory.length - 1 && <span className="my-1 h-9 w-px bg-blue-200" />}</div><div className="min-w-0 pb-5"><p className="text-sm font-semibold">{statusLabels[item.status]}</p><p className="mt-0.5 text-xs text-slate-500">{formatDate(item.changedAt, true)}</p>{item.note && <p className="mt-1 text-xs text-slate-500">{item.note}</p>}</div></div>)}</div></section>
    </div>
    {parcel.status === "READY_FOR_COLLECTION" && <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm sm:p-6">
      <div><p className="text-sm font-bold text-slate-900">Resident collection</p><p className="mt-1 text-sm text-slate-500">Only the parcel owner can start and confirm collection. Physical state is checked by the server.</p></div>
      {session?.awaitingConfirmation ? <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-semibold text-amber-900">Parcel removed; door closed and relocked</p><p className="mt-1 text-sm text-amber-800">Confirm collection to record the final parcel status.</p><Button onClick={() => onConfirmCollection(parcel.id, session.id)}>Confirm collection</Button></div>
        : sessionIsActive ? <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4"><p className="text-sm font-semibold text-blue-900">Collection session active</p><p className="mt-1 text-xs text-blue-800">Session expires {formatDate(session.expiresAt, true)}. Mock device events below simulate physical sensor states.</p>
          {session.doorOpenedAt === null && <Button onClick={() => onCollectionEvent(session.id, "DOOR_OPEN")}>Simulate manual door opening</Button>}
          {session.doorOpenedAt !== null && session.parcelRemovedAt === null && <Button onClick={() => onCollectionEvent(session.id, "PARCEL_REMOVED")}>Simulate parcel removal</Button>}
          {session.parcelRemovedAt !== null && <Button onClick={() => onCollectionEvent(session.id, "DOOR_CLOSED")}>Simulate manual door closing and relock</Button>}
          <p className="mt-3 text-xs text-slate-600">These controls are mock events for the academic prototype. The door is manually closed; motorized closing is not implemented.</p>
        </div>
        : <div className="mt-4 space-y-3"><p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{collectionCanStart ? "The parcel is reported present and the door is closed and locked." : boxAvailability?.state === "UNKNOWN" || deviceUnavailable ? "Box state is unknown or unavailable. Collection access is blocked until state is re-established." : "Collection requires the parcel to be detected inside a closed, locked box."}</p><Button onClick={() => onStartCollection(parcel.id)} disabled={!collectionCanStart}>Unlock box for collection</Button></div>}
      {session?.status === "ACTIVE" && !sessionIsActive && <p className="mt-3 text-sm text-amber-800">This collection session has expired. Start a new session when the reported box state is safe.</p>}
    </section>}
    <DeviceStatusCard state={deviceState} lastKnownDeviceState={lastKnownDeviceState} availability={boxAvailability} unavailable={deviceUnavailable} />
  </div>;
}

function NotificationsPage({ notifications, onMark, onMarkAll }: { notifications: WebsiteNotification[]; onMark: (id: string, read: boolean) => void; onMarkAll: () => void }) {
  const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL");
  const visible = filter === "UNREAD" ? notifications.filter((item) => !item.readAt) : notifications;
  const unread = notifications.filter((item) => !item.readAt).length;
  return <div className="mx-auto max-w-4xl space-y-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-sm font-medium text-blue-700">Your updates</p><h2 className="mt-1 text-2xl font-bold">Notifications</h2><p className="mt-1 text-sm text-slate-500">Website notification history for your account.</p></div><Button variant="secondary" onClick={onMarkAll} disabled={unread === 0}>Mark all as read</Button></div>
    <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:w-fit">{(["ALL", "UNREAD"] as const).map((item) => <button key={item} onClick={() => setFilter(item)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${filter === item ? "bg-blue-600 text-white" : "text-slate-500 hover:bg-slate-50"}`}>{item === "ALL" ? "All" : `Unread${unread ? ` (${unread})` : ""}`}</button>)}</div>
    {visible.length ? <div className="space-y-3">{visible.map((item) => <article key={item.id} className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${item.readAt ? "border-slate-200 bg-white" : "border-blue-100 bg-blue-50/50"}`}><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-lg">{item.category === "SYSTEM" ? "ℹ️" : item.category === "DELIVERY" ? "📦" : item.category === "COLLECTION" ? "🔔" : "⚠️"}</span><div className="min-w-0 flex-1"><div className="flex flex-col justify-between gap-1 sm:flex-row"><div><h3 className="text-sm font-bold">{item.title}</h3><p className="mt-1 text-sm leading-5 text-slate-600">{item.message}</p></div><time className="shrink-0 text-xs text-slate-400">{formatDate(item.createdAt, true)}</time></div><div className="mt-3 flex items-center gap-3"><span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-600">{item.category.toLowerCase()}</span>{item.readAt ? <button onClick={() => onMark(item.id, false)} className="text-xs font-semibold text-slate-500 hover:text-blue-700">Mark unread</button> : <button onClick={() => onMark(item.id, true)} className="text-xs font-semibold text-blue-700 hover:text-blue-900">Mark as read</button>}</div></div></div></article>)}</div> : <EmptyState title={filter === "UNREAD" ? "You are all caught up" : "No notifications yet"} message="Website notifications will appear here when a parcel event is recorded." />}
  </div>;
}

function ProfilePage({ resident, onSave }: { resident: Resident; onSave: (input: { fullName?: string; email?: string; telegramChatId?: string | null }) => Promise<void> }) {
  const [fullName, setFullName] = useState(resident.fullName);
  const [email, setEmail] = useState(resident.email);
  const [telegramChatId, setTelegramChatId] = useState(resident.telegramChatId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { setFullName(resident.fullName); setEmail(resident.email); setTelegramChatId(resident.telegramChatId ?? ""); }, [resident.fullName, resident.email, resident.telegramChatId]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaved(false);
    setSaving(true);
    const changes: { fullName?: string; email?: string; telegramChatId?: string | null } = {};
    if (fullName.trim() !== resident.fullName) changes.fullName = fullName.trim();
    if (email.trim().toLowerCase() !== resident.email) changes.email = email.trim();
    if (telegramChatId.trim() !== (resident.telegramChatId ?? "")) changes.telegramChatId = telegramChatId.trim() || null;
    if (Object.keys(changes).length === 0) { setSaving(false); setSaved(true); return; }
    try { await onSave(changes); setSaved(true); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not update profile."); }
    finally { setSaving(false); }
  }
  return <div className="mx-auto max-w-4xl space-y-5"><div><p className="text-sm font-medium text-blue-700">Resident account</p><h2 className="mt-1 text-2xl font-bold">Profile</h2><p className="mt-1 text-sm text-slate-500">Manage your basic account information.</p></div>
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><div className="mb-6 flex items-center gap-4 border-b border-slate-100 pb-5"><Avatar name={resident.fullName} /><div><p className="font-bold">{resident.fullName}</p><p className="text-sm text-slate-500">Resident account</p></div></div><div className="grid gap-4 sm:grid-cols-2"><Field label="Full name"><input required minLength={2} maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} /></Field><Field label="Email address"><input required type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></Field><Field label="Telegram chat destination (optional)" hint="Enter the destination identifier provided during your bot setup. Linking/verification is not automated in this phase."><input maxLength={128} value={telegramChatId} onChange={(event) => setTelegramChatId(event.target.value)} className={inputClass} placeholder="Telegram chat ID" /></Field></div>
      <div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm leading-5 text-slate-600"><p className="font-semibold text-slate-800">Account security</p><p className="mt-1">Your authenticated session is managed by the server and held in an HttpOnly cookie, marked Secure in production. Password changes are not part of this phase.</p></div>
      {error && <div className="mt-4"><InlineError>{error}</InlineError></div>}{saved && <p role="status" className="mt-4 text-sm text-green-700">Profile saved.</p>}
      <div className="mt-6 flex justify-end"><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</Button></div>
    </form>
  </div>;
}

export default ResidentApp;
