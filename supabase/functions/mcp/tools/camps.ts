import { z } from "npm:zod@4.3.6";
import { CAMP_DEPOSIT_LAUNCHED } from "../../_shared/camp-deposit-launch.ts";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { setHeroFromUrl } from "../lib/hero.ts";
import {
  ageOn,
  applyOfferTerms,
  currency,
  deleteOffer,
  eurRate,
  hasOpenEnrollments,
  heroUrl,
  id,
  link,
  panel,
  requireClubIfClub,
  resolveRate,
  TOTAL_SPOTS,
} from "./shared.ts";

const component = z.object({
  name: z.string().trim().min(1).max(120).describe("Ce acoperă suma (ex. Cazare, Masă, Transport)."),
  amount: z.number().int().min(0).max(99_999_999).describe("Suma componentei, în subunități (bani/cenți)."),
});

export const agePrice = z.object({
  ageFrom: z.number().int().min(0).max(120),
  ageTo: z.number().int().min(0).max(120),
  components: z.array(component).min(1).max(20).describe("Prețul categoriei = suma componentelor."),
});

export const requirements = z.array(z.object({
  name: z.string().trim().min(1).max(120).describe("Categoria (ex. Îmbrăcăminte)."),
  items: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    quantity: z.number().int().min(1).max(999),
  })).min(1).max(50),
})).max(30).describe("Lista „Necesar pentru tabără”.");

export const DEPOSIT_NOT_LAUNCHED = "Avansul la tabere nu este disponibil încă. Salvează tabăra fără avans.";
const NO_DEPOSIT = "Indisponibil până la lansarea avansului. Nu trimite câmpul și spune-i organizatorului că avansul nu se poate seta încă.";

const campFields = {
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().max(10_000).nullable().optional(),
  rules: z.string().trim().max(20_000).nullable().optional().describe(
    "Regulamentul în format text. La editare, omite rules pentru a păstra textul. Trimite null sau text gol doar dacă utilizatorul cere ștergerea textului. Fișierul rămâne neschimbat.",
  ),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Prima zi, AAAA-LL-ZZ."),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Ultima zi, AAAA-LL-ZZ."),
  locationId: id("locației").nullable().optional().describe(
    "Id-ul (UUID) locației salvate. La editare, o locație nouă șterge textul vechi dacă nu dai și locationText; null scoate doar locația.",
  ),
  locationText: z.string().trim().max(300).nullable().optional().describe("Locul, ca text, pe lângă sau în locul unei locații salvate. La editare schimbă doar textul."),
  capacity: z.number().int().min(1).max(10_000).nullable().optional().describe(TOTAL_SPOTS),
  allowCash: z.boolean().optional().describe("Părinții pot plăti în numerar. Omite allowCash la editare pentru a păstra setarea." +
    (CAMP_DEPOSIT_LAUNCHED ? " Avansul activează plata în numerar." : "")),
  depositMode: z.enum(["OFF", "FIXED", "PERCENT"]).optional().describe(CAMP_DEPOSIT_LAUNCHED
    ? "Avans per participant, doar în numerar. Trebuie să fie sub fiecare tarif pozitiv, inclusiv cel de adult. Participanții gratuiți nu plătesc avans. La editare omite depositMode și depositValue pentru a păstra avansul."
    : NO_DEPOSIT),
  depositValue: z.number().int().nonnegative().optional().describe(CAMP_DEPOSIT_LAUNCHED
    ? "FIXED în bani sau cenți, PERCENT între 1 și 99, OFF cu 0."
    : NO_DEPOSIT),
  currency,
  eurRonRateMicros: eurRate.nullable().optional().describe(
    "Curs EUR/RON în milionimi (5,0731 lei = 5073100). La editare, dacă moneda rămâne EUR, omite-l pentru a păstra cursul salvat; null ia cursul BNR al zilei. La creare sau la trecerea pe EUR, implicit cursul BNR al zilei.",
  ),
  agePrices: z.array(agePrice).min(1).max(20).describe("Categoriile de vârstă cu prețurile lor, fără suprapuneri."),
  adultPrice: z.array(component).min(1).max(20).describe("Componentele prețului pentru un adult înscris."),
  campRequirements: requirements.optional(),
};

export function slugFromTitle(title: string): string {
  return title
    .replace(/[șşȘŞ]/g, "s")
    .replace(/[țţȚŢ]/g, "t")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

export function overlappingAges(prices: { ageFrom: number; ageTo: number }[]): boolean {
  for (let i = 0; i < prices.length; i++) {
    for (let j = i + 1; j < prices.length; j++) {
      if (prices[j].ageFrom <= prices[i].ageTo && prices[i].ageFrom <= prices[j].ageTo) return true;
    }
  }
  return false;
}

const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0);

function owner(ctx: ToolContext) {
  const clubId = requireClubIfClub(ctx);
  return { clubId, coachId: clubId ? null : ctx.userId };
}

async function uniqueSlug(ctx: ToolContext, title: string, campId: string): Promise<string> {
  const base = slugFromTitle(title) || "tabara";
  const { data, error } = await ctx.db.from("camps").select("id").eq("slug", base).neq("id", campId).limit(1);
  if (error) throw fromDb(error);
  return data?.length ? `${base}-${campId.slice(0, 8)}` : base;
}

type CampArgs = z.infer<z.ZodObject<typeof campFields>>;

export function campPaymentFields(args: Pick<CampArgs, "depositMode" | "depositValue" | "allowCash">, rates: number[], current?: Record<string, unknown>, launched = CAMP_DEPOSIT_LAUNCHED) {
  const { depositMode, depositValue } = args;
  if (!launched && ((depositMode ?? "OFF") !== "OFF" || (depositValue ?? 0) !== 0)) {
    throw new ToolError(DEPOSIT_NOT_LAUNCHED, "NOT_LAUNCHED");
  }
  if ((depositMode === undefined) !== (depositValue === undefined)) {
    throw new ToolError("Trimite împreună depositMode și depositValue.", "INVALID");
  }
  const mode = depositMode ?? current?.deposit_mode ?? "OFF";
  const value = depositValue ?? current?.deposit_value ?? 0;
  const valid = typeof value === "number" && Number.isSafeInteger(value) && (
    (mode === "OFF" && value === 0) ||
    (mode === "FIXED" && value > 0) ||
    (mode === "PERCENT" && value > 0 && value <= 99)
  );
  if (!valid) {
    throw new ToolError("Avans invalid. Folosește OFF cu 0, o sumă pozitivă sau un procent întreg între 1 și 99.", "INVALID");
  }
  if (mode !== "OFF") {
    const paid = rates.filter((amount) => amount > 0);
    if (!paid.length || paid.some((amount) => {
      const part = mode === "FIXED" ? value : Math.round(amount * value / 100);
      return part <= 0 || part >= amount;
    })) throw new ToolError("Avansul cere un tarif cu plată și trebuie să fie pozitiv și mai mic decât fiecare tarif cu plată.", "INVALID");
  }
  return {
    allow_cash: mode !== "OFF" || (args.allowCash ?? current?.allow_cash === true),
    // Let save_camp_offer preserve the stored pair atomically on edits.
    ...(!current || depositMode !== undefined ? { deposit_mode: mode, deposit_value: value } : {}),
  };
}

function campDetails(args: CampArgs, current?: Record<string, unknown>) {
  const keep = (given: unknown, column: string) => given === undefined ? current?.[column] ?? null : given || null;
  const newPlace = !!args.locationId && args.locationId !== current?.location_id;
  return {
    description: keep(args.description, "description"),
    location_id: keep(args.locationId, "location_id"),
    location_text: newPlace ? args.locationText || null : keep(args.locationText, "location_text"),
    capacity: keep(args.capacity, "capacity"),
  };
}

async function campRate(ctx: ToolContext, args: CampArgs, campId: string, current?: Record<string, unknown>) {
  if (!current) return await resolveRate(ctx, args.currency, args.eurRonRateMicros);
  const sameCurrency = args.currency === current.currency;
  if (args.eurRonRateMicros === undefined && sameCurrency && current.eur_ron_rate_micros) return current.eur_ron_rate_micros;
  const terms: Record<string, unknown> = { currency: args.currency };
  await applyOfferTerms(ctx, "CAMP", campId, current, terms, ["currency"], args.eurRonRateMicros);
  return terms.eur_ron_rate_micros;
}

async function saveCamp(ctx: ToolContext, campId: string, slug: string, args: CampArgs, current?: Record<string, unknown>) {
  if (args.periodEnd < args.periodStart) throw new ToolError("Ultima zi a taberei este înainte de prima.", "INVALID");
  for (const p of args.agePrices) {
    if (p.ageFrom > p.ageTo) throw new ToolError("La o categorie, vârsta minimă e mai mare decât cea maximă.", "INVALID");
  }
  if (overlappingAges(args.agePrices)) throw new ToolError("Categoriile de vârstă se suprapun.", "INVALID");
  const { clubId, coachId } = owner(ctx);
  const metadata: Record<string, unknown> = {
    title: args.title,
    slug,
    ...(args.rules !== undefined ? { rules: args.rules?.trim() || null } : {}),
    period_start: args.periodStart,
    period_end: args.periodEnd,
    ...campDetails(args, current),
    ...campPaymentFields(args, [...args.agePrices.map((p) => sum(p.components)), sum(args.adultPrice)], current),
  };
  if (args.campRequirements) metadata.camp_requirements = args.campRequirements;
  const rate = await campRate(ctx, args, campId, current);
  const { error } = await ctx.db.rpc("save_camp_offer", {
    p_camp_id: campId,
    p_metadata: metadata,
    p_club_id: clubId,
    p_coach_id: coachId,
    p_price: 0,
    p_currency: args.currency,
    p_eur_ron_rate_micros: rate,
    p_breakdown: [],
    p_pricing_mode: "by_age",
    p_age_prices: args.agePrices.map((p) => ({
      age_from: p.ageFrom,
      age_to: p.ageTo,
      amount: sum(p.components),
      components: p.components,
    })),
    p_adult_price: { amount: sum(args.adultPrice), components: args.adultPrice },
  });
  if (error?.message === "CAMP_DELETED") throw new ToolError("Tabăra a fost ștearsă.", "NOT_FOUND");
  if (error) throw fromDb(error, "Nu am putut salva tabăra.");
}

async function readCamp(ctx: ToolContext, campId: string) {
  const { data, error } = await ctx.db.from("camps").select("*").eq("id", campId).maybeSingle();
  if (error) throw fromDb(error);
  if (!data) throw new ToolError("Tabăra nu există sau nu ai acces la ea.", "NOT_FOUND");
  return data as Record<string, unknown>;
}

export const SINGLE_PRICE_NOTE =
  "Tabăra are un preț unic (varianta veche, pricing_mode=single). Ca pe site, la save_camp trimite-l ca o categorie de vârstă cu aceleași componente, completând vârstele.";

export function singlePriceOf(
  camp: Record<string, unknown>,
  items: { name: string; amount: number; description: string | null }[],
) {
  if (camp.pricing_mode !== "single") return null;
  const total = typeof camp.price === "number" ? camp.price : 0;
  return {
    total,
    components: items.length
      ? items.map((i) => ({ name: i.name, amount: i.amount, description: i.description }))
      : [{ name: "Participare", amount: total, description: null }],
    note: SINGLE_PRICE_NOTE,
  };
}

async function readPrices(ctx: ToolContext, campId: string, camp: Record<string, unknown>) {
  const [ages, adult, items] = await Promise.all([
    ctx.db.from("camp_age_prices").select("age_from, age_to, amount, components").eq("camp_id", campId).order("display_order"),
    ctx.db.from("camp_adult_prices").select("amount, components").eq("camp_id", campId).maybeSingle(),
    camp.pricing_mode === "single"
      ? ctx.db.from("camp_price_items").select("name, amount, description").eq("camp_id", campId).order("display_order")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (ages.error) throw fromDb(ages.error);
  if (adult.error) throw fromDb(adult.error);
  if (items.error) throw fromDb(items.error);
  return {
    singlePrice: singlePriceOf(camp, (items.data ?? []) as { name: string; amount: number; description: string | null }[]),
    agePrices: ((ages.data ?? []) as { age_from: number; age_to: number; amount: number; components: unknown }[])
      .map((p) => ({
        ageFrom: p.age_from,
        ageTo: p.age_to,
        total: p.amount,
        components: (Array.isArray(p.components) ? p.components : []) as { name: string; amount: number }[],
      })),
    adultPrice: adult.data as { amount: number; components: { name: string; amount: number }[] } | null,
  };
}

export const campTools = [
  defineTool({
    name: "list_camps",
    title: "Taberele mele",
    description: "Taberele tale (la club: ale clubului), cele mai noi primele, plus invitațiile primite ca antrenor.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const { clubId } = owner(ctx);
      const query = ctx.db.from("camps")
        .select("id, title, slug, period_start, period_end, capacity, currency, location_text, hero_photo_storage_path")
        .order("period_start", { ascending: false });
      const { data, error } = await (clubId ? query.eq("club_id", clubId) : query.eq("coach_id", ctx.userId));
      if (error) throw fromDb(error);
      let invitations: unknown[] = [];
      if (ctx.role === "COACH") {
        const { data: profile } = await ctx.db.from("coach_profiles").select("id").eq("user_id", ctx.userId).maybeSingle();
        if (profile) {
          const { data: rows, error: invError } = await ctx.db.from("camp_coaches")
            .select("camp_id, status, camp:camps(title, period_start, period_end, club:clubs(name))")
            .eq("coach_profile_id", (profile as { id: string }).id)
            .order("invited_at", { ascending: false });
          if (invError) throw fromDb(invError);
          invitations = rows ?? [];
        }
      }
      return { camps: data ?? [], invitations };
    },
  }),
  defineTool({
    name: "get_camp",
    title: "Detaliile unei tabere",
    description: "Tabăra cu categoriile de vârstă, prețul pentru adult, antrenorii invitați și dacă are înscrieri active sau în așteptare.",
    input: z.object({ id: id("taberei") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ id: campId }, ctx) => {
      const camp = await readCamp(ctx, campId);
      const [prices, coaches, hasActiveEnrollments] = await Promise.all([
        readPrices(ctx, campId, camp),
        ctx.db.from("camp_coaches")
          .select("coach_profile_id, status, responded_at, coach_profile:coach_profiles(profile:profiles(name))")
          .eq("camp_id", campId).order("invited_at"),
        hasOpenEnrollments(ctx, "CAMP", campId),
      ]);
      if (coaches.error) throw fromDb(coaches.error);
      return { ...camp, ...prices, coaches: coaches.data ?? [], hasActiveEnrollments, editLink: link(ctx, `${panel(ctx)}/camps/${campId}/edit`) };
    },
  }),
  defineTool({
    name: "save_camp",
    title: "Creează sau modifică o tabără",
    description:
      "Fără id creează o tabără nouă (poza principală obligatorie, tabăra devine publică imediat). Cu id modifică tabăra existentă: preia titlul, perioada și toate tarifele din get_camp. " +
      "Celelalte câmpuri omise rămân neschimbate, iar null sau text gol le șterge. " +
      "Cât tabăra are înscrieri active sau în așteptare, moneda și cursul EUR/RON nu se pot schimba, dar prețul da. " +
      (CAMP_DEPOSIT_LAUNCHED ? "Dacă nu schimbi avansul, omite împreună depositMode și depositValue. " : "") +
      "Omite rules dacă utilizatorul nu cere modificarea regulamentului în format text. " +
      "Trimite null sau text gol, inclusiv doar spații, numai la cererea explicită de ștergere a textului. Fișierul și acceptările anterioare rămân neschimbate.",
    input: z.object({
      id: id("taberei, doar la modificare").optional(),
      ...campFields,
      currency: currency.optional().describe(
        "Moneda tarifelor. La creare implicit RON, la editare omite-o pentru a o păstra. Dacă schimbi moneda, cere organizatorului sumele noi: nu se convertesc automat.",
      ),
      heroImageUrl: heroUrl.optional().describe("Obligatorie la creare; la modificare schimbă poza."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      if (args.id) {
        const current = await readCamp(ctx, args.id);
        const kept = args.currency ?? current.currency as "RON" | "EUR";
        await saveCamp(ctx, args.id, current.slug as string, { ...args, currency: kept }, current);
        const hero = args.heroImageUrl ? await setHeroFromUrl(ctx, "camps", args.id, args.heroImageUrl) : null;
        return { id: args.id, created: false, ...(hero?.warning ? { warning: hero.warning } : {}) };
      }
      if (!args.heroImageUrl) throw new ToolError("Tabăra nouă are nevoie de poza principală (heroImageUrl).", "NO_HERO");
      const campId = crypto.randomUUID();
      await saveCamp(ctx, campId, await uniqueSlug(ctx, args.title, campId), { ...args, currency: args.currency ?? "RON" });
      try {
        await setHeroFromUrl(ctx, "camps", campId, args.heroImageUrl);
      } catch (cause) {
        await ctx.db.from("camps").delete().eq("id", campId);
        throw cause;
      }
      return { id: campId, created: true, editLink: link(ctx, `${panel(ctx)}/camps/${campId}/edit`) };
    },
  }),
  defineTool({
    name: "delete_camp",
    title: "Șterge o tabără",
    description: "Șterge definitiv o tabără fără înscrieri sau plăți.",
    input: z.object({ id: id("taberei") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: ({ id: campId }, ctx) => deleteOffer(ctx, "camps", campId),
  }),
  defineTool({
    name: "list_camp_enrollments",
    title: "Înscrierile la o tabără",
    description:
      "Participanții înscriși (activi sau în așteptare): nume, vârsta copilului la începutul taberei, copil sau adult, stare, data înscrierii. Data nașterii, datele medicale și de contact rămân doar pe site.",
    input: z.object({ campId: id("taberei") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ campId }, ctx) => {
      const [camp, enrollments] = await Promise.all([
        ctx.db.from("camps").select("period_start").eq("id", campId).maybeSingle(),
        ctx.db.from("enrollments")
          .select("id, status, created_at, child:children(id, name, birth_date), adult:profiles!enrollments_adult_profile_id_fkey(id, name)")
          .eq("kind", "CAMP").eq("entity_id", campId).in("status", ["ACTIVE", "PENDING"])
          .order("created_at"),
      ]);
      if (camp.error) throw fromDb(camp.error);
      if (enrollments.error) throw fromDb(enrollments.error);
      const start = (camp.data as { period_start?: string | null } | null)?.period_start;
      const ageDate = start ? new Date(`${start}T00:00:00Z`) : ctx.now();
      const data = enrollments.data;
      type Row = {
        id: string; status: string; created_at: string;
        child: { id: string; name: string; birth_date: string | null } | null;
        adult: { id: string; name: string | null } | null;
      };
      return {
        participants: ((data ?? []) as unknown as Row[]).map((r) => ({
          enrollmentId: r.id,
          status: r.status,
          enrolledAt: r.created_at,
          kind: r.child ? "child" : "adult",
          name: r.child?.name ?? r.adult?.name ?? "—",
          age: r.child ? ageOn(r.child.birth_date, ageDate) : null,
        })),
        detailsLink: link(ctx, `${panel(ctx)}/camps/${campId}/enrolled`),
      };
    },
  }),
];
