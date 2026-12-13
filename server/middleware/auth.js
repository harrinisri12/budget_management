import { supabaseAdmin, getSupabaseClientForUser } from '../supabaseClient.js';

export const authenticateUser = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized: Access token is missing or malformed.'
      });
    }

    const token = authHeader.split(' ')[1];
    req.token = token;

    const userClient = getSupabaseClientForUser(token);

    // Validate token once against Supabase Auth
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authData?.user) {
      const msg = authError?.message || 'No user returned';
      if (!/auth session missing/i.test(msg)) {
        console.warn('Auth token verification failed:', msg);
      }
      return res.status(401).json({
        success: false,
        error: 'Unauthorized: Invalid or expired session token. Please log out and sign in again.'
      });
    }

    const user = authData.user;
    req.supabase = userClient;

    // Load actual profile from public.profiles using authenticated client
    let { data: profile, error: profileError } = await userClient
      .from('profiles')
      .select('*, departments(id, name, code)')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile) {
      // Fallback: try querying without departments join in case department_id is null
      const { data: plainProfile } = await userClient
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      if (plainProfile) {
        profile = plainProfile;
      }
    }

    if (profileError && !profile) {
      console.error('Error fetching user profile in auth middleware:', profileError.message);
      return res.status(500).json({
        success: false,
        error: 'Database error verifying user profile.'
      });
    }

    if (!profile) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: No profile record associated with this account.'
      });
    }

    req.user = user;
    req.profile = profile;

    next();
  } catch (err) {
    console.error('Authentication middleware error:', err);
    return res.status(500).json({
      success: false,
      error: 'Internal authentication error.'
    });
  }
};
