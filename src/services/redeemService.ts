import { getSupabaseClient } from './supabaseService';
import { User } from '../types';



/**
 * Redeem code error types
 */
export type RedeemErrorCode =
  | 'INVALID_CODE'
  | 'DISABLED_CODE'
  | 'ALREADY_REDEEMED'
  | 'EXPIRED_CODE'
  | 'NOT_AUTHENTICATED'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export interface RedeemResponse {
  ok: boolean;
  error_code?: RedeemErrorCode;
  message?: string;
  membership?: {
    is_member: boolean;
    member_via_redeem: boolean;
  };
}

const REDEEM_ERROR_CODES = new Set<RedeemErrorCode>([
  'INVALID_CODE',
  'DISABLED_CODE',
  'ALREADY_REDEEMED',
  'EXPIRED_CODE',
  'NOT_AUTHENTICATED',
  'NETWORK_ERROR',
  'UNKNOWN_ERROR',
]);

const toRedeemErrorCode = (value: unknown): RedeemErrorCode => (
  typeof value === 'string' && REDEEM_ERROR_CODES.has(value as RedeemErrorCode)
    ? value as RedeemErrorCode
    : 'UNKNOWN_ERROR'
);

/**
 * Redeem a code
 */
export async function redeemCode(user: User, code: string): Promise<RedeemResponse> {
  const client = getSupabaseClient();

  if (!client) {
    return {
      ok: false,
      error_code: 'NETWORK_ERROR',
      message: 'Service unavailable. Please try again later.',
    };
  }

  if (!user || !user.id) {
    return {
      ok: false,
      error_code: 'NOT_AUTHENTICATED',
      message: 'Please sign in to redeem a code.',
    };
  }

  try {
    const { data, error } = await client.rpc('redeem_code', {
      p_code: code.trim().toUpperCase(),
      p_user_id: user.id,
      p_email: user.email || null,
    });

    if (error) {
      console.error('[Redeem] Redemption service failed:', error);
      const message = error.message || '';
      const isMissingRpc = error.code === 'PGRST202'
        || (/redeem_code/i.test(message) && /not find|schema cache/i.test(message));

      return {
        ok: false,
        error_code: isMissingRpc ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR',
        message: isMissingRpc
          ? 'Redemption service is being updated. Please try again shortly.'
          : 'Unable to reach the redemption service. Please try again.',
      };
    }

    const result = data as Partial<RedeemResponse> | null;
    if (!result || typeof result.ok !== 'boolean') {
      console.error('[Redeem] Invalid response from redemption service:', data);
      return {
        ok: false,
        error_code: 'UNKNOWN_ERROR',
        message: 'The redemption service returned an invalid response. Please try again.',
      };
    }

    if (!result.ok) {
      return {
        ok: false,
        error_code: toRedeemErrorCode(result.error_code),
        message: result.message || 'Failed to redeem code. Please try again.',
      };
    }

    return {
      ok: true,
      membership: {
        is_member: true,
        member_via_redeem: true,
      },
    };
  } catch (error) {
    console.error('[Redeem] Error redeeming code:', error);
    return {
      ok: false,
      error_code: 'NETWORK_ERROR',
      message: 'Unable to reach the redemption service. Please try again.',
    };
  }
}

/**
 * Fetch user membership state
 */
export async function fetchUserMembership(userId: string): Promise<{
  isSubscribed: boolean;
  memberViaRedeem: boolean;
  membershipSince: string | null;
} | null> {
  const client = getSupabaseClient();

  if (!client) {
    return null;
  }

  try {
    const { data, error } = await client.rpc('get_redeem_membership', {
      p_user_id: userId,
    });

    if (error) {
      console.error('[Redeem] Membership service failed:', error);
      return null;
    }

    return {
      isSubscribed: data?.is_subscribed === true,
      memberViaRedeem: data?.member_via_redeem === true,
      membershipSince: typeof data?.membership_since === 'string' ? data.membership_since : null,
    };
  } catch (error) {
    console.error('[Redeem] Failed to fetch membership:', error);
    return null;
  }
}

/**
 * Fetch user settings (including redeem_enabled)
 */
export async function fetchUserSettings(userId: string): Promise<{
  redeemEnabled: boolean;
} | null> {
  const client = getSupabaseClient();

  // Fallback to localStorage if Supabase is not configured (for local testing)
  if (!client) {
    console.warn('[Redeem] Supabase not configured, checking localStorage fallback');
    try {
      const settingsKey = `user_settings_${userId}`;
      const stored = localStorage.getItem(settingsKey);
      if (stored) {
        const settings = JSON.parse(stored);
        return {
          redeemEnabled: settings.redeem_enabled !== false, // Default to true if null
        };
      }
      // No stored settings, return default
      return {
        redeemEnabled: true, // Default to enabled
      };
    } catch (error) {
      console.error('[Redeem] Failed to read from localStorage:', error);
      return {
        redeemEnabled: true, // Default to enabled
      };
    }
  }

  try {
    const { data: list, error } = await client
      .from('user_settings')
      .select('redeem_enabled')
      .eq('user_id', userId)
      .limit(1);

    if (error) {
      throw error;
    }

    const data = list && list.length > 0 ? list[0] : null;

    if (!data) {
      // No settings record, check localStorage fallback
      try {
        const settingsKey = `user_settings_${userId}`;
        const stored = localStorage.getItem(settingsKey);
        if (stored) {
          const settings = JSON.parse(stored);
          return {
            redeemEnabled: settings.redeem_enabled !== false,
          };
        }
      } catch (localError) {
        console.warn('[Redeem] localStorage fallback failed:', localError);
      }
      // Return defaults
      return {
        redeemEnabled: true, // Default to enabled
      };
    }

    return {
      redeemEnabled: data.redeem_enabled !== false, // Default to true if null
    };
  } catch (error) {
    console.error('[Redeem] Failed to fetch settings:', error);
    // Fallback to localStorage
    try {
      const settingsKey = `user_settings_${userId}`;
      const stored = localStorage.getItem(settingsKey);
      if (stored) {
        const settings = JSON.parse(stored);
        return {
          redeemEnabled: settings.redeem_enabled !== false,
        };
      }
    } catch (localError) {
      console.warn('[Redeem] localStorage fallback failed:', localError);
    }
    // Return defaults
    return {
      redeemEnabled: true, // Default to enabled
    };
  }
}

/**
 * Toggle redeem feature for user
 */
export async function toggleRedeemFeature(
  userId: string,
  redeemEnabled: boolean
): Promise<boolean> {
  const client = getSupabaseClient();

  // Fallback to localStorage if Supabase is not configured (for local testing)
  if (!client) {
    console.warn('[Redeem] Supabase not configured, using localStorage fallback');
    try {
      const settingsKey = `user_settings_${userId}`;
      const settings = {
        redeem_enabled: redeemEnabled,
        updated_at: new Date().toISOString(),
      };
      localStorage.setItem(settingsKey, JSON.stringify(settings));
      console.log('[Redeem] Settings saved to localStorage:', settings);
      return true;
    } catch (error) {
      console.error('[Redeem] Failed to save to localStorage:', error);
      return false;
    }
  }

  try {
    const { error } = await client
      .from('user_settings')
      .upsert({
        user_id: userId,
        redeem_enabled: redeemEnabled,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: 'user_id',
      });

    if (error) {
      console.error('[Redeem] Failed to update settings:', error);
      // Fallback to localStorage on error
      try {
        const settingsKey = `user_settings_${userId}`;
        const settings = {
          redeem_enabled: redeemEnabled,
          updated_at: new Date().toISOString(),
        };
        localStorage.setItem(settingsKey, JSON.stringify(settings));
        console.log('[Redeem] Fallback: Settings saved to localStorage');
        return true;
      } catch (localError) {
        console.error('[Redeem] Fallback to localStorage also failed:', localError);
        return false;
      }
    }

    console.log('[Redeem] Settings updated successfully in Supabase');
    return true;
  } catch (error) {
    console.error('[Redeem] Error toggling redeem feature:', error);
    // Fallback to localStorage on exception
    try {
      const settingsKey = `user_settings_${userId}`;
      const settings = {
        redeem_enabled: redeemEnabled,
        updated_at: new Date().toISOString(),
      };
      localStorage.setItem(settingsKey, JSON.stringify(settings));
      console.log('[Redeem] Fallback: Settings saved to localStorage after exception');
      return true;
    } catch (localError) {
      console.error('[Redeem] Fallback to localStorage also failed:', localError);
      return false;
    }
  }
}
