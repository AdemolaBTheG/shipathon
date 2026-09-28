export type GameSource = {
  label: string;
  url: string;
};

const sourcePlatforms = [
  { label: "YouTube", domains: ["youtube.com", "youtu.be"] },
  { label: "TikTok", domains: ["tiktok.com"] },
  { label: "Instagram", domains: ["instagram.com"] },
] as const;

export function getGameSource(sourceUrl: string | null | undefined): GameSource | null {
  if (typeof sourceUrl !== "string" || !sourceUrl.trim()) return null;

  try {
    const url = new URL(sourceUrl.trim());
    if (
      !["https:", "http:"].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      return null;
    }

    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const platform = sourcePlatforms.find(({ domains }) =>
      domains.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
      ),
    );

    return {
      label: platform?.label ?? hostname.replace(/^www\./, ""),
      url: url.toString(),
    };
  } catch {
    return null;
  }
}
