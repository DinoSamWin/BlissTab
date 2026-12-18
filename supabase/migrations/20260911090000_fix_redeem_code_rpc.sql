-- Redeem codes are intentionally hidden from anon/authenticated clients by RLS.
-- These narrowly-scoped SECURITY DEFINER functions are the only public path for
-- redeeming a one-time code and reading the resulting membership state.

BEGIN;

CREATE OR REPLACE FUNCTION public.redeem_code(
  p_code TEXT,
  p_user_id TEXT,
  p_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code public.redeem_codes%ROWTYPE;
  v_normalized_code TEXT := upper(trim(coalesce(p_code, '')));
  v_user_id TEXT := trim(coalesce(p_user_id, ''));
  v_email TEXT := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_normalized_code = '' OR length(v_normalized_code) > 128 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CODE',
      'message', 'Invalid code. Please check and try again.'
    );
  END IF;

  IF v_user_id = '' OR length(v_user_id) > 256 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_AUTHENTICATED',
      'message', 'Please sign in to redeem a code.'
    );
  END IF;

  -- Serialize redemption attempts for the same code so two clients cannot win.
  SELECT *
    INTO v_code
    FROM public.redeem_codes
   WHERE code = v_normalized_code
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CODE',
      'message', 'Invalid code. Please check and try again.'
    );
  END IF;

  IF v_code.status <> 'enabled' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'DISABLED_CODE',
      'message', 'This code has been disabled.'
    );
  END IF;

  IF v_code.expires_at IS NOT NULL AND v_code.expires_at < v_now THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'EXPIRED_CODE',
      'message', 'This code has expired.'
    );
  END IF;

  IF v_code.redeemed_at IS NOT NULL AND v_code.redeemed_by_user_id IS DISTINCT FROM v_user_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_REDEEMED',
      'message', 'This code has already been redeemed.'
    );
  END IF;

  -- A retry by the same user is idempotent. This also repairs membership rows
  -- if an older client marked the code before its separate membership write failed.
  IF v_code.redeemed_at IS NULL THEN
    UPDATE public.redeem_codes
       SET redeemed_at = v_now,
           redeemed_by_user_id = v_user_id,
           redeemed_by_email = v_email
     WHERE id = v_code.id;
  END IF;

  INSERT INTO public.user_membership (
    user_id,
    email,
    is_subscribed,
    member_via_redeem,
    redeem_code_id,
    membership_since,
    updated_at
  )
  VALUES (
    v_user_id,
    v_email,
    false,
    true,
    v_code.id,
    coalesce(v_code.redeemed_at, v_now),
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE
    SET email = coalesce(EXCLUDED.email, public.user_membership.email),
        member_via_redeem = true,
        redeem_code_id = EXCLUDED.redeem_code_id,
        membership_since = coalesce(public.user_membership.membership_since, EXCLUDED.membership_since),
        updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object(
    'ok', true,
    'membership', jsonb_build_object(
      'is_member', true,
      'member_via_redeem', true,
      'membership_since', coalesce(v_code.redeemed_at, v_now)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_redeem_membership(p_user_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'is_subscribed', coalesce(m.is_subscribed, false),
    'member_via_redeem', coalesce(m.member_via_redeem, false),
    'membership_since', m.membership_since
  )
  FROM (SELECT trim(coalesce(p_user_id, '')) AS user_id) AS input
  LEFT JOIN public.user_membership AS m ON m.user_id = input.user_id;
$$;

REVOKE ALL ON FUNCTION public.redeem_code(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_redeem_membership(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.redeem_code(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_redeem_membership(TEXT) TO anon, authenticated;

COMMIT;
