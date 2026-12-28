export default function PortalLoading() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="h-7 w-64 rounded-lg bg-slate-200" />
          <div className="mt-2 h-4 w-48 rounded bg-slate-100" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-36 rounded-lg bg-slate-200" />
          <div className="h-9 w-28 rounded-lg bg-slate-200" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-24 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-4 h-7 w-16 rounded bg-slate-200" />
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="h-8 w-full rounded-lg bg-slate-100" />
        <div className="mt-4 space-y-3">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-11 w-full rounded-lg bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  );
}
