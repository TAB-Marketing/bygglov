/** Sidans form medan innehållet hämtas. Menyn ligger kvar, så att klicket känns direkt. */
export function PageLoading() {
  const bar = "rounded-lg bg-raised";
  return (
    <div role="status" className="space-y-4 motion-safe:animate-pulse">
      <span className="sr-only">Laddar sidan</span>
      <div className="card flex min-h-[4.75rem] items-center gap-4 px-4 py-3 sm:rounded-[2rem] sm:px-6"><div className={`${bar} h-6 w-48`} /><div className={`${bar} ml-auto size-11 rounded-full`} /></div>
      <div className="card h-28 p-5"><div className={`${bar} h-5 w-36`} /><div className={`${bar} mt-5 h-3 w-full`} /></div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="card space-y-4 p-5">{["w-40", "w-full", "w-11/12", "w-full", "w-3/4"].map((w, i) => <div key={i} className={`${bar} h-5 ${w}`} />)}</div>
        <div className="card h-64 p-5"><div className={`${bar} h-5 w-28`} /></div>
      </div>
    </div>
  );
}
