import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, './.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const isUsableEnv = (val) => {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !trimmed.includes('your-project') && !trimmed.includes('your-') && !trimmed.includes('placeholder');
};

const supabaseUrl = isUsableEnv(process.env.SUPABASE_URL)
  ? process.env.SUPABASE_URL.trim()
  : isUsableEnv(process.env.VITE_SUPABASE_URL)
    ? process.env.VITE_SUPABASE_URL.trim()
    : 'https://placeholder.supabase.co';

const supabaseSecretKey = isUsableEnv(process.env.SUPABASE_SECRET_KEY)
  ? process.env.SUPABASE_SECRET_KEY.trim()
  : isUsableEnv(process.env.VITE_SUPABASE_PUBLISHABLE_KEY)
    ? process.env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
    : 'placeholder';

const supabasePublishableKey = isUsableEnv(process.env.VITE_SUPABASE_PUBLISHABLE_KEY)
  ? process.env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
  : isUsableEnv(process.env.SUPABASE_PUBLISHABLE_KEY)
    ? process.env.SUPABASE_PUBLISHABLE_KEY.trim()
    : supabaseSecretKey;

// Create Supabase Admin client using Service Role / Secret key
export const supabaseAdmin = createClient(supabaseUrl, supabaseSecretKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

// Create user-authenticated client passing user token for RLS (uses publishable/anon key, never secret key)
export const getSupabaseClientForUser = (token) => {
  if (!token) {
    return createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
  }
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
};

