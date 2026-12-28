export async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(b.error || "Something went wrong. Try again.");
  return b;
}
export const problem = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
