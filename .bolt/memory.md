# Project memory

## Product intent & audience

- **„Авджии МТ"** — mobile-first PWA for a hunting association with multiple groups (multi-tenant); installable on Android/iPhone home screens.
- Audience: non-technical club members; one-handed mobile use. All UI copy in **Bulgarian** (Cyrillic).
- **Public demo mode** so visitors can try the app without registering.

## Brand personality & voice

- Practical, outdoorsy, friendly; direct functional labels, no marketing language.
- Legal pages (privacy/terms) in simple plain Bulgarian for non-technical members.

## Visual design & UX direction

- Forest/outdoor aesthetic, warm greens + earthy accents; mobile-first, large tap targets, bottom nav four tabs: **Календар**, **Мерии**, **Разпределение**, **Профил**.
- Header shows user's group name as badge; demo banner sits above (not under) the header.
- Icons via `lucide-react`; **`Deer` icon does not exist** — use `PawPrint` or similar; app icon is a colored deer. Notifications: colored deer `icon`, monochrome badge PNG 96×96 `badge`.
- Calendar: monthly view with colored event dots + „Предстоящи събития" list.
- Attendance: „Идвам" / „Не идвам", changeable anytime; three lists with counts built from **current event's answers only, one row per person**; unanswered anonymous visitors hidden; answered anonymous users shown as **„Гост"**.
- Event fields: type (Хранене / Лов / Друго), date, time, „сбор", linked мерия, notes — **time + place shown prominently** on card, event page, and Thursday notification.
- **Weather card** (Open-Meteo): temp + wind at meeting hour (hourly), day min/max, wind in Bulgarian compass letters („СИ") + km/h, precipitation %, „Мъгла" when hourly visibility < 1000 m, sunrise/sunset; >16 days ahead → „Прогнозата ще се появи по-късно"; on failure show **actual error text in grey**; footer „Източник: Open-Meteo".
- Auth: passwordless email OTP — 10-digit code, paste support, auto-submit, 60s resend, name prompt for new users, then invite-code screen. Code length is a single constant in the login screen.
- Профил: invite code for group admins (copy + regenerate), association-admin badge, admin rotation controls, „Сбор по подразбиране" (group default meeting time/place, admin-editable), small „Отвори демото" link (association admins only, opens demo as separate session).
- **„Групи" section in Профил** (association admins only): lists all real groups with member count + invite code; expandable member list with one-tap group-admin promote/demote; **„Нова група"** form (name → create; random 8-char invite code, no starting position yet).
- **Header group switcher** (association admins only, appears when >1 real group): group badge becomes dropdown; switching changes Календар, attendance, and viewed group's data; choice remembered.
- „Допълнителен излет" modal in Календар for group admins: date, meria, meeting time.
- **Разпределение** tab: week browsing, Събота/Неделя cards showing each group's hunting-ground pair; only groups with a set starting position shown.
- **Public pages**: `/privacy` and `/terms`, forest styling, „Към приложението" back button; legal links at bottom of login screen.
- **Demo mode UX**: login button „Разгледай демо (без регистрация)" → anonymous sign-in, skips name/invite screens. Banner „Демо режим – данните са измислени" with „Изход", always on top. Admin/edit UI and push toggle hidden for demo users.
- **Error display pattern**: primary failure message plus real server error (code + text) in small grey text below.

## Decisions, constraints & rationale

- Stack: Vite + React + Tailwind + Lucide React + Supabase. `@/` path alias; no extra UI/icon packages. Deferred: maps, offline mode.
- **Multi-tenant**: `groups` table (id, name, invite_code, is_demo, default_meeting_time, default_meeting_place). Roles: association admin + per-group admin/member. Authorization via **RLS server-side**; helpers in a private schema.
- **Group management (new)**: association admins list real groups (demo excluded everywhere), create groups via `create_group` rpc, manage group-admin roles, view/edit events in **any** group via viewedGroup context — but can answer „Идвам/Не идвам" **only in own group**. Regular members see only their own group. Cross-group visibility enforced in RLS; verified with real signed-in test users (non-admin denied).
- Default meeting time/place set once by group admin; cascades to all future non-manually-edited events. Снайперисти МТ defaults: **07:30 at „Новата къща"**. Per-event override possible.
- **Weather**: Open-Meteo (no key), fixed coords (42.0, 27.53) for all events, 1-hour client cache. Hourly params `temperature_2m,precipitation_probability,visibility,wind_speed_10m,wind_direction_10m`, `wind_speed_unit=kmh`, `timezone=Europe/Sofia`, `forecast_days=16`. **`fog_probability` is invalid → HTTP 400**; fog from hourly visibility. Thursday notification includes a short weather line.
- **Demo isolation (critical, enforced in RLS)**: real users never see demo data; demo users see only demo data; `send-push` skips demo. Demo group „Демо дружинка" `is_demo=true`, 6 demo grounds, 8 fake members (~18 answers, real anonymous auth.users), 8 events over next 4 weekends. Nightly reset safe.
- **Nightly 03:20 cron**: reset demo answers + regenerate events; delete anonymous demo users >7 days old. Rotation, Thu/Fri notifications, statistics ignore demo group.
- **Мерии** are association-wide: all view, association admins CRUD.
- OTP chosen over magic links (PWA installs open links in browser); email template manual copy-paste HTML in Supabase Dashboard; built-in email limited 2/hour.
- **Rotation system**: 12 grounds, fixed cycle of 6 weekend pairs. Season 03.10.2026–10.01.2027; association admins create seasons yearly. Снайперисти МТ starts at pair 5 on 03.10.2026. Auto-generates Лов events Sat/Sun with group defaults; cycle shift recalculates future events ±1; manually edited/answered events preserved.
- **Push**: `send-push` uses `Urgency: high`, TTL 24h; SW `showNotification` with vibrate [300,100,300], requireInteraction, renotify, tag `event-<id>`.
- **RLS — no recursion**: policies never query the table they protect; use SECURITY DEFINER helpers in a private schema; GRANT EXECUTE to authenticated. Watch that `stable` SQL wrappers can swallow exceptions (caused a leak, fixed).
- **RLS testing**: `execute_sql` bypasses RLS; test only via real HTTP with real user tokens (owner account: gtpatronov@gmail.com, association admin, Снайперисти МТ — current invite code **F2E77201**).
- **RPC discipline (critical)**: pass all ids explicitly as rpc params — never source from objects with possibly-missing fields; never call an rpc when a required id is missing — show an error instead. After DB function signature changes: `NOTIFY pgrst, 'reload schema'`. Test rpc calls can mutate real data — restore state after.
- Privacy page data list (canonical): name, email, group & role, attendance answers, push subscription/device identifier; deletion via gtpatronov@gmail.com.
- Migration hygiene: revoke EXECUTE on group-check helpers from authenticated; add columns before backfill; migration order matters.
- SW caching: users may need one online open/close to refresh after notification-behavior changes.

## Open questions & assumptions

- Whether high-priority + requireInteraction fully resolves lock-screen wake on Xiaomi — awaiting real-device confirmation.
- Admin provisioning for future association admins: no invite/transfer mechanism yet (group-admin promotion within a group now exists).
- No mechanism to switch groups after joining — assumed intentional.
- Event capacity, reminders, recurrence — unrequested; not built.