import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';

type PreferenceRead = { involvedOnly: boolean; ok: boolean };
let shared: { userId: string; at: number; read: Promise<PreferenceRead> } | null = null;

// Several parts of the screen use this at once; they share one request
// instead of each sending their own. A read a few seconds later is fresh.
function readPreference(userId: string): Promise<PreferenceRead> {
  if (shared && shared.userId === userId && Date.now() - shared.at < 3000) return shared.read;
  const read = Promise.resolve(
    supabase.from('sms_notification_preferences').select('involved_only').eq('user_id', userId).maybeSingle(),
  ).then(({ data, error }) => ({ involvedOnly: data?.involved_only === true, ok: !error }),
    () => ({ involvedOnly: false, ok: false }));
  shared = { userId, at: Date.now(), read };
  return read;
}

// This preference follows the signed-in account, regardless of the sending number.
export function useConversationNotificationPreference() {
  const { user, ready: authReady } = useAuth();
  const userId = user?.id;
  const [state, setState] = useState<{ userId?: string; involvedOnly: boolean; ready: boolean }>({ involvedOnly: false, ready: false });
  useEffect(() => {
    let current = true;
    setState({ userId, involvedOnly: false, ready: false });
    if (!authReady || !userId) return () => { current = false; };
    const refresh = async () => {
      const { involvedOnly, ok } = await readPreference(userId);
      if (current) setState({ userId, involvedOnly, ready: ok });
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { current = false; window.removeEventListener('focus', refresh); };
  }, [authReady, userId]);
  return state.userId === userId ? state : { involvedOnly: false, ready: false };
}
