import type { ToolDef } from "../lib/define.ts";
import { accountTools } from "./account.ts";
import { activityTools } from "./activities.ts";
import { announcementTools } from "./announcements.ts";
import { campTeamTools } from "./camp-team.ts";
import { campTools } from "./camps.ts";
import { clubTeamTools, profileTools } from "./club.ts";
import { courseTools } from "./courses.ts";
import { inboxTools } from "./inbox.ts";
import { locationTools } from "./locations.ts";
import { mediaTools, paymentTools } from "./payments.ts";
import { photoTools } from "./photos.ts";
import { sessionTools } from "./sessions.ts";

export const allTools = [
  ...accountTools,
  ...inboxTools,
  ...locationTools,
  ...courseTools,
  ...activityTools,
  ...campTools,
  ...campTeamTools,
  ...mediaTools,
  ...photoTools,
  ...announcementTools,
  ...profileTools,
  ...clubTeamTools,
  ...sessionTools,
  ...paymentTools,
] as unknown as ToolDef[];
