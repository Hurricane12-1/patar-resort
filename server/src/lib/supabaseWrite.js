// Supabase query builders can be awaited but have no .catch(), and a failed query comes back as { error }
// instead of being thrown. Await the query here and log what came back, so the caller carries on.
export async function awaitWrite(label, query) {
  const result = await query;
  if (result?.error) console.warn(`${label}:`, result.error.message);
  return result;
}
