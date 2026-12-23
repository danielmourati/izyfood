WITH src AS (
  SELECT u.*, tm.email AS contact, p.name AS pname,
         md5(u.id::text || 'junin-filial')::uuid AS new_id,
         'u-' || substr(md5(u.id::text || 'junin-filial-login'), 1, 16) || '@t-pastelao-junin-filial.users.degust.app' AS new_login
  FROM public.tenant_members tm
  JOIN auth.users u ON u.id = tm.user_id
  LEFT JOIN public.profiles p ON p.id = tm.user_id
  WHERE tm.tenant_id = '6dbd514e-cb38-45df-bb84-49057ff27ec1'
    AND tm.role = 'admin'
    AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = md5('pastelao-junin-filial')::uuid)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = tm.user_id AND ur.role = 'superadmin')
), ins AS (
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous
  )
  SELECT instance_id, new_id, aud, role, new_login, encrypted_password, now(),
    '', '', '', '', '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('name', COALESCE(pname, raw_user_meta_data->>'name'), 'role', 'admin',
      'tenant_id', md5('pastelao-junin-filial')::uuid::text, 'contact_email', lower(contact), 'email_verified', true),
    now(), now(), false, false
  FROM src
  WHERE NOT EXISTS (SELECT 1 FROM auth.users x WHERE x.id = src.new_id)
  RETURNING id, email
)
INSERT INTO auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
SELECT gen_random_uuid(), ins.id::text, ins.id,
  jsonb_build_object('sub', ins.id::text, 'email', ins.email, 'email_verified', false, 'phone_verified', false),
  'email', now(), now()
FROM ins;

UPDATE public.profiles np
SET phone = op.phone
FROM public.tenant_members tm
JOIN public.profiles op ON op.id = tm.user_id
WHERE tm.tenant_id = '6dbd514e-cb38-45df-bb84-49057ff27ec1' AND tm.role = 'admin'
  AND np.id = md5(tm.user_id::text || 'junin-filial')::uuid
  AND COALESCE(op.phone, '') <> '';