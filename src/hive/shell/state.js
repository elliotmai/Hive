import { useStored } from '@/hooks/useStored';

/** Whether an app shows its list instead of its object; remembered per app on this device. */
export function useListView(app, initial = false) {
  const [on, set] = useStored(`shell.list.${app}`, initial);
  return { on: !!on, set };
}

/** Fired when the Ask bar is used and the app gave no onAsk: Hive answers it (search today, Ask Hive later). */
export const ASK_EVENT = 'hive:ask';
