import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import { supabase, type Profile, type Group } from './supabase';

const VIEWED_GROUP_KEY = 'avd_browse_group_id';

interface AuthState {
  profile: Profile | null;
  group: Group | null;
  loading: boolean;
  reloadProfile: () => Promise<void>;
  /** Group whose data the screen shows (association admins may switch). */
  viewedGroup: Group | null;
  setViewedGroupId: (id: string | null) => void;
  /** Groups available to the switcher (association admins only). */
  switchableGroups: Group[];
}

const AuthContext = createContext<AuthState>({
  profile: null,
  group: null,
  loading: true,
  reloadProfile: async () => {},
  viewedGroup: null,
  setViewedGroupId: () => {},
  switchableGroups: [],
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewedGroupId, setViewedGroupId] = useState<string | null>(null);
  const [switchableGroups, setSwitchableGroups] = useState<Group[]>([]);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      setGroup(null);
      setSwitchableGroups([]);
      return;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('*, groups(id, name, invite_code, is_demo)')
      .eq('id', userId)
      .maybeSingle();
    if (!error && data) {
      setProfile(data as Profile);
      const g = (data as Profile & { groups: Group | Group[] | null }).groups;
      setGroup(Array.isArray(g) ? g[0] ?? null : g);
      // Association admins get the full real-group list for the switcher.
      const isAssoc = (data as Profile).is_association_admin;
      if (isAssoc) {
        const { data: groups } = await supabase
          .from('groups')
          .select('id, name, invite_code, is_demo, default_meeting_time, default_meeting_point')
          .eq('is_demo', false)
          .order('name');
        setSwitchableGroups((groups as Group[]) ?? []);
      } else {
        setSwitchableGroups([]);
      }
    } else {
      setProfile(null);
      setGroup(null);
      setSwitchableGroups([]);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      loadProfile(data.session?.user.id).finally(() => setLoading(false));
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      (async () => {
        await loadProfile(session?.user.id);
      })();
    });

    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const reloadProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await loadProfile(data.session?.user.id);
  }, [loadProfile]);

  // Association admins: remember which group they last viewed.
  useEffect(() => {
    if (viewedGroupId) {
      localStorage.setItem(VIEWED_GROUP_KEY, viewedGroupId);
    } else {
      localStorage.removeItem(VIEWED_GROUP_KEY);
    }
  }, [viewedGroupId]);

  useEffect(() => {
    const saved = profile?.is_association_admin
      ? localStorage.getItem(VIEWED_GROUP_KEY)
      : null;
    setViewedGroupId(saved && switchableGroups.some((g) => g.id === saved) ? saved : null);
  }, [profile?.is_association_admin, switchableGroups]);

  const isAssoc = !!profile?.is_association_admin;
  const viewedGroup =
    isAssoc && viewedGroupId
      ? (switchableGroups.find((g) => g.id === viewedGroupId) ?? group)
      : group;

  return (
    <AuthContext.Provider
      value={{
        profile,
        group,
        loading,
        reloadProfile,
        viewedGroup,
        setViewedGroupId,
        switchableGroups,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
