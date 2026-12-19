import {
  MOTI_SCREENS,
  type MotiGuide,
  type MotiPlatform,
  type MotiRole,
  type MotiScreen,
} from "./types.ts";
import { OFFER_GUIDES } from "./guides-offers.ts";
import { NOTIFICATION_GUIDES } from "./guides-notifications.ts";
import { ORGANIZE_GUIDES } from "./guides-organize.ts";

export * from "./types.ts";

export const MOTI_GUIDES: readonly MotiGuide[] = [
  ...OFFER_GUIDES,
  ...ORGANIZE_GUIDES,
  ...NOTIFICATION_GUIDES,
];

export function isMotiScreen(key: unknown): key is MotiScreen {
  return (
    typeof key === "string" && (MOTI_SCREENS as readonly string[]).includes(key)
  );
}

export function guidesForRole(role: MotiRole): MotiGuide[] {
  return MOTI_GUIDES.filter((guide) => guide.roles.includes(role));
}

export function visibleGuides(
  role: MotiRole,
  platform: MotiPlatform,
): MotiGuide[] {
  return guidesForRole(role).filter((guide) =>
    guide.platforms.includes(platform),
  );
}

export function guideById(id: string): MotiGuide | undefined {
  return MOTI_GUIDES.find((guide) => guide.id === id);
}

export function allowedGuide(
  id: string,
  role: MotiRole,
  platform: MotiPlatform,
): MotiGuide | undefined {
  const guide = guideById(id);
  return guide &&
    guide.roles.includes(role) &&
    guide.platforms.includes(platform)
    ? guide
    : undefined;
}

export function suggestionsFor(
  screen: MotiScreen,
  role: MotiRole,
  platform: MotiPlatform,
): MotiGuide[] {
  const guides = visibleGuides(role, platform);
  const here = guides.filter((guide) => guide.screens.includes(screen));
  const general = guides.filter(
    (guide) => guide.screens.includes("dashboard") && !here.includes(guide),
  );
  return [...here, ...general].slice(0, 3);
}

export {
  missingCapability,
  MOTI_MISSING_CAPABILITIES,
  type MotiMissingCapability,
} from "./capabilities.ts";
