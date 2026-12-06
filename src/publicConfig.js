// Publieke instellingen voor de browser (geen geheimen): deze waarden staan sowieso in de JavaScript die elke bezoeker downloadt.
// De Supabase anon-key mag openbaar zijn; de data is beschermd door RLS. Echte geheimen (service-key, tokens) staan alleen in Netlify/Vault.
// Netlify-omgevingsvariabelen (VITE_*) gaan voor; dit is de terugval als die ontbreken.
export const PUBLIC_CONFIG = {
  VITE_SUPABASE_URL: "https://wvxeyfbrwmksixrkfocz.supabase.co",
  VITE_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind2eGV5ZmJyd21rc2l4cmtmb2N6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI4MjgyMTAsImV4cCI6MjA4ODQwNDIxMH0.0Z9KtCj61XM-ztumwqnvsswZxBkBG8edhO6TVNI0b1Y",
  VITE_SPOTIFY_CLIENT_ID: "0871340f287e486f932f9c60445ac8fe",
  VITE_SPOTIFY_REDIRECT_URI: "https://hypexdash.netlify.app/callback",
}
