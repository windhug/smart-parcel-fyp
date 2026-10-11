import { useState, type FormEvent } from "react";
import { courierApi, Phase3ApiError, type CourierSession } from "./api";

type Step = "verify" | "door" | "presence" | "close" | "complete";

export default function CourierDeliveryApp() {
  const [trackingNumber, setTrackingNumber] = useState("");
  const [session, setSession] = useState<CourierSession | null>(null);
  const [step, setStep] = useState<Step>("verify");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await courierApi.verify(trackingNumber.trim());
      setSession(result.session);
      setTrackingNumber(result.delivery.trackingNumber);
      setStep("door");
      setNotice("Identifier verified for this parcel. The box has acknowledged the unlock request.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not verify this parcel identifier.");
    } finally {
      setBusy(false);
    }
  }

  async function sendEvent(event: "DOOR_OPEN" | "PARCEL_PRESENT" | "DOOR_CLOSED") {
    if (!session) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await courierApi.event(session.accessToken, event);
      if (event === "DOOR_OPEN") setStep("presence");
      if (event === "PARCEL_PRESENT") setStep("close");
      if (event === "DOOR_CLOSED") {
        if (result.completed && result.parcelStatus === "READY_FOR_COLLECTION") {
          setStep("complete");
          setNotice("Delivery completed. Parcel presence was confirmed and the box relocked.");
        } else {
          setError("The system did not confirm a completed delivery.");
        }
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The delivery step could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setSession(null);
    setStep("verify");
    setTrackingNumber("");
    setError("");
    setNotice("");
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-xl">
        <header className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-600 text-2xl text-white">📦</div>
          <div><p className="font-bold">Parcel Guardian</p><p className="text-xs text-slate-500">Temporary delivery</p></div>
        </header>
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          <p className="text-sm font-semibold text-blue-700">Courier delivery</p>
          <h1 className="mt-1 text-2xl font-bold">Verify parcel access</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">No Courier account is required. Enter the controlled parcel identifier to request one temporary delivery session.</p>
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">Prototype note: identifier matching confirms an eligible parcel record. It does not verify a Courier’s real-world identity. QR scanner hardware remains TBD; device actions on this screen are clearly marked simulations.</p>

          {step === "verify" && <form onSubmit={verify} className="mt-6 space-y-4">
            <label className="block"><span className="mb-1.5 block text-sm font-medium">Parcel / tracking identifier</span><input autoFocus required maxLength={128} value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} className="w-full rounded-lg border border-slate-200 px-3.5 py-3 font-mono text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100" placeholder="Enter controlled identifier" /></label>
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            <button disabled={busy} className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? "Verifying…" : "Verify and request access"}</button>
          </form>}

          {step !== "verify" && <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Current parcel</p><p className="mt-1 break-all font-mono text-sm font-bold text-blue-900">{trackingNumber}</p><p className="mt-2 text-xs text-blue-800">Temporary session expires: {new Date(session?.expiresAt ?? "").toLocaleString()}</p></div>
            {notice && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            {step === "door" && <Action onClick={() => void sendEvent("DOOR_OPEN")} busy={busy} title="Simulate manual door opening" detail="Represents a confirmed open-door sensor event." />}
            {step === "presence" && <Action onClick={() => void sendEvent("PARCEL_PRESENT")} busy={busy} title="Simulate parcel presence" detail="Represents presence detection only; no parcel type or weight is measured." />}
            {step === "close" && <Action onClick={() => void sendEvent("DOOR_CLOSED")} busy={busy} title="Simulate manual door closing" detail="The system then issues an electronic relock command." />}
            {step === "complete" && <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"><p className="font-bold">Delivery ready for collection</p><p className="mt-1">The server confirmed parcel presence, a closed door, and a successful relock.</p></div>}
            <button onClick={reset} disabled={busy} className="w-full rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{step === "complete" ? "Finish" : "Cancel this delivery screen"}</button>
          </div>}
        </section>
      </div>
    </main>
  );
}

function Action({ onClick, busy, title, detail }: { onClick: () => void; busy: boolean; title: string; detail: string }) {
  return <div className="rounded-xl border border-slate-200 p-4"><p className="font-semibold text-slate-900">{title}</p><p className="mt-1 text-sm text-slate-500">{detail}</p><button onClick={onClick} disabled={busy} className="mt-4 w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? "Processing…" : "Continue simulation"}</button></div>;
}
