import { useEffect, useState, type FormEvent } from 'react';
import {
  LogOut,
  BadgeCheck,
  UserRound,
  Bell,
  BellOff,
  Info,
  Users,
  RefreshCw,
  CalendarDays,
  TentTree,
  MapPin,
  Plus,
  ShieldCheck,
  ScrollText,
  Clock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import useProfiles, { profileName } from '@/hooks/useProfiles';
import { targetWeekend } from '@/lib/weekend';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  pushSupport,
  enableNotifications,
  disableNotifications,
  notificationsGranted,
  getExistingSubscription,
} from '@/lib/push';

const WEEKDAYS = [
  { value: 1, label: 'Понеделник' },
  { value: 2, label: 'Вторник' },
  { value: 3, label: 'Сряда' },
  { value: 4, label: 'Четвъртък' },
  { value: 5, label: 'Петък' },
  { value: 6, label: 'Събота' },
  { value: 0, label: 'Неделя' },
];

const TYPE_LABELS: Record<string, string> = {
  weekend: 'Уикенд',
  reminder: 'Напомняне',
  single: 'Събитие',
  extra: 'Допълнителен излет',
  test: 'Пробно',
};

// Announcement/reminder times are whole hours only (scheduling compares
// hours, never minutes).
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

export default function ProfileScreen() {
  const { profile, group, reloadProfile, viewedGroup } = useAuth();
  // Group-specific sections follow the header switcher (association admins).
  const activeGroup = viewedGroup ?? group;
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const [pushBusy, setPushBusy] = useState(false);
  const [pushState, setPushState] = useState<'loading' | 'on' | 'off'>('loading');
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushErrorDetail, setPushErrorDetail] = useState<string | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeErrorDetail, setCodeErrorDetail] = useState<string | null>(null);
  const [startPosition, setStartPosition] = useState<number | null>(null);
  const [rotBusy, setRotBusy] = useState(false);
  const [shiftDate, setShiftDate] = useState('');
  const [shiftResult, setShiftResult] = useState<string | null>(null);
  const [meetTime, setMeetTime] = useState('');
  const [meetPoint, setMeetPoint] = useState('');
  const [meetBusy, setMeetBusy] = useState(false);
  const [meetResult, setMeetResult] = useState<string | null>(null);

  // Notification schedules (group admins / assoc admins via switcher)
  const [annWeekday, setAnnWeekday] = useState<number>(4);
  const [annTime, setAnnTime] = useState('08:00');
  const [remWeekday, setRemWeekday] = useState<number>(5);
  const [remTime, setRemTime] = useState('08:00');
  const [schedBusy, setSchedBusy] = useState(false);
  const [schedResult, setSchedResult] = useState<string | null>(null);
  const [sendNowBusy, setSendNowBusy] = useState(false);
  const [sendNowResult, setSendNowResult] = useState<string | null>(null);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  // Test panel (app owner only)
  const [testKind, setTestKind] = useState<'weekend' | 'reminder'>('weekend');
  const [testRecipients, setTestRecipients] = useState<'self' | 'group'>('self');
  const [testSaturday, setTestSaturday] = useState('');
  const [testWhen, setTestWhen] = useState<'now' | string>('now');
  const [testConfirm, setTestConfirm] = useState<null | { count: number }>(null);
  const [testPanelError, setTestPanelError] = useState<string | null>(null);
  const [pendingTests, setPendingTests] = useState<
    { id: string; kind: string; recipients: string; group_id: string; saturday: string; send_at: string }[]
  >([]);

  // Notification log (app owner only)
  const isAppOwner = !!profile?.is_app_owner;
  const [notifLog, setNotifLog] = useState<
    {
      id: string;
      sent_at: string;
      type: string;
      status: string;
      error: string | null;
      group_id: string | null;
      user_id: string | null;
      endpoint: string | null;
    }[]
  >([]);
  const [notifLogLoading, setNotifLogLoading] = useState(false);
  const [notifLogError, setNotifLogError] = useState<string | null>(null);

  // Groups management (association admins)
  const profiles = useProfiles();
  const [groupsList, setGroupsList] = useState<
    { id: string; name: string; invite_code: string; member_count: number }[]
  >([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupsErrorDetail, setGroupsErrorDetail] = useState<string | null>(null);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupBusy, setNewGroupBusy] = useState(false);
  const [newGroupResult, setNewGroupResult] = useState<string | null>(null);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [adminBusyId, setAdminBusyId] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  useEffect(() => {
    setInviteCode(null);
    setStartPosition(null);
    setMeetTime('');
    setMeetPoint('');
    setMeetResult(null);
    setShiftResult(null);
    setSchedResult(null);
    if (activeGroup) {
      supabase
        .from('groups')
        .select('start_position, default_meeting_time, default_meeting_point, invite_code, announcement_weekday, announcement_time, reminder_weekday, reminder_time')
        .eq('id', activeGroup.id)
        .maybeSingle()
        .then(({ data }) => {
          if (!data) return;
          setInviteCode(data.invite_code);
          if (data.start_position) setStartPosition(data.start_position);
          if (data.default_meeting_time) setMeetTime(data.default_meeting_time.slice(0, 5));
          if (data.default_meeting_point) setMeetPoint(data.default_meeting_point);
          if (data.announcement_weekday !== null) setAnnWeekday(data.announcement_weekday);
          if (data.announcement_time) setAnnTime(data.announcement_time.slice(0, 5));
          if (data.reminder_weekday !== null) setRemWeekday(data.reminder_weekday);
          if (data.reminder_time) setRemTime(data.reminder_time.slice(0, 5));
        });
    }
  }, [activeGroup?.id]);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
  }, [profile?.full_name]);

  const loadGroups = async () => {
    setGroupsLoading(true);
    setGroupsError(null);
    setGroupsErrorDetail(null);
    const { data, error } = await supabase.rpc('list_groups');
    setGroupsLoading(false);
    if (error) {
      setGroupsError('Не успяха да се заредят групите.');
      setGroupsErrorDetail([error.code, error.message].filter(Boolean).join(' ') || null);
      return;
    }
    setGroupsList((data as typeof groupsList) ?? []);
  };

  const isAssocAdmin = !!profile?.is_association_admin && !profile?.is_demo;
  useEffect(() => {
    if (isAssocAdmin) loadGroups();
  }, [isAssocAdmin]);

  useEffect(() => {
    if (!isAppOwner) return;
    setNotifLogLoading(true);
    setNotifLogError(null);
    supabase
      .from('notification_log')
      .select('id, sent_at, type, status, error, group_id, user_id, endpoint')
      .order('sent_at', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (error) {
          setNotifLogError(
            [error.code, error.message].filter(Boolean).join(' ') || 'Грешка при зареждане.'
          );
          setNotifLog([]);
        } else {
          setNotifLog(data ?? []);
        }
        setNotifLogLoading(false);
      });
  }, [isAppOwner]);

  useEffect(() => {
    (async () => {
      const support = pushSupport();
      if (support === 'ios-not-installed') {
        setPushState('off');
        setShowIosHint(true);
        return;
      }
      const sub = await getExistingSubscription();
      setPushState(sub && notificationsGranted() ? 'on' : 'off');
    })();
  }, []);

  const togglePush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushErrorDetail(null);
    if (pushState === 'on') {
      const res = await disableNotifications();
      if (res.ok) setPushState('off');
      else setPushError(res.error ?? null);
    } else {
      const res = await enableNotifications();
      if (res.ok) setPushState('on');
      else {
        setPushError(res.error ?? null);
        setPushErrorDetail(res.errorDetail ?? null);
      }
    }
    setPushBusy(false);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    await supabase
      .from('profiles')
      .update({ full_name: fullName.trim() })
      .eq('id', profile.id);
    await reloadProfile();
    setBusy(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (!profile) return null;

  const isDemo = profile.is_demo;
  const isAdmin = profile.role === 'admin' && !isDemo;
  // Association admins manage every viewed group's settings too.
  const canManageGroup = !isDemo && (isAdmin || !!profile.is_association_admin) && !!activeGroup;
  const roleLabel = profile.is_association_admin
    ? 'Администратор на сдружението'
    : isAdmin
      ? 'Администратор на групата'
      : 'Член на групата';

  const saveSchedules = async () => {
    if (!activeGroup?.id) return;
    setSchedBusy(true);
    setSchedResult(null);
    const { error } = await supabase
      .from('groups')
      .update({
        announcement_weekday: annWeekday,
        announcement_time: `${annTime}:00`,
        reminder_weekday: remWeekday,
        reminder_time: `${remTime}:00`,
      })
      .eq('id', activeGroup.id);
    setSchedBusy(false);
    if (error) {
      setSchedResult(
        'Не успя да се запази. ' +
          ([error.code, error.message].filter(Boolean).join(' ') || '')
      );
      return;
    }
    setSchedResult('Готово — графикът е запазен.');
  };

  // "Next announcement / reminder" preview: the next date the chosen
  // weekday+time actually comes up (Europe/Sofia); the weekend it targets
  // comes from the shared targetWeekend logic.
  const nextOccurrence = (weekday: number) => {
    const d = new Date();
    let add = (weekday - d.getDay() + 7) % 7;
    if (add === 0) add = 7; // "next" occurrence of the same weekday
    d.setDate(d.getDate() + add);
    return d;
  };
  const fmtDM = (d: Date) =>
    `${d.getDate()}.${d.getMonth() + 1}`;
  const toISO = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nextAnnouncement =
    activeGroup && annWeekday !== null
      ? `${WEEKDAYS.find((w) => w.value === annWeekday)?.label} ${fmtDM(nextOccurrence(annWeekday))} в ${annTime}`
      : null;
  const nextAnnouncementTarget = (() => {
    if (!nextAnnouncement) return null;
    return targetWeekend(toISO(nextOccurrence(annWeekday)))
      .map((d) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}`)
      .join('–');
  })();
  const nextReminder =
    activeGroup && remWeekday !== null
      ? `${WEEKDAYS.find((w) => w.value === remWeekday)?.label} ${fmtDM(nextOccurrence(remWeekday))} в ${remTime}`
      : null;
  // Same weekend the server would announce right now.
  const weekendTargetOfToday = targetWeekend(toISO(new Date()))
    .map((d) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}`)
    .join('–');

  const sendTestPush = async (override?: { recipients: 'self' | 'group' }) => {
    if (!activeGroup?.id) {
      setTestPanelError('Няма избрана група.');
      return;
    }
    if (!testSaturday) {
      setTestPanelError('Изберете събота за уикенда.');
      return;
    }
    setTestBusy(true);
    setTestPanelError(null);
    setTestResult(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setTestPanelError('Няма активна сесия.');
        return;
      }
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-push`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: 'test',
            groupId: activeGroup.id,
            kind: testKind,
            recipients: override?.recipients ?? testRecipients,
            saturday: testSaturday,
            sendAt: testWhen === 'now' ? undefined : testWhen,
          }),
        }
      );
      const body = await res.json();
      if (!res.ok) {
        setTestPanelError(body?.error ?? 'Грешка при изпращане.');
      } else if (body.scheduled) {
        setTestResult(`Насрочено за днес в ${testWhen} (местно време).`);
        await loadPendingTests();
      } else {
        const skipped = body.skipped ?? 0;
        setTestResult(
          `Изпратено до ${body.sent}, пропуснати ${skipped} (отговорили).`
        );
      }
    } catch {
      setTestPanelError('Грешка при изпращане.');
    } finally {
      setTestBusy(false);
      setTestConfirm(null);
    }
  };

  const loadPendingTests = async () => {
    const { data, error } = await supabase
      .from('test_pushes')
      .select('id, kind, recipients, group_id, saturday, send_at')
      .is('sent_at', null)
      .order('send_at');
    if (!error) setPendingTests((data ?? []) as typeof pendingTests);
  };

  const cancelPendingTest = async (id: string) => {
    await supabase.from('test_pushes').delete().eq('id', id);
    await loadPendingTests();
  };

  useEffect(() => {
    if (!isAppOwner) return;
    // Default weekend: the upcoming one (same logic as the server).
    const today = toISO(new Date());
    setTestSaturday(targetWeekend(today)[0]);
    loadPendingTests();
  }, [isAppOwner]);

  const sendWeekendNow = async () => {
    if (!activeGroup?.id) return;
    setSendNowBusy(true);
    setSendNowResult(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setSendNowResult('Няма активна сесия.');
        return;
      }
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-push`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ mode: 'weekend-now', groupId: activeGroup.id }),
        }
      );
      const body = await res.json();
      if (!res.ok) {
        setSendNowResult(body?.error ?? 'Грешка при изпращане.');
      } else if (body.sent > 0) {
        setSendNowResult(
          `Изпратени: ${body.sent}${body.removed ? `, премахнати: ${body.removed}` : ''}`
        );
      } else {
        setSendNowResult('Няма устройства с включени известия или няма събития за уикенда.');
      }
    } catch {
      setSendNowResult('Грешка при изпращане.');
    } finally {
      setSendNowBusy(false);
    }
  };

  const createGroup = async (e: FormEvent) => {
    e.preventDefault();
    setNewGroupBusy(true);
    setNewGroupResult(null);
    setGroupsError(null);
    setGroupsErrorDetail(null);
    const { data, error } = await supabase.rpc('create_group', {
      p_name: newGroupName.trim(),
    });
    setNewGroupBusy(false);
    if (error || !data) {
      setNewGroupResult(null);
      setGroupsError('Групата не се създаде.');
      setGroupsErrorDetail([error?.code, error?.message].filter(Boolean).join(' ') || null);
      return;
    }
    const res = data as { name: string; invite_code: string };
    setNewGroupResult(
      `Група „${res.name}“ е създадена. Код: ${res.invite_code}`
    );
    setNewGroupName('');
    setShowNewGroup(false);
    await loadGroups();
    await reloadProfile();
  };

  const toggleGroupAdmin = async (userId: string, makeAdmin: boolean) => {
    setAdminBusyId(userId);
    setAdminError(null);
    const { error } = await supabase.rpc('set_group_admin', {
      p_user_id: userId,
      p_is_admin: makeAdmin,
    });
    setAdminBusyId(null);
    if (error) {
      setAdminError(
        [error.code, error.message].filter(Boolean).join(' ') || 'Грешка.'
      );
      return;
    }
    await loadGroups();
  };

  const saveMeetingDefaults = async () => {
    if (!activeGroup?.id) return;
    if (!meetTime || !meetPoint.trim()) {
      setMeetResult('Попълнете и час, и място.');
      return;
    }
    setMeetBusy(true);
    setMeetResult(null);
    const { data, error } = await supabase.rpc('update_group_meeting_defaults', {
      p_group_id: activeGroup.id,
      p_time: meetTime,
      p_point: meetPoint.trim(),
    });
    setMeetBusy(false);
    if (error || !data) {
      setMeetResult('Не успя да се запази.');
      return;
    }
    const res = data as { updated: number };
    setMeetResult(
      `Готово. Обновени бъдещи събития: ${res.updated}.`
    );
    await reloadProfile();
  };

  const regenerateCode = async () => {
    if (!activeGroup?.id) {
      setCodeError('Няма група — не може да се генерира код.');
      return;
    }
    setCodeBusy(true);
    setCodeError(null);
    const { data, error } = await supabase.rpc('regenerate_invite_code', {
      p_group_id: activeGroup.id,
    });
    setCodeBusy(false);
    if (error || !data) {
      console.error('regenerate_invite_code failed:', error?.message);
      setCodeError('Не успя да се генерира нов код.');
      setCodeErrorDetail([error?.code, error?.message].filter(Boolean).join(' ') || null);
      return;
    }
    setInviteCode(data as string);
    await reloadProfile();
  };

  const applyRotation = async () => {
    if (!activeGroup?.id || startPosition === null) return;
    setRotBusy(true);
    const { error: upErr } = await supabase
      .from('groups')
      .update({ start_position: startPosition })
      .eq('id', activeGroup.id);
    if (upErr) {
      setRotBusy(false);
      setShiftResult('Не успя да се запази позицията.');
      return;
    }
    const { data: created, error: syncErr } = await supabase.rpc(
      'sync_rotation_events',
      { p_group_id: activeGroup.id }
    );
    setRotBusy(false);
    if (syncErr) {
      setShiftResult('Грешка при изчисляването на събитията.');
      return;
    }
    setShiftResult(
      `Готово. Създадени/обновени ротационни събития: ${created ?? 0}.`
    );
    await reloadProfile();
  };

  const shiftCycle = async (delta: number) => {
    if (!activeGroup?.id || !shiftDate) {
      setShiftResult('Изберете дата и проверете, че сте в група.');
      return;
    }
    setRotBusy(true);
    setShiftResult(null);
    const { data, error } = await supabase.rpc('shift_rotation', {
      p_group_id: activeGroup.id,
      p_from_date: shiftDate,
      p_delta: delta,
    });
    setRotBusy(false);
    if (error) {
      setShiftResult('Грешка при преместването на цикъла.');
      return;
    }
    const res = data as { deleted: number; kept: number };
    setShiftResult(
      `Готово. Пресметнати наново: ${res.deleted}. Запазени (редактирани или с отговори): ${res.kept}.`
    );
    await reloadProfile();
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-semibold text-forest-900">
        Профил
      </h1>

      <div className="flex items-center gap-4 rounded-3xl bg-forest-800 p-6 shadow-lg">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-forest-700">
          <UserRound className="h-8 w-8 text-cream-100" />
        </div>
        <div className="min-w-0">
          <p className="truncate font-display text-xl font-semibold text-cream-100">
            {profile.full_name || 'Без име'}
          </p>
          <p className="truncate text-sm text-forest-200">{profile.email}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isAdmin
                  ? 'bg-amber text-forest-950'
                  : 'bg-forest-600 text-cream-100'
              }`}
            >
              <BadgeCheck className="h-3.5 w-3.5" />
              {roleLabel}
            </span>
            {group && (
              <span className="inline-flex items-center gap-1 rounded-full bg-forest-500 px-2.5 py-0.5 text-xs font-semibold text-cream-100">
                <Users className="h-3.5 w-3.5" />
                {group.name}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Invite code (group admins and association admins) */}
      {canManageGroup && (
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
              <Users className="h-5 w-5 text-forest-700" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">Код за група – {activeGroup.name}</p>
              <p className="mt-0.5 text-sm text-stone-500">
                Нови членове се присъединяват към „{activeGroup.name}“ с този код.
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <span className="flex-1 rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 text-center text-lg font-bold tracking-widest text-forest-900">
              {inviteCode ?? activeGroup.invite_code}
            </span>
            <button
              onClick={() => {
                navigator.clipboard
                  ?.writeText(inviteCode ?? activeGroup.invite_code)
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                  .catch(() => {});
              }}
              className="rounded-2xl bg-stone-100 px-4 py-3 text-sm font-semibold text-stone-700 transition active:scale-95"
            >
              {copied ? 'Копирано' : 'Копирай'}
            </button>
          </div>
          <button
            onClick={regenerateCode}
            disabled={codeBusy}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-stone-100 py-3 text-sm font-semibold text-stone-700 transition active:scale-[0.98] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${codeBusy ? 'animate-spin' : ''}`} />
            Нов код (старият спира да работи)
          </button>
          {codeError && (
            <p className="mt-3 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
              {codeError}
              {codeErrorDetail && (
                <span className="mt-1.5 block text-xs text-stone-400">
                  {codeErrorDetail}
                </span>
              )}
            </p>
          )}
        </div>
      )}

      {/* Default meeting time/place (group admins) */}
      {canManageGroup && (
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
              <MapPin className="h-5 w-5 text-forest-700" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">Сбор по подразбиране – {activeGroup.name}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-stone-500">
                Час и място за събиране на новите събития. Промяната обновява
                и бъдещите нередактирани събития.
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-stone-700">Час</span>
                <input
                  type="time"
                  required
                  value={meetTime}
                  onChange={(e) => setMeetTime(e.target.value)}
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-stone-700">Място</span>
                <input
                  type="text"
                  required
                  value={meetPoint}
                  onChange={(e) => setMeetPoint(e.target.value)}
                  placeholder="напр. Новата къща"
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
                />
              </label>
            </div>
            <button
              onClick={saveMeetingDefaults}
              disabled={meetBusy}
              className="rounded-2xl bg-forest-700 py-3.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
            >
              {meetBusy ? 'Запазване...' : 'Запази сбора'}
            </button>
            {meetResult && (
              <p className="rounded-2xl bg-forest-50 border border-forest-100 px-4 py-2.5 text-sm text-forest-800">
                {meetResult}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Rotation settings (group admins) */}
      {canManageGroup && (
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
              <CalendarDays className="h-5 w-5 text-forest-700" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">Сезон и ротация – {activeGroup.name}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-stone-500">
                Начална позиция на „{activeGroup.name}“ в цикъла от 6 двойки мерии.
                Промяната изчислява събитията за сезона наново.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-stone-700">
                Начална позиция (1–6)
              </span>
              <select
                value={startPosition ?? ''}
                onChange={(e) => setStartPosition(Number(e.target.value))}
                className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
              >
                <option value="" disabled>
                  — Изберете —
                </option>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    Позиция {n}
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={applyRotation}
              disabled={rotBusy || startPosition === null}
              className="rounded-2xl bg-forest-700 py-3.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
            >
              {rotBusy ? 'Изчисляване...' : 'Запази и изчисли събитията'}
            </button>

            <div className="border-t border-stone-100 pt-3">
              <p className="mb-2 text-sm font-medium text-stone-700">
                Измести цикъла от дата
              </p>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  className="flex-1 rounded-2xl border border-stone-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-forest-500"
                />
                <button
                  onClick={() => shiftCycle(-1)}
                  disabled={rotBusy || !shiftDate}
                  className="rounded-2xl bg-stone-100 px-3 py-2.5 text-sm font-semibold text-stone-700 disabled:opacity-50"
                >
                  −1
                </button>
                <button
                  onClick={() => shiftCycle(1)}
                  disabled={rotBusy || !shiftDate}
                  className="rounded-2xl bg-stone-100 px-3 py-2.5 text-sm font-semibold text-stone-700 disabled:opacity-50"
                >
                  +1
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-stone-500">
                Пресмята всички ротационни събития от избраната дата напред.
                Редактираните или с отговори се запазват.
              </p>
              {shiftResult && (
                <p className="mt-2 rounded-2xl bg-forest-50 border border-forest-100 px-4 py-2.5 text-sm text-forest-800">
                  {shiftResult}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Notification schedules (group admins / assoc admins) */}
      {canManageGroup && (
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
              <Clock className="h-5 w-5 text-forest-700" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">
                Известия – {activeGroup.name}
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-stone-500">
                Кога да излизат уикендът и напомнянето за тази група
                (местно време). По подразбиране: четвъртък и петък в 08:00.
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-4">
            {nextAnnouncement && nextReminder && (
              <div className="rounded-2xl bg-forest-50 border border-forest-100 px-4 py-3">
                <p className="text-sm font-medium text-forest-900">
                  Следваща обява: {nextAnnouncement} – за уикенда {nextAnnouncementTarget}
                </p>
                <p className="mt-1 text-sm font-medium text-forest-900">
                  Следващо напомняне: {nextReminder}
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-stone-700">
                  Уикенд съобщение – ден
                </span>
                <select
                  value={annWeekday}
                  onChange={(e) => setAnnWeekday(Number(e.target.value))}
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                >
                  {WEEKDAYS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-stone-700">Час</span>
                <select
                  value={annTime}
                  onChange={(e) => setAnnTime(e.target.value)}
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-stone-700">
                  Напомняне – ден
                </span>
                <select
                  value={remWeekday}
                  onChange={(e) => setRemWeekday(Number(e.target.value))}
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                >
                  {WEEKDAYS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-stone-700">Час</span>
                <select
                  value={remTime}
                  onChange={(e) => setRemTime(e.target.value)}
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              onClick={saveSchedules}
              disabled={schedBusy}
              className="rounded-2xl bg-forest-700 py-3.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
            >
              {schedBusy ? 'Запазване...' : 'Запази графиката'}
            </button>
            {schedResult && (
              <p className="rounded-2xl bg-forest-50 border border-forest-100 px-4 py-2.5 text-sm text-forest-800">
                {schedResult}
              </p>
            )}
            <div className="border-t border-stone-100 pt-3">
              <button
                onClick={sendWeekendNow}
                disabled={sendNowBusy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber/15 py-3.5 text-sm font-semibold text-amber-dark transition active:scale-[0.98] disabled:opacity-60"
              >
                <Bell className={`h-4 w-4 ${sendNowBusy ? 'animate-pulse' : ''}`} />
                {sendNowBusy ? 'Изпращане...' : 'Изпрати обявата за уикенда сега'}
              </button>
              <p className="mt-2 text-xs text-stone-500">
                Изпраща истинската обява за уикенда {weekendTargetOfToday}
                към членовете на „{activeGroup.name}“ — същата, която бихте
                получили по графиката.
              </p>
              {sendNowResult && (
                <p className="mt-2 rounded-2xl bg-forest-50 border border-forest-100 px-4 py-2.5 text-sm text-forest-800">
                  {sendNowResult}
                </p>
              )}
              {isAppOwner && (
                <div className="mt-3 border-t border-stone-100 pt-3">
                  <p className="font-semibold text-stone-900">Пробни известия</p>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-sm font-medium text-stone-700">Тип</span>
                      <select
                        value={testKind}
                        onChange={(e) => setTestKind(e.target.value as 'weekend' | 'reminder')}
                        className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                      >
                        <option value="weekend">Обява (четвъртък)</option>
                        <option value="reminder">Напомняне (петък)</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-sm font-medium text-stone-700">Получатели</span>
                      <select
                        value={testRecipients}
                        onChange={(e) => setTestRecipients(e.target.value as 'self' | 'group')}
                        className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                      >
                        <option value="self">Само до мен</option>
                        <option value="group">До цялата група</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-sm font-medium text-stone-700">Уикенд (събота)</span>
                      <input
                        type="date"
                        value={testSaturday}
                        onChange={(e) => setTestSaturday(e.target.value)}
                        className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-sm font-medium text-stone-700">Кога</span>
                      <select
                        value={testWhen}
                        onChange={(e) => setTestWhen(e.target.value)}
                        className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500"
                      >
                        <option value="now">Сега</option>
                        {HOURS.map((h) => (
                          <option key={h} value={h}>
                              днес в {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <button
                    onClick={() => {
                      if (testRecipients === 'group') {
                        const cnt = profiles.filter(
                          (p) => p.group_id === activeGroup.id && !p.is_demo
                        ).length;
                        setTestConfirm({ count: cnt });
                      } else {
                        sendTestPush();
                      }
                    }}
                    disabled={testBusy}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-forest-700 py-3.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
                  >
                    <Bell className={`h-4 w-4 ${testBusy ? 'animate-pulse' : ''}`} />
                    {testBusy ? 'Изпращане...' : 'Изпрати пробно'}
                  </button>
                  {testPanelError && (
                    <p className="mt-2 rounded-2xl bg-red-50 border border-red-100 px-4 py-2.5 text-sm text-red-700">
                      {testPanelError}
                    </p>
                  )}
                  {testResult && (
                    <p className="mt-2 rounded-2xl bg-forest-50 border border-forest-100 px-4 py-2.5 text-sm text-forest-800">
                      {testResult}
                    </p>
                  )}
                  {pendingTests.length > 0 && (
                    <div className="mt-3 border-t border-stone-100 pt-3">
                      <p className="text-sm font-medium text-stone-700">Насрочени проби</p>
                      <ul className="mt-2 flex flex-col gap-1.5">
                        {pendingTests.map((t) => (
                          <li
                            key={t.id}
                            className="flex items-center gap-2 rounded-2xl bg-stone-50 px-4 py-2.5 text-sm"
                          >
                            <span className="min-w-0 flex-1 truncate text-stone-700">
                              {t.kind === 'weekend' ? 'Обява' : 'Напомняне'}
                              {' · '}
                              {t.recipients === 'self' ? 'до мен' : 'до цялата група'}
                              {' · '}
                              съб. {t.saturday} ·{' '}
                              {new Date(t.send_at).toLocaleString('bg-BG', {
                                timeZone: 'Europe/Sofia',
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <button
                              onClick={() => cancelPendingTest(t.id)}
                              className="rounded-xl bg-white border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition active:scale-95"
                            >
                              Отказ
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Groups management (association admins only, real groups) */}
      {isAssocAdmin && (
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
              <Users className="h-5 w-5 text-forest-700" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">Групи</p>
              <p className="mt-0.5 text-sm text-stone-500">
                Всички групи в сдружението с техните кодове за покана.
              </p>
            </div>
            <button
              onClick={() => setShowNewGroup((v) => !v)}
              className="flex items-center gap-1 rounded-full bg-forest-700 px-3 py-2 text-xs font-semibold text-white shadow active:scale-95 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Нова група
            </button>
          </div>

          {showNewGroup && (
            <form onSubmit={createGroup} className="mt-4 flex flex-col gap-2">
              <input
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Име на групата"
                className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
              />
              <button
                type="submit"
                disabled={newGroupBusy}
                className="rounded-2xl bg-forest-700 py-3 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
              >
                {newGroupBusy ? 'Създаване...' : 'Създай'}
              </button>
            </form>
          )}

          {newGroupResult && (
            <p className="mt-3 rounded-2xl bg-forest-50 border border-forest-100 px-4 py-2.5 text-sm text-forest-800">
              {newGroupResult}
            </p>
          )}

          {groupsError && (
            <p className="mt-3 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
              {groupsError}
              {groupsErrorDetail && (
                <span className="mt-1.5 block text-xs text-stone-400">
                  {groupsErrorDetail}
                </span>
              )}
            </p>
          )}

          {groupsLoading ? (
            <p className="mt-4 text-center text-sm text-stone-400">Зареждане...</p>
          ) : (
            <div className="mt-4 flex flex-col gap-2">
              {groupsList.map((g) => {
                const members = profiles.filter(
                  (p) => p.group_id === g.id && !p.is_demo && p.id !== profile?.id
                );
                const open = openGroupId === g.id;
                return (
                  <div
                    key={g.id}
                    className="rounded-2xl border border-stone-200 bg-stone-50"
                  >
                    <button
                      onClick={() => setOpenGroupId(open ? null : g.id)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-stone-900">
                          {g.name}
                          {g.id === activeGroup?.id && (
                            <span className="ml-1.5 text-xs font-medium text-forest-700">
                              (преглеждана)
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-stone-500">
                          {g.member_count} членове
                        </span>
                      </span>
                      <span className="rounded-xl bg-white border border-stone-200 px-2.5 py-1 text-xs font-bold tracking-widest text-forest-900">
                        {g.invite_code}
                      </span>
                    </button>

                    {open && (
                      <div className="border-t border-stone-200 px-4 py-3">
                        {adminError && (
                          <p className="mb-2 rounded-xl bg-red-50 border border-red-100 px-3 py-2 text-xs text-red-700">
                            {adminError}
                          </p>
                        )}
                        {members.length === 0 ? (
                          <p className="text-sm text-stone-400">Няма други членове.</p>
                        ) : (
                          <ul className="flex flex-col gap-1.5">
                            {members.map((m) => (
                              <li
                                key={m.id}
                                className="flex items-center gap-2 text-sm"
                              >
                                <span className="min-w-0 flex-1 truncate text-stone-700">
                                  {profileName(profiles, m.id)}
                                  {m.role === 'admin' && (
                                    <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-semibold text-amber-dark">
                                      <ShieldCheck className="h-3 w-3" />
                                      админ
                                    </span>
                                  )}
                                </span>
                                <button
                                  onClick={() =>
                                    toggleGroupAdmin(m.id, m.role !== 'admin')
                                  }
                                  disabled={adminBusyId === m.id}
                                  className="rounded-xl bg-white border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition active:scale-95 disabled:opacity-50"
                                >
                                  {adminBusyId === m.id
                                    ? '...'
                                    : m.role === 'admin'
                                      ? 'Отнеми админ'
                                      : 'Направи админ'}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Notification log (app owner only) */}
      {isAppOwner && (
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
              <ScrollText className="h-5 w-5 text-forest-700" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900">
                Дневник на известията
              </p>
              <p className="mt-0.5 text-sm text-stone-500">
                Последните 50 изпратени известия (всички групи).
              </p>
            </div>
          </div>
          {notifLogLoading ? (
            <p className="mt-4 text-center text-sm text-stone-400">Зареждане...</p>
          ) : notifLogError ? (
            <p className="mt-3 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
              Дневникът не се зареди.
              <span className="mt-1.5 block text-xs text-stone-400">
                {notifLogError}
              </span>
            </p>
          ) : notifLog.length === 0 ? (
            <p className="mt-4 text-sm text-stone-400">
              Още няма изпратени известия.
            </p>
          ) : (
            <ul className="mt-4 flex flex-col gap-1.5">
              {notifLog.map((row) => {
                const gName = groupsList.find((g) => g.id === row.group_id)?.name;
                const device = row.endpoint?.includes('fcm.googleapis.com')
                  ? 'Android'
                  : row.endpoint?.includes('web.push.apple.com')
                    ? 'iPhone'
                    : 'Друго';
                return (
                  <li
                    key={row.id}
                    className="flex items-center gap-2 rounded-2xl bg-stone-50 px-4 py-2.5 text-sm"
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        row.status === 'sent' ? 'bg-forest-600' : 'bg-red-500'
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate text-stone-700">
                      {new Date(row.sent_at).toLocaleString('bg-BG', {
                        timeZone: 'Europe/Sofia',
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {TYPE_LABELS[row.type] ?? row.type}
                      {row.user_id ? ` · ${profileName(profiles, row.user_id)}` : ''}
                      {` · ${device}`}
                      {gName ? ` · ${gName}` : ''}
                      {row.error ? ` · грешка: ${row.error}` : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Notifications (demo users never receive push) */}
      {!isDemo && (
      <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
              pushState === 'on' ? 'bg-forest-100' : 'bg-stone-100'
            }`}
          >
            {pushState === 'on' ? (
              <Bell className="h-5 w-5 text-forest-700" />
            ) : (
              <BellOff className="h-5 w-5 text-stone-500" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-stone-900">Известия</p>
            <p className="mt-0.5 text-sm text-stone-500">
              Съобщения за събитията през уикенда — дори когато приложението е
              затворено.{' '}
              <span
                className={`font-semibold ${
                  pushState === 'on' ? 'text-forest-700' : 'text-stone-400'
                }`}
              >
                {pushState === 'loading'
                  ? 'Проверка...'
                  : pushState === 'on'
                    ? 'Включени'
                    : 'Изключени'}
              </span>
            </p>
          </div>
        </div>

        {showIosHint && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 border border-amber-200/60 p-3.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-dark" />
            <p className="text-sm leading-relaxed text-amber-900">
              На iPhone известията работят само в инсталирано приложение. В
              Safari докоснете бутона „Сподели“ (кутия със стрелка) и изберете
              „Добавяне към „Начален екран““. Отворете приложението от иконата
              и включете известията тук.
            </p>
          </div>
        )}

        {pushError && (
          <p className="mt-3 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
            {pushError}
            {pushErrorDetail && (
              <span className="mt-1.5 block text-xs text-stone-400">
                {pushErrorDetail}
              </span>
            )}
          </p>
        )}

        {pushState !== 'loading' && (
          <button
            onClick={togglePush}
            disabled={pushBusy}
            className={`mt-4 w-full rounded-2xl py-3.5 text-base font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
              pushState === 'on'
                ? 'bg-stone-100 text-stone-700'
                : 'bg-forest-700 text-white shadow-lg'
            }`}
          >
            {pushBusy
              ? 'Момент...'
              : pushState === 'on'
                ? 'Изключи известията'
                : 'Включи известията'}
          </button>
        )}
      </div>
      )}

      <form
        onSubmit={save}
        className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-sm border border-stone-100"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-stone-700">Име и фамилия</span>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-2xl bg-forest-700 py-4 text-base font-semibold text-white shadow-lg transition active:scale-[0.98] disabled:opacity-60"
        >
          {saved ? 'Запазено' : busy ? 'Запазване...' : 'Запази промените'}
        </button>
      </form>

      {/* Try the demo (association admins, real session only) */}
      {profile.is_association_admin && !isDemo && (
        <a
          href="/try-demo"
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-2 rounded-2xl bg-stone-100 border border-stone-200 py-3 text-sm font-medium text-stone-600 transition active:scale-[0.98]"
        >
          <TentTree className="h-4 w-4" />
          Отвори демото
        </a>
      )}

      <button
        onClick={() => supabase.auth.signOut()}
        className="flex items-center justify-center gap-2 rounded-2xl bg-red-50 border border-red-100 py-4 text-base font-semibold text-red-700 transition active:scale-[0.98]"
      >
        <LogOut className="h-5 w-5" />
        Изход
      </button>

      {testConfirm && (
        <ConfirmDialog
          title="Пробно известие"
          message={`Ще изпратиш истинско известие до ${testConfirm.count} човека. Продължи?`}
          confirmLabel="Изпрати"
          onConfirm={() => sendTestPush()}
          onCancel={() => setTestConfirm(null)}
        />
      )}
    </div>
  );
}
