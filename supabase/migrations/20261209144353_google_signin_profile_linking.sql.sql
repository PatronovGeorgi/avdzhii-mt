/*
# Google sign-in fallback: duplicate email inherits the existing profile's role

1. Plain-English explanation
   - The app now offers "Вход с Google". When someone signs in with Google
     using an email that already has an account (e.g. the admin's
     gtpatronov@gmail.com), it must be THE SAME user — same profile, same
     roles, same group.
   - The best case is handled by the auth server's "Automatic linking"
     setting: Google attaches to the EXISTING user, so nothing changes here.
   - This migration makes the signup trigger a safety net: IF the auth
     server still creates a second user for the same email (linking
     disabled), the new user's profile copies the existing profile's role,
     group and association-admin flag — so the person keeps the same
     rights no matter which login method they use.

2. Changes
   - handle_new_user(): on duplicate email, insert a profile for the new
     user that mirrors the existing profile (role, group_id,
     is_association_admin) instead of defaulting to plain member.

3. Security
   - Matching is by exact lowercased email; no role or group is ever read
     from user-editable metadata. A random Gmail account cannot claim the
     admin's rights — only the account with the SAME email address.

4. Important notes
   - The authoritative setup is in the Dashboard: enable the Google
     provider, and keep "Automatic linking" enabled so the SAME user
     record is reused. This trigger only covers the fallback.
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
  order by created_at asc
  limit 1;

  if v_existing.id is not null then
    -- Same person, second login method (e.g. Google) and the auth server
    -- created a new user record: mirror the original profile's rights.
    insert into public.profiles (id, email, full_name, role, group_id, is_association_admin)
    values (
      new.id,
      coalesce(new.email, ''),
      coalesce(new.raw_user_meta_data ->> 'full_name', v_existing.full_name),
      v_existing.role,
      v_existing.group_id,
      v_existing.is_association_admin
    );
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