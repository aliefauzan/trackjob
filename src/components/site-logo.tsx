/** Logos in public/sites, by site name without spaces. Everything else gets its initials. */
const LOGOS = new Set(["linkedin", "glints", "jobstreet", "threads", "kalibrr", "techinasia", "dealls", "remoteok", "himalayas", "greenhouse", "weworkremotely", "karirhub"]);

export function SiteLogo({ name, size = 30 }: { name: string; size?: number }) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  // eslint-disable-next-line @next/next/no-img-element
  if (LOGOS.has(key)) return <img src={`/sites/${key}.png`} alt="" width={size} height={size} className="shrink-0" />;
  const words = name.split(/\s+/);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center bg-recessed font-semibold text-[#45413f]" style={{ width: size, height: size, borderRadius: size * 0.26, fontSize: size * 0.37 }}>
      {initials}
    </span>
  );
}
