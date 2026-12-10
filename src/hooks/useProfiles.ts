import { useEffect, useState } from 'react';
import { supabase, type Profile } from '@/lib/supabase';

export default function useProfiles() {
  const [profiles, setProfiles] = useState<Profile[]>([]);

  useEffect(() => {
    supabase
      .from('profiles')
      .select('*')
      .then(({ data, error }) => {
        if (!error && data) setProfiles(data);
      });
  }, []);

  return profiles;
}

export function profileName(profiles: Profile[], userId: string): string {
  const p = profiles.find((x) => x.id === userId);
  if (!p) return 'Гост';
  return p.full_name || p.email || 'Гост';
}
