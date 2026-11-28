import "dotenv/config";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { targetMinutes, unitPrice } from "../src/lib/rules";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL }) });

type Cat = "STARTER" | "MAIN" | "DESSERT" | "DRINK";
const items: { key: string; station: string; cat: Cat; price: number; prep: number; en: string; nl: string; fr: string; dEn: string; dNl: string; dFr: string; mods?: [string, string, string, number][] }[] = [
  { key: "caesar", station: "Cold", cat: "STARTER", price: 950, prep: 5, en: "Caesar salad", nl: "Caesarsalade", fr: "Salade César", dEn: "Romaine, parmesan, croutons.", dNl: "Romeinse sla, parmezaan, croutons.", dFr: "Romaine, parmesan, croûtons.", mods: [["No croutons", "Zonder croutons", "Sans croûtons", 0], ["Add chicken", "Met kip", "Avec poulet", 200]] },
  { key: "bread", station: "Grill", cat: "STARTER", price: 550, prep: 6, en: "Garlic bread", nl: "Knoflookbrood", fr: "Pain à l'ail", dEn: "Warm bread with garlic butter.", dNl: "Warm brood met knoflookboter.", dFr: "Pain chaud au beurre d'ail." },
  { key: "rolls", station: "Fry", cat: "STARTER", price: 700, prep: 7, en: "Spring rolls", nl: "Loempia's", fr: "Rouleaux de printemps", dEn: "Crispy vegetable rolls with sweet chilli.", dNl: "Krokante groenteloempia's met zoete chili.", dFr: "Rouleaux croustillants aux légumes et sauce chili douce." },
  { key: "burger", station: "Grill", cat: "MAIN", price: 1350, prep: 15, en: "Beef burger", nl: "Rundsburger", fr: "Burger de bœuf", dEn: "Grilled beef patty, lettuce, tomato, brioche bun.", dNl: "Gegrild rundsburgertje, sla, tomaat, brioche.", dFr: "Steak grillé, laitue, tomate, pain brioché.", mods: [["Extra cheese", "Extra kaas", "Fromage en plus", 100], ["Bacon", "Spek", "Lard", 150], ["No onions", "Zonder ui", "Sans oignon", 0]] },
  { key: "wrap", station: "Grill", cat: "MAIN", price: 1100, prep: 12, en: "Chicken wrap", nl: "Kipwrap", fr: "Wrap au poulet", dEn: "Grilled chicken, crunchy salad, garlic sauce.", dNl: "Gegrilde kip, krokante sla, knoflooksaus.", dFr: "Poulet grillé, salade croquante, sauce à l'ail." },
  { key: "fish", station: "Fry", cat: "MAIN", price: 1400, prep: 14, en: "Fish and chips", nl: "Fish and chips", fr: "Fish and chips", dEn: "Battered cod with chips and tartare sauce.", dNl: "Gepaneerde kabeljauw met frietjes en tartaarsaus.", dFr: "Cabillaud pané avec frites et sauce tartare.", mods: [["Extra tartare sauce", "Extra tartaarsaus", "Sauce tartare en plus", 50]] },
  { key: "pasta", station: "Grill", cat: "MAIN", price: 1250, prep: 13, en: "Veggie pasta", nl: "Pasta met groenten", fr: "Pâtes aux légumes", dEn: "Tagliatelle with roasted vegetables.", dNl: "Tagliatelle met geroosterde groenten.", dFr: "Tagliatelles aux légumes rôtis.", mods: [["Gluten-free pasta", "Glutenvrije pasta", "Pâtes sans gluten", 150]] },
  { key: "brownie", station: "Cold", cat: "DESSERT", price: 600, prep: 4, en: "Chocolate brownie", nl: "Chocoladebrownie", fr: "Brownie au chocolat", dEn: "Warm brownie with vanilla ice cream.", dNl: "Warme brownie met vanille-ijs.", dFr: "Brownie chaud avec glace vanille." },
  { key: "ice", station: "Cold", cat: "DESSERT", price: 500, prep: 3, en: "Ice cream (2 scoops)", nl: "IJs (2 bollen)", fr: "Glace (2 boules)", dEn: "Choose vanilla, chocolate or strawberry.", dNl: "Kies vanille, chocolade of aardbei.", dFr: "Vanille, chocolat ou fraise au choix." },
  { key: "cola", station: "Bar", cat: "DRINK", price: 300, prep: 1, en: "Cola", nl: "Cola", fr: "Cola", dEn: "33 cl, with ice and lemon on request.", dNl: "33 cl, met ijs en citroen op verzoek.", dFr: "33 cl, avec glaçons et citron sur demande.", mods: [["No ice", "Zonder ijs", "Sans glaçons", 0]] },
  { key: "beer", station: "Bar", cat: "DRINK", price: 450, prep: 1, en: "Craft beer", nl: "Ambachtelijk bier", fr: "Bière artisanale", dEn: "Local pale ale, 33 cl.", dNl: "Lokale pale ale, 33 cl.", dFr: "Pale ale locale, 33 cl." },
  { key: "lemonade", station: "Bar", cat: "DRINK", price: 350, prep: 2, en: "Homemade lemonade", nl: "Huisgemaakte limonade", fr: "Limonade maison", dEn: "Fresh lemon, mint and soda.", dNl: "Verse citroen, munt en bruiswater.", dFr: "Citron frais, menthe et eau gazeuse." },
];

const MIN = 60_000;

async function main() {
  await db.activityLog.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.modifier.deleteMany();
  await db.menuItem.deleteMany();
  await db.station.deleteMany();
  await db.setting.deleteMany();
  await db.user.deleteMany();

  const hash = await bcrypt.hash("demo1234", 10);
  await db.user.create({ data: { email: "owner@kitchenlive.demo", name: "Demo Owner", passwordHash: hash, role: "OWNER" } });
  await db.user.create({ data: { email: "cook@kitchenlive.demo", name: "Demo Cook", passwordHash: hash, role: "STAFF" } });
  const settings = await db.setting.create({ data: { id: 1 } });

  const st: Record<string, string> = {};
  for (const name of ["Grill", "Fry", "Cold", "Bar"]) st[name] = (await db.station.create({ data: { name } })).id;
  const menu: Record<string, { id: string; stationId: string; en: string; price: number; prep: number; mods: { id: string; en: string; extra: number }[] }> = {};
  for (const [i, m] of items.entries()) {
    const row = await db.menuItem.create({ data: { nameEn: m.en, nameNl: m.nl, nameFr: m.fr, descEn: m.dEn, descNl: m.dNl, descFr: m.dFr, category: m.cat, priceCents: m.price, prepMinutes: m.prep, stationId: st[m.station], sortOrder: i } });
    const mods = [];
    for (const [en, nl, fr, extra] of m.mods ?? []) mods.push({ id: (await db.modifier.create({ data: { menuItemId: row.id, nameEn: en, nameNl: nl, nameFr: fr, extraCents: extra } })).id, en, extra });
    menu[m.key] = { id: row.id, stationId: st[m.station], en: m.en, price: m.price, prep: m.prep, mods };
  }

  type L = { key: string; qty: number; mods?: string[]; note?: string };
  /** An order whose timestamps match its status (all derived from `placedAt`). `late` stretches the cooking time past the target. */
  const mk = async (type: "DINE_IN" | "PICKUP", label: string, status: "PLACED" | "ACCEPTED" | "PREPARING" | "READY" | "COMPLETED", placedAt: Date, lines: L[], opts: { late?: boolean; flagged?: string; readyItems?: number } = {}) => {
    const built = lines.map((l) => {
      const m = menu[l.key];
      const mods = (l.mods ?? []).map((name) => m.mods.find((x) => x.en === name)!);
      return { menuItemId: m.id, stationId: m.stationId, nameSnapshot: m.en, quantity: l.qty, unitCents: unitPrice(m.price, mods.map((x) => x.extra)), modifiers: mods.map((x) => x.en).join(", "), note: l.note ?? null, prep: m.prep };
    });
    const target = targetMinutes(built.map((b) => b.prep), settings.baseMinutes);
    const cook = Math.max(...built.map((b) => b.prep)) + (opts.late ? 12 : 0);
    const at = (m: number) => new Date(placedAt.getTime() + m * MIN);
    const accepted = at(1), started = at(3), ready = at(3 + cook), completed = at(3 + cook + 2);
    const o = await db.order.create({
      data: {
        token: randomBytes(18).toString("base64url"), type, label, status, totalCents: built.reduce((s, b) => s + b.quantity * b.unitCents, 0), placedAt, targetMinutes: target,
        acceptedAt: status === "PLACED" ? null : accepted, startedAt: status === "PLACED" || status === "ACCEPTED" ? null : started,
        readyAt: status === "READY" || status === "COMPLETED" ? ready : null, completedAt: status === "COMPLETED" ? completed : null,
        flagged: !!opts.flagged, flagReason: opts.flagged ?? null,
        items: { create: built.map((b, i) => ({ menuItemId: b.menuItemId, stationId: b.stationId, nameSnapshot: b.nameSnapshot, quantity: b.quantity, unitCents: b.unitCents, modifiers: b.modifiers, note: b.note, status: status === "READY" || status === "COMPLETED" || (status === "PREPARING" && i < (opts.readyItems ?? 0)) ? ("READY" as const) : ("PENDING" as const), readyAt: status === "READY" || status === "COMPLETED" || (status === "PREPARING" && i < (opts.readyItems ?? 0)) ? ready : null })) },
      },
    });
    return o;
  };

  // History: the last 6 days, busy at lunch (12-14) and dinner (18-20), a few late orders.
  const now = Date.now();
  const keys = Object.keys(menu);
  let n = 0;
  for (let back = 6; back >= 1; back--) {
    for (const hour of [12, 12, 13, 13, 13, 14, 18, 18, 19, 19, 19, 20]) {
      n++;
      const placed = new Date(now - back * 86_400_000);
      placed.setUTCHours(hour - 1, (n * 7) % 50, 0, 0); // roughly venue time (UTC+1/+2)
      const lines: L[] = [{ key: keys[n % keys.length], qty: 1 + (n % 3) }, { key: keys[(n + 3) % keys.length], qty: 1 }];
      await mk(n % 3 === 0 ? "PICKUP" : "DINE_IN", n % 3 === 0 ? `Pickup ${["Ann", "Bram", "Chloé", "Dirk"][n % 4]}` : `Table ${1 + (n % 9)}`, "COMPLETED", placed, lines, { late: n % 7 === 0 });
    }
  }

  // Today: orders in every state; one is late, one flagged.
  const ago = (m: number) => new Date(now - m * MIN);
  await mk("DINE_IN", "Table 3", "COMPLETED", ago(40), [{ key: "wrap", qty: 2 }, { key: "cola", qty: 2 }]);
  await mk("PICKUP", "Pickup Maya", "READY", ago(22), [{ key: "pasta", qty: 1 }, { key: "lemonade", qty: 1 }]);
  await mk("DINE_IN", "Table 7", "PREPARING", ago(24), [{ key: "burger", qty: 2, mods: ["Extra cheese", "No onions"], note: "One well done" }, { key: "fish", qty: 1, mods: ["Extra tartare sauce"] }, { key: "beer", qty: 2 }], { readyItems: 1 }); // late: target 20, 24 minutes in
  await mk("DINE_IN", "Table 2", "PREPARING", ago(9), [{ key: "caesar", qty: 1, mods: ["Add chicken"] }, { key: "rolls", qty: 1 }, { key: "cola", qty: 2, mods: ["No ice"] }], { readyItems: 2 });
  await mk("DINE_IN", "Table 5", "ACCEPTED", ago(6), [{ key: "burger", qty: 1, mods: ["Bacon"] }, { key: "lemonade", qty: 1 }]);
  await mk("PICKUP", "Pickup Jonas", "ACCEPTED", ago(5), [{ key: "fish", qty: 2 }], { flagged: "Allergy: no gluten in the fryer" });
  await mk("DINE_IN", "Table 9", "PLACED", ago(2), [{ key: "pasta", qty: 1, mods: ["Gluten-free pasta"] }, { key: "brownie", qty: 1 }]);
  await mk("PICKUP", "Pickup Sam", "PLACED", ago(1), [{ key: "wrap", qty: 1 }, { key: "ice", qty: 1 }, { key: "cola", qty: 1 }]);

  console.log(`Seeded: 4 stations, ${items.length} menu items, history of ${n} orders over 6 days and 8 orders today in every state. Logins: owner@kitchenlive.demo / cook@kitchenlive.demo, password demo1234`);
}

main().finally(() => db.$disconnect());
