import { appendLikedIdsCookie, readLikedIds, withModeratedWrite } from '@/lib/moderation';
import { checkRateLimit, readJsonObject, RequestError, tooManyRequests } from '@/lib/rate-limit';
import { decrementUpvote, getLoadout, incrementUpvote } from '@/lib/store';
import { isLoadoutId } from '@/lib/types';

const hour = 60 * 60 * 1000;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withModeratedWrite(request, 'Upvote failed.', async (identity) => {
    const { id } = await context.params;
    if (!isLoadoutId(id)) return Response.json({ error: 'Invalid loadout id.' }, { status: 400 });

    const ip = identity.ipHash ?? 'local';
    const total = checkRateLimit(`upvote:${ip}`, 60, hour);
    if (!total.allowed) return tooManyRequests('Too many requests.', total.retryAfterSeconds);
    const target = checkRateLimit(`upvote:${ip}:${id}`, 16, hour);
    if (!target.allowed) return tooManyRequests('Too many likes or unlikes. Please try again later.', target.retryAfterSeconds);

    const { action } = request.body ? await readJsonObject(request, 1024) : {};
    if (action !== undefined && action !== 'like' && action !== 'unlike') {
      throw new RequestError('Action must be like or unlike.', 422);
    }
    const likedIds = readLikedIds(request.headers);
    const wasLiked = likedIds.includes(id);
    const liked = action === undefined ? !wasLiked : action === 'like';
    const change = liked !== wasLiked;
    const update = liked ? incrementUpvote : decrementUpvote;
    const loadout = await (change ? update(id) : getLoadout(id));
    if (!loadout) return Response.json({ error: 'Loadout not found.' }, { status: 404 });

    const response = Response.json({ loadout, liked }, { headers: { 'Cache-Control': 'private, no-store' } });
    if (change) {
      appendLikedIdsCookie(response, request, liked ? [...likedIds, id] : likedIds.filter((item) => item !== id));
    }
    return response;
  });
}
