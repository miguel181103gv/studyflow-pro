import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { ProfileSelectorClient } from '@/components/ProfileSelectorClient';
import type { Profile } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: profilesData }, { data: setRow }] = await Promise.all([
    supabase
      .from('profiles')
      .select('*')
      .eq('user_id', user.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('user_settings')
      .select('theme')
      .eq('user_id', user.id)
      .maybeSingle(),
  ]);

  return (
    <ProfileSelectorClient
      initialProfiles={(profilesData as Profile[]) || []}
      initialUserId={user.id}
      initialUserEmail={user.email || ''}
      initialTheme={setRow?.theme || 'clean'}
    />
  );
}
