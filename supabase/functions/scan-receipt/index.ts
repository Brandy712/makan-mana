/**
 * scan-receipt — Supabase Edge Function
 *
 * Takes a photo of a receipt from the app and returns its text, using the
 * free OCR.space API.
 *
 * Why the OCR call happens HERE and not in the app: the API key lives in
 * a Supabase secret (OCR_SPACE_API_KEY) and never ships inside the app,
 * where anyone could pull it out. It also means we can switch OCR
 * provider later without releasing a new version of the app.
 *
 * The function only returns raw text. Turning text into items is done by
 * src/lib/receiptParser.ts in the app, so that logic is unit-tested with
 * the rest of the code.
 *
 * Deploy: Supabase dashboard → Edge Functions → Deploy a new function →
 * Via Editor → name it "scan-receipt" → paste this file → Deploy.
 */

const OCR_URL = 'https://api.ocr.space/parse/image';
const MAX_BYTES = 1024 * 1024; // OCR.space free tier limit

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });

  const apiKey = Deno.env.get('OCR_SPACE_API_KEY');
  if (!apiKey) return reply(500, { error: 'OCR_SPACE_API_KEY secret is not set' });

  let image: string;
  try {
    ({ image } = await req.json());
  } catch {
    return reply(400, { error: 'Send JSON: { "image": "data:image/jpeg;base64,..." }' });
  }
  if (typeof image !== 'string' || !image.startsWith('data:image/')) {
    return reply(400, { error: 'image must be a base64 data URL' });
  }

  // base64 is about 4/3 the size of the real file
  const approxBytes = Math.floor((image.length - image.indexOf(',') - 1) * 0.75);
  if (approxBytes > MAX_BYTES) return reply(413, { error: 'Photo is too large (over 1 MB)' });

  const form = new FormData();
  form.append('base64Image', image);
  form.append('language', 'eng');
  form.append('OCREngine', '2');
  form.append('isTable', 'true'); // keeps each receipt line on one line
  form.append('scale', 'true');

  try {
    const res = await fetch(OCR_URL, {
      method: 'POST',
      headers: { apikey: apiKey },
      body: form,
      signal: AbortSignal.timeout(25000),
    });
    const json = await res.json();

    if (json.IsErroredOnProcessing) {
      const message = Array.isArray(json.ErrorMessage) ? json.ErrorMessage.join(' ') : json.ErrorMessage;
      return reply(502, { error: message || 'OCR failed' });
    }

    const text = (json.ParsedResults ?? [])
      .map((r: { ParsedText?: string }) => r.ParsedText ?? '')
      .join('\n');

    return reply(200, { text });
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
    return reply(504, { error: timedOut ? 'OCR timed out' : String(e) });
  }
});
