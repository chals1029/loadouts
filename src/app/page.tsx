import { LoadoutHub } from '@/components/LoadoutHub';
import { getEffectiveWeapons, isSupabaseConfigured, listLoadouts } from '@/lib/store';
import type { EffectiveWeaponItem, LoadoutRecord } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const storageMode = isSupabaseConfigured() ? 'supabase' : 'local';
  const visionConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());

  let initialLoadouts: LoadoutRecord[] | undefined;
  let initialWeapons: EffectiveWeaponItem[] | undefined;
  try {
    [initialLoadouts, initialWeapons] = await Promise.all([
      listLoadouts(),
      getEffectiveWeapons(),
    ]);
  } catch {
    // Allow client hub to surface retryable error state cleanly
    initialLoadouts = undefined;
    initialWeapons = undefined;
  }

  return (
    <LoadoutHub
      initialLoadouts={initialLoadouts}
      initialWeapons={initialWeapons}
      initialStorageMode={storageMode}
      initialVisionConfigured={visionConfigured}
    />
  );
}
