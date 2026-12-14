// Premier Studio FL — gallery payments (Supabase Edge Function "gallery-pay").
// Deploy with "Verify JWT" OFF: parents are not logged in. The function checks everything itself.
// Needs one secret: STRIPE_SECRET_KEY (a Stripe restricted key with Checkout Sessions: Write).
//
//   { action: "checkout", slug }             -> { url }           Stripe Checkout for this gallery's price
//   { action: "unlock", slug, session_id }   -> { download_url }  only when Stripe says that session is paid

const SITE = 'https://premierstudiofl.com';
const STRIPE = Deno.env.get('STRIPE_SECRET_KEY') ?? '';
const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';

function adminKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    return (keys.default ?? Object.values(keys)[0] ?? '') as string;
  } catch { return ''; }
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function db(path: string, init: RequestInit = {}) {
  const k = adminKey();
  const headers: Record<string, string> = { apikey: k, 'Content-Type': 'application/json', ...(init.headers as Record<string, string> ?? {}) };
  if (!k.startsWith('sb_')) headers.Authorization = `Bearer ${k}`;
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers });
  const t = await r.text();
  if (!r.ok) throw new Error(`Database error ${r.status}: ${t}`);
  return t ? JSON.parse(t) : null;
}

async function stripe(path: string, form?: Record<string, string>) {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${STRIPE}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d?.error?.message ?? 'Stripe error');
  return d;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405);
  try {
    const { action, slug, session_id } = await req.json().catch(() => ({}));
    if (typeof slug !== 'string' || !/^[a-z0-9-]{3,80}$/.test(slug)) return json({ error: 'Gallery not found' }, 404);
    const rows = await db(`galleries?slug=eq.${encodeURIComponent(slug)}&select=id,slug,title,price,download_url,booking_id,paid_at`);
    const g = rows?.[0];
    if (!g) return json({ error: 'Gallery not found' }, 404);
    const page = `${SITE}/gallery.html?g=${encodeURIComponent(g.slug)}`;

    if (action === 'checkout') {
      if (!STRIPE) return json({ error: 'Payments are not set up yet. Please contact us.' }, 503);
      const cents = Math.round(Number(g.price) * 100);
      if (!g.download_url || !(cents >= 50)) return json({ error: 'This gallery is not ready for payment yet.' }, 400);
      const s = await stripe('checkout/sessions', {
        mode: 'payment',
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': String(cents),
        'line_items[0][price_data][product_data][name]': `Full-resolution photos — ${g.title}`.slice(0, 250),
        success_url: `${page}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: page,
        client_reference_id: g.slug,
        'metadata[gallery]': g.slug,
      });
      return json({ url: s.url });
    }

    if (action === 'unlock') {
      if (typeof session_id !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(session_id)) return json({ error: 'Payment not found' }, 400);
      if (!STRIPE) return json({ error: 'Payments are not set up yet.' }, 503);
      const s = await stripe(`checkout/sessions/${session_id}`);
      if (s?.metadata?.gallery !== g.slug || s.payment_status !== 'paid') return json({ error: 'Payment not found' }, 402);
      if (!g.paid_at) {
        await db(`galleries?id=eq.${g.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_at: new Date().toISOString() }) });
        if (g.booking_id) {
          const b = (await db(`bookings?id=eq.${g.booking_id}&select=players`))?.[0];
          if (b) {
            const players = (b.players ?? []).map((p: Record<string, unknown>) => ({ ...p, paid: true }));
            await db(`bookings?id=eq.${g.booking_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid: true, players }) });
          }
        }
      }
      return json({ download_url: g.download_url });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'Something went wrong. Please try again or email premierstudiofl@gmail.com.' }, 500);
  }
});
