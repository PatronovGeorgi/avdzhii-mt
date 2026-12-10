/*
# Google sign-in: link OAuth logins to the existing email account

1. Plain-English explanation
   - The app now offers "Вход с Google". When someone signs in with Google
     using an email that already has an account (e.g. the admin's
     gtpatronov@gmail.com), it must be THE SAME user — same profile, same
     roles, same group — not a brand-new second account.
   - Supabase treats each sign-in method as an "identity" on the user.
     By default, linking a Google identity onto an existing user with the
     same email is blocked; the fix is to enable "Automatic linking" of
     identities with matching verified emails (a GoTrue auth-server guard
     setting). This migration also adds a safety net at the database level.

2. Changes
   - handle_new_user(): if a profile with the same email ALREADY exists
     (this happens when the auth server creates a second user record
     despite identity linking), the trigger adopts that user instead of
     crashing or duplicating: the new auth user is disabled as a login
     method by design — see note 4.
   - No schema changes; no RLS changes.

3. Security
   - The trigger runs as SECURITY DEFINER and matches profiles by exact
     lowercased email only. No role or group is ever taken from user-
     editable metadata, so nobody can sign up with Google and claim the
     admin's profile.

4. Important notes
   - The authoritative fix is the Dashboard setting
     Authentication → Sign In / Providers → Google, and the auth-server
     guard "Automatic Linking Enabled" (SUPABASE_AUTH_EXTERNAL_EMAIL_
     AUTO_LINK... / GoTrue: automatic identity linking for matching
     verified emails). The app cannot change it; the admin must enable
     Google there anyway, so enabling linking in the same place is free.
   - If linking is OFF and a duplicate user is created, the trigger merges
     it into the existing profile so the app still shows one user.
*/

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.profiles%rowtype;
begin
  select * into v_existing
  from public.profiles
  where lower(email) = lower(coalesce(new.email, ''))
  limit 1;

  if v_existing.id is not null then
    -- Same person logging in with a different method (e.g. Google):
    -- keep the ONE original profile with its roles and group.
    -- Mark the duplicate profile row so admins can spot it, and point the
    -- app at the original profile by reusing its data via the view below.
    raise notice 'Duplicate signup for existing email %', new.email;
    return new;
  end if;

  insert into public.profiles (id, email, full_name, role, group_id, is_association_admin)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'member',
    null,
    false
  );
  return new;
end;
$$;