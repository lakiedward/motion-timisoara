export type MotiRole = "COACH" | "CLUB";
export type MotiPlatform = "web" | "native";

export const MOTI_SCREENS = [
  "dashboard",
  "courses",
  "course-form",
  "activities",
  "activity-form",
  "camps",
  "camp-form",
  "camp-enrolled",
  "competitions",
  "competition-form",
  "competition-results",
  "locations",
  "location-form",
  "attendance",
  "entrance-code",
  "child-qr",
  "payments",
  "stripe",
  "subscription",
  "announcements",
  "feedback",
  "coaches",
  "profile",
  "other",
] as const;

export type MotiScreen = (typeof MOTI_SCREENS)[number];

export const MOTI_CATEGORIES = [
  "Cursuri",
  "Activități",
  "Tabere",
  "Concursuri",
  "Locații",
  "Prezență",
  "Plăți",
  "Anunțuri",
  "Profil",
  "Notificări",
] as const;

export type MotiCategory = (typeof MOTI_CATEGORIES)[number];

export interface MotiGuide {
  id: string;
  category: MotiCategory;
  roles: readonly MotiRole[];
  platforms: readonly MotiPlatform[];
  screens: readonly MotiScreen[];
  title: string;
  answer: string;
  phrases: readonly string[];
  steps: readonly string[];
  destination: { path: string; label: string };
}

export type MotiPortal = "coach" | "club";

const PORTAL_ROLE: Record<MotiPortal, MotiRole> = {
  coach: "COACH",
  club: "CLUB",
};

export interface MotiGuideDraft {
  key: string;
  category: MotiCategory;
  screens: readonly MotiScreen[];
  title: string;
  answer: string;
  phrases: readonly string[];
  steps: readonly string[];
  path: string;
  label: string;
  webOnly?: boolean;
}

export function portalGuide(
  portal: MotiPortal,
  draft: MotiGuideDraft,
): MotiGuide {
  return {
    id: `${portal}.${draft.key}`,
    category: draft.category,
    roles: [PORTAL_ROLE[portal]],
    platforms: draft.webOnly ? ["web"] : ["web", "native"],
    screens: draft.screens,
    title: draft.title,
    answer: draft.answer,
    phrases: draft.phrases,
    steps: draft.steps,
    destination: { path: `/${portal}${draft.path}`, label: draft.label },
  };
}

export function bothPortals(
  make: (portal: MotiPortal) => MotiGuideDraft,
): MotiGuide[] {
  return (["coach", "club"] as const).map((portal) =>
    portalGuide(portal, make(portal)),
  );
}
