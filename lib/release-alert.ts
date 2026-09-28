import type { SupportedLanguageCode } from "@/localization/i18n";

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const RELEASE_HOUR = 9;

export type ReleaseAlertCopy = {
  body: string;
  title: string;
};

export function getReleaseAlertDate(
  releaseDate: string | null | undefined,
  now = new Date(),
) {
  const match = releaseDate?.match(DATE_ONLY_PATTERN);
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const scheduledFor = new Date(year, month - 1, day, RELEASE_HOUR, 0, 0, 0);

  if (
    scheduledFor.getFullYear() !== year ||
    scheduledFor.getMonth() !== month - 1 ||
    scheduledFor.getDate() !== day ||
    scheduledFor.getTime() <= now.getTime()
  ) {
    return null;
  }

  return scheduledFor;
}

export function isUpcomingRelease(
  releaseDate: string | null | undefined,
  now = new Date(),
) {
  return getReleaseAlertDate(releaseDate, now) !== null;
}

export function getReleaseAlertCopy(
  gameName: string,
  language: SupportedLanguageCode,
): ReleaseAlertCopy {
  switch (language) {
    case "de":
      return {
        body: "Du hast es in deinem Backlog gespeichert.",
        title: `${gameName} ist heute erschienen`,
      };
    case "es":
      return {
        body: "Lo guardaste en tu lista.",
        title: `${gameName} se estrena hoy`,
      };
    case "fr":
      return {
        body: "Vous l’avez enregistré dans votre backlog.",
        title: `${gameName} sort aujourd’hui`,
      };
    default:
      return {
        body: "You saved it to your backlog.",
        title: `${gameName} is out today`,
      };
  }
}
