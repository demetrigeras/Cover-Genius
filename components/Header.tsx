import Link from "next/link";

export function Header({ current }: { current: "checkout" | "manage" }) {
  const link = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded px-3 py-1.5 text-sm ${active ? "bg-white font-semibold text-[#003145]" : "text-white underline"}`}
    >
      {label}
    </Link>
  );

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 bg-[#00a1de] px-6 py-4 text-white">
      <div>
        <h1 className="text-xl font-semibold">KLM {current === "checkout" ? "checkout" : "manage my booking"}</h1>
        <p className="text-sm text-white/90">Interview prototype with live XCover sandbox calls. Not a real booking site.</p>
      </div>
      <nav className="flex gap-2" aria-label="Pages">
        {link("/", "Checkout", current === "checkout")}
        {link("/manage", "Manage my booking", current === "manage")}
      </nav>
    </header>
  );
}
