/** Logos in public/sites, by site name without spaces. Everything else gets its initials. */
export const SITE_LOGOS = new Set([
  "ashby", "dealls", "glints", "greenhouse", "himalayas", "jobstreet", "kalibrr", "karirhub", "lever", "linkedin", "mycareersfuture", "n8n",
  "reddit", "remoteok", "remotive", "techinasia", "telegram", "threads", "weworkremotely",
]);
/** Sources whose name on the page is more than the name of the site. */
const OF: Record<string, string> = { postinganlinkedin: "linkedin", postinganlinkedinredditdann8n: "linkedin", forumn8n: "n8n", n8ncommunity: "n8n" };
export const logoKey = (name: string) => {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return OF[key] ?? key;
};

export function SiteLogo({ name, size = 30 }: { name: string; size?: number }) {
  const key = logoKey(name);
  // eslint-disable-next-line @next/next/no-img-element
  if (SITE_LOGOS.has(key)) return <img src={`/sites/${key}.png`} alt="" width={size} height={size} className="shrink-0" />;
  const words = name.split(/\s+/);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center bg-recessed font-semibold text-[#45413f]" style={{ width: size, height: size, borderRadius: size * 0.26, fontSize: size * 0.37 }}>
      {initials}
    </span>
  );
}
