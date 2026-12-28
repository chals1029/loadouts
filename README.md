# CODM Loadouts

A dark-first tactical armory for Call of Duty: Mobile builds in Multiplayer and Battle Royale. Browse uncropped Gunsmith screenshots with their attachments and stats, check the S-Tier meta, copy a creator's CODM UID, and vote on builds. Upload your own screenshot with optional Gemini Vision extraction. A light theme is one tap away.

**Live site:** [codm-loadouts.vercel.app](https://codm-loadouts.vercel.app)

## Local quickstart

```bash
npm install
npm run dev
```

Open [localhost:3000](http://localhost:3000). With no environment variables, the app shows starter builds, saves changes in `data/loadouts.json`, and stores screenshots in `public/uploads`. In development, `/adminnnnn` accepts the fallback key `codm-admin-dev` on `localhost`, `127.0.0.1`, and `[::1]` when `ADMIN_SECRET_KEY` is unset. Set `ADMIN_SECRET_KEY` for remote access.

For optional services, copy `.env.example` to `.env.local`, fill in the values, and restart Next.js.

## $0 deployment guide

1. In Google AI Studio, create an API key and set it as `GEMINI_API_KEY`. Screenshot scans use Gemini 3.5 Flash-Lite on the free tier within its quota. Note that Google's Gemini API terms prohibit use in apps likely to be accessed by users under 18 and require a paid tier when serving users in the EEA, Switzerland, or the UK. [Get an API key](https://aistudio.google.com/apikey) · [Model pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing) · [Terms](https://aistudio.google.com/docs/terms#use-restrictions)
2. Create a Supabase Free project. In SQL Editor, run [supabase/schema.sql](supabase/schema.sql), then confirm Storage shows the public `loadout-images` bucket. Copy the HTTPS Project URL to `NEXT_PUBLIC_SUPABASE_URL` and a server secret key to `SUPABASE_SERVICE_ROLE_KEY`. A legacy `service_role` key also works. The cloud board starts empty. [Find your Supabase keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In Vercel, choose Hobby for personal, non-commercial use and import the repository as a Next.js project. Set the three variables above and set `ADMIN_SECRET_KEY` to a unique random secret. Deploy, then publish a build with a screenshot and verify it loads. Sign in at `/adminnnnn` with your new secret. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Environment variables](https://vercel.com/docs/environment-variables)

## Privacy, moderation & limits

- **Storage & rate limits:** Vercel uses Supabase for persistent data. Local JSON writes are coordinated within one server process. On Vercel Hobby, in-memory rate limits, including the shared Gemini scan budget across IPs, apply per serverless instance. Higher-traffic deployments can use Upstash Redis or Postgres to share limits across instances.
- **Image uploads & Gemini:** When Gemini is configured, every screenshot you publish is sent to Google's Gemini API for sexual-content moderation before it is saved. The optional Gemini Vision scan is off by default. Turning it on also sends the screenshot when you add it, to read the weapon, attachments, and stats. Published screenshots are publicly viewable by URL. Under Google's unpaid free tier, submitted images may be used by Google to improve its products and reviewed by humans, so do not upload private or sensitive images. [Google unpaid data use](https://aistudio.google.com/docs/terms#data-use-unpaid). The API accepts WebP, JPEG, or PNG, with a 600 KiB limit per saved image and a 3 MiB limit per scan.
- **Cookies & abuse prevention:** The app sets signed `HttpOnly` cookies to remember likes per device and assign an anonymous device identifier. For 72-hour NSFW/abuse moderation bans, only cryptographic hashes of the device identifier and IP address are stored in `device_bans`.

## License & disclaimer

Code in this repository is licensed under the [MIT License](LICENSE). This is an unofficial, fan-made community project and is not affiliated with, endorsed, or sponsored by Activision Publishing, Inc. or Tencent/TiMi Studio Group. Call of Duty: Mobile, weapon names, bundled mode icons (`public/icons/`), and example in-game Gunsmith screenshots (`public/seeds/`) remain the property of their respective trademark and copyright holders.
