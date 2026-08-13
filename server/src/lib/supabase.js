import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.warn(
    '[supabase] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set. ' +
      'Copy server/.env.example to server/.env and fill them in.'
  );
}

// Service-role client: only ever used server-side. It bypasses RLS, which is
// fine here because this Express API is the sole gatekeeper to the database —
// the browser never talks to Supabase directly.
//
// realtime.transport: the supabase-js client initializes a realtime/websocket
// client eagerly even though we never use realtime subscriptions in this
// app. On Node 20 and below (no built-in global WebSocket), that eager init
// throws. Passing the `ws` package as the transport avoids the crash. On
// Node 22+ this is unnecessary but harmless.
export const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false },
  realtime: { transport: WebSocket },
});

