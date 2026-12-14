import Link from "next/link";

export function Header({ current }: { current: "checkout" | "manage" }) {
  const link = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`border-b-2 px-1 py-2 text-sm ${
        active ? "border-[#00a1de] font-semibold text-[#003145]" : "border-transparent text-[#006b9a] hover:border-zinc-300"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <header>
      <p className="bg-[#003145] px-6 py-1.5 text-center text-xs text-white">
        Interview prototype with live XCover sandbox calls. Not a real booking site.
      </p>
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-bold tracking-tight text-[#008cc8]">KLM</span>
            <h1 className="text-base font-medium text-[#003145]">
              {current === "checkout" ? "Checkout" : "Manage my booking"}
            </h1>
          </div>
          <nav className="flex gap-5" aria-label="Pages">
            {link("/", "Checkout", current === "checkout")}
            {link("/manage", "Manage my booking", current === "manage")}
          </nav>
        </div>
      </div>
    </header>
  );
}
