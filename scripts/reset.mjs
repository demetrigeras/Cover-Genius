// Clears the bookings and claims the running app holds in memory.
// Run: npm run reset            (app on http://localhost:3000)
//      npm run reset -- 3001    (app on another port)
const port = process.argv[2] ?? process.env.PORT ?? "3000";
const url = `http://localhost:${port}/api/reset`;

try {
  const res = await fetch(url, { method: "POST" });
  if (!res.ok) throw new Error(`the app answered ${res.status}`);
  const { cleared } = await res.json();
  console.log(`Reset done: removed ${cleared.bookings} booking(s) and ${cleared.claims} claim(s).`);
} catch (error) {
  console.error(`Reset failed: could not reach ${url}. Is the app running? (${error.message})`);
  process.exit(1);
}
