// Lists every XCover call the backend made, with the raw request and response.

export type ApiCall = {
  id: number;
  label: string; // what the user did, e.g. "Create offer (NL)"
  route: string; // our own route, e.g. "/api/offer"
  ok: boolean;
  debug?: {
    method: string;
    url: string;
    requestHeaders: Record<string, string>;
    requestBody: unknown;
    status: number;
    responseBody: unknown;
    latencyMs: number;
  };
  error?: string;
};

function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-80 overflow-auto rounded bg-zinc-900 p-3 text-xs leading-5 text-zinc-100">
      {value === null || value === undefined ? "(empty)" : JSON.stringify(value, null, 2)}
    </pre>
  );
}

const DEFAULT_DESCRIPTION =
  "Live calls from this app's server to the XCover sandbox, newest first. Credentials are masked.";

export function Inspector({
  calls,
  title = "API inspector",
  description = DEFAULT_DESCRIPTION,
  onClear,
}: {
  calls: ApiCall[];
  onClear?: () => void;
  title?: string;
  description?: string;
}) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {onClear && (
          <button
            onClick={onClear}
            disabled={calls.length === 0}
            className="rounded-md border border-zinc-300 bg-white px-3 py-1 text-sm hover:bg-zinc-50 disabled:opacity-50"
          >
            Clear logs
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-zinc-600">{description}</p>

      {calls.length === 0 && <p className="mt-4 text-sm text-zinc-500">No calls yet.</p>}

      <ul className="mt-4 space-y-2">
        {calls.map((call) => (
          <li key={call.id} className="rounded border border-zinc-200">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-2 text-sm">
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-xs text-white ${call.ok ? "bg-emerald-600" : "bg-red-600"}`}
                >
                  {call.debug ? call.debug.status || "no response" : "error"}
                </span>
                <span className="font-medium">{call.label}</span>
                {call.debug && <span className="ml-auto font-mono text-xs text-zinc-600">{call.debug.latencyMs} ms</span>}
              </summary>

              <div className="space-y-3 border-t border-zinc-200 p-3 text-sm">
                {call.error && <p className="text-red-700">{call.error}</p>}
                {call.debug && (
                  <>
                    <p className="break-all font-mono text-xs">
                      {call.debug.method} {call.debug.url}
                    </p>
                    <p className="text-xs text-zinc-500">via {call.route}</p>
                    <div>
                      <h3 className="mb-1 font-medium">Request headers</h3>
                      <Json value={call.debug.requestHeaders} />
                    </div>
                    <div>
                      <h3 className="mb-1 font-medium">Request body</h3>
                      <Json value={call.debug.requestBody} />
                    </div>
                    <div>
                      <h3 className="mb-1 font-medium">Response body</h3>
                      <Json value={call.debug.responseBody} />
                    </div>
                  </>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
